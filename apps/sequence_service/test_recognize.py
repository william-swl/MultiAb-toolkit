from __future__ import annotations

import csv
import io
import json
import os
import random
import shutil
import subprocess
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from .benchmark import read_truth, scan_in_batches, score, score_annotations
from .disulfides import fv_engineered_disulfides, resolve_disulfides
from .domain_annotations import aseq_sha256
from .eu_numbering import CL_REFERENCES, eu_positions, fc_role
from .recognize import (
    Chain,
    Hit,
    ProfileScanner,
    _review_igg4_fc,
    annotate,
    annotate_chains,
    gap_parts,
    infer_fc_pairs,
    read_chains,
    select_hits,
)


class SequenceAnnotationTests(unittest.TestCase):
    def test_legacy_bundle_does_not_assign_igg1_to_an_uncovered_hinge(self) -> None:
        for hinge in ('ERKCCVECPPCPA', 'ERKSSVECPPCPA', 'ELKTPLGDTTHTCPRCP' + 'EPKSCDTPPPCPRCP' * 3 + 'A'):
            with self.subTest(hinge=hinge):
                regions = ('CH1', 'CH2', 'CH3')
                refs = {f'P01857_{kind}': 'A' * 90 for kind in regions}
                starts = (0, 90 + len(hinge), 180 + len(hinge))
                hits = [Hit(kind, start, start + 90, 100, 1e-20, f'P01857_{kind}', 1, model_span=(0, 90))
                        for kind, start in zip(regions, starts)]
                seq = 'A' * 90 + hinge + 'A' * 180
                result, = annotate([Chain('m', name, seq) for name in ('a', 'b')], [hits, hits], refs)
                self.assertTrue(any(w['code'] == 'subclass_reference' for w in result['warnings']))
                self.assertFalse(result['fc_pair_candidates'])
                self.assertFalse(any('eu' in item for item in result['domain_annotations']))
                self.assertNotIn('IgG1', str(result['domain_metadata']))
                self.assertEqual(''.join(result['domain_sequences'].values()), seq * 2)

    def test_shared_vl_competition_is_distinct_from_physical_copies(self) -> None:
        chains, annotations = [], []
        for i, kind in enumerate(('VH', 'VH', 'VL', 'VL'), 1):
            chains.append({'name': str(i), 'domains': [{'id': i, 'type': kind, 'start': 1, 'end': 1}]})
            residue = {'position': 44 if kind == 'VH' else 100, 'insertion': '', 'observed': 'C', 'domain_position': 1}
            annotations.append({'domain_id': i, 'variable_numbering': [{'scheme': 'Kabat', 'residues': [residue]}]})
        for partners, count in (({1: [3], 2: [3], 3: [1, 2]}, 0), ({1: [3], 2: [4], 3: [1], 4: [2]}, 2)):
            pending = []
            bonds = fv_engineered_disulfides(chains, {str(i): 'C' for i in partners}, dict.fromkeys(partners, 'C'),
                                              partners, annotations, [], pending)
            self.assertEqual(len(bonds), count)
            self.assertEqual(bool(pending), not count)

    def test_igg2_and_igg3_fab_cysteines_are_reported_for_review(self) -> None:
        for accession, subclass, alternate in (('P01859', 'IgG2', None), ('P01860', 'IgG3', None),
                                                ('P01861', 'IgG2', 'P01859_CH1')):
            with self.subTest(accession=accession, alternate=alternate):
                heavy, light = 'ACDE', 'FNRGEC'
                profile = f'{accession}_CH1'
                ch1 = {
                    'id': 1,
                    'type': 'CH1',
                    'start': 1,
                    'end': 4,
                    'confidence': 'high',
                    'profile': profile,
                    'eu': {
                        'profile': profile,
                        'alternate_reference': alternate,
                        'residues': [{'eu': 131, 'chain_position': 2, 'observed': 'C'}],
                    },
                    '_consensus_cysteines': {131: 2},
                }
                cl = {'id': 2, 'type': 'CL', 'start': 1, 'end': 6, 'confidence': 'high', 'profile': 'P01834_CL'}
                pending: list[str] = []
                bonds = resolve_disulfides({'heavy': heavy, 'light': light},
                                           {'heavy': {'domains': [ch1]}, 'light': {'domains': [cl]}},
                                           {1: heavy, 2: light}, {1: [2], 2: [1]}, [], {}, {}, pending)
                self.assertEqual(bonds, [])
                self.assertIn(subclass, pending[0])

    def test_numbered_vhh_fc_hallmark_reclassifies_without_renumbering(self) -> None:
        hinge = 'EPKSCDKTHTCPPCPA'
        chains = read_chains(f'>positive\nFERG{hinge}PELLQPRE\n>partial\nFARG{hinge}PELLQPRE\n>negative\nFAVG{hinge}PELLQPRE', 'fasta')
        start = 4 + len(hinge)
        hits = [Hit('VH', 0, 4, 100, 1e-20, 'human_H', .99),
                Hit('CH2', start, start + 4, 100, 1e-20, 'P01857_CH2', .99),
                Hit('CH3', start + 4, start + 8, 100, 1e-20, 'P01857_CH3', .99)]
        scanner = SimpleNamespace(scan=lambda _: [hits, hits, hits], eu_references={})

        def maps(queries: list[tuple[str, str]]) -> list[dict]:
            return [{
                'variable_numbering': [
                    {
                        'scheme': 'IMGT',
                        'residues': [
                            {'position': pos, 'observed': aa, 'insertion': ''}
                            for pos, aa in zip((42, 49, 50, 52), seq)
                        ],
                    }
                ]
            } for _, seq in queries]

        with patch(f'{__package__}.recognize.number_variable_domains', side_effect=maps) as run:
            result, = annotate_chains(chains, scanner)
        run.assert_called_once_with([('VH', 'FERG'), ('VH', 'FARG'), ('VH', 'FAVG')])
        self.assertEqual([[d['type'] for d in chain['domains']] for chain in result['chains']],
                         [['VHH', 'H', 'CH2', 'CH3']] * 2 + [['VH', 'H', 'CH2', 'CH3']])
        self.assertEqual(result['domain_annotations'][0]['domain_type'], 'VHH')
        self.assertIn('variable_numbering', result['domain_annotations'][0])
        classified = [chain['domains'][0] for chain in result['chains']]
        self.assertEqual([(d['confidence'], d['profile_confidence'], d['classification']['rule']) for d in classified[:2]],
                         [('high', 'high', 'strict')] * 2)
        by_id = {record['domain_id']: record for record in result['domain_annotations']}
        self.assertNotIn('classification_review', by_id[classified[0]['id']])
        self.assertEqual(by_id[classified[2]['id']]['classification_review'],
                         {'current': 'VH', 'alternate': 'VHH', 'rule': 'topology'})

    # docs/antibody-engineering-qa.md#vhvhh-分类与复核
    def test_serine118_requires_independent_support(self) -> None:
        from .recognize import _vhh_hallmark
        sites = [{'position': pos, 'observed': aa, 'insertion': ''}
                 for pos, aa in zip((42, 49, 50, 52, 118), 'VGLWS')]
        evidence = {'variable_numbering': [{'scheme': 'IMGT', 'residues': sites}]}
        self.assertIsNone(_vhh_hallmark(evidence))
        self.assertEqual(_vhh_hallmark(dict(evidence, germline={'hmm_species': 'alpaca'})), 'contextual')

    def test_lower_hinge_extension_variants(self) -> None:
        from .recognize import hinge_prefix_match
        for prefix, tail in [('EPKSCDKTHTCPPCPA', 'PEAAG'), ('ESKYGPPCPSCPA', 'PEFEG')]:
            self.assertIsNotNone(hinge_prefix_match(prefix + tail))
            self.assertIsNone(hinge_prefix_match(prefix + 'PQQQG'))

    def test_light_chain_n_terminal_fusion_preserves_fab_pairing(self) -> None:
        linker = 'GGGGS' * 3
        for fusion, rule in (('FERGW', None), ('FARVW', 'contextual'), ('VGLWW', 'topology')):
            for copies in (1, 2):
                with self.subTest(fusion=fusion, copies=copies):
                    light = fusion + linker + 'ACDEFGHIC'
                    heavy = 'VGLWWACDEEPKSCDKTHTCPPCPAPELLQPRE'
                    start = len(fusion) + len(linker)
                    h = [Hit(kind, lo, hi, 100, 1e-20, profile, 1) for kind, lo, hi, profile in (
                        ('VH', 0, 5, 'human_H'), ('CH1', 5, 9, 'P01857_CH1'),
                        ('CH2', len(heavy) - 8, len(heavy) - 4, 'P01857_CH2'),
                        ('CH3', len(heavy) - 4, len(heavy), 'P01857_CH3'))]
                    l = [Hit(kind, lo, hi, 100, 1e-20, profile, 1) for kind, lo, hi, profile in (
                        ('VH', 0, 5, 'human_H'), ('VL', start, start + 4, 'human_L'),
                        ('CL', start + 4, len(light), 'P01834_CL'))]
                    fasta = ''.join(f'>heavy{i}\n{heavy}\n>light{i}\n{light}\n' for i in range(copies))
                    scanner = SimpleNamespace(scan=lambda _, hits=[h, l] * copies: hits, eu_references={})

                    def maps(queries: list[tuple[str, str]]) -> list[dict]:
                        return [{'variable_numbering': [{'scheme': 'IMGT', 'residues': [
                            {'position': pos, 'observed': aa, 'insertion': ''}
                            for pos, aa in zip((42, 49, 50, 52, 118), seq)
                        ]}]} for _, seq in queries]

                    with patch(f'{__package__}.recognize.number_variable_domains', side_effect=maps):
                        result, = annotate_chains(read_chains(fasta, 'fasta'), scanner)
                    self.assertEqual(len(result['fab_pair_candidates']), copies)
                    self.assertEqual(result['abml'].count('VH.b' if rule == 'topology' else 'VHH.b'), copies)
                    self.assertEqual(result['abml'].count('VL.a'), copies)
                    self.assertEqual(result['abml'].count('VH.a'), copies)
                    reviews = [record['classification_review'] for record in result['domain_annotations']
                               if 'classification_review' in record]
                    self.assertEqual(reviews, [] if rule is None else [
                        {'current': 'VH', 'alternate': 'VHH', 'rule': rule} if rule == 'topology'
                        else {'current': 'VHH', 'alternate': 'VH', 'rule': rule}
                    ] * copies)
                    self.assertEqual(sum(w['code'] == 'vhh_classification' for w in result['warnings']),
                                     copies if rule else 0)
                    self.assertFalse(any('Stoichiometry' in w['message'] for w in result['warnings']))

    def test_structured_warnings_distinguish_boundaries_and_unavailable_numbering_from_notes(self) -> None:
        vh = Hit('VH', 0, 4, 100, 1e-20, 'human_H', 1)
        chains = read_chains('>unknown_tail\nACDEWYWYWY', 'fasta')
        scanner = SimpleNamespace(scan=lambda _: [[vh]], eu_references={})
        result, = annotate(chains, [[vh]])
        self.assertEqual([w['code'] for w in result['warnings']], ['unassigned_residues'])
        self.assertEqual(result['pending'], [result['warnings'][0]['message']])
        with patch(f'{__package__}.recognize.number_variable_domains',
                   return_value=[{'unavailable': ['IMGT unavailable: fixture.']}]):
            finalized, = annotate_chains(chains, scanner)
        self.assertEqual(finalized['warnings'][-1], {
            'code': 'variable_numbering', 'message': 'Domain 1: IMGT unavailable: fixture.', 'domain_ids': [1],
        })

    def test_contextual_vhh_hallmarks_in_full_chain_import(self) -> None:
        linker = 'EAAAK' * 3
        cases = (
            ('humanized', 'FARVW', ('VH',), '', ('VHH',)),
            ('glew_like', 'GLEWR', ('VH',), '', ('VH',)),
            ('fr2_supported', 'FLEWR', ('VH',), '', ('VHH',)),
            ('tandem', 'FARVW', ('VH', 'VH'), linker, ('VHH', 'L', 'VH')),
            ('unknown_spacer', 'FARVW', ('VH', 'VH'), 'WVY' * 5, ('VH', 'X', 'VH')),
            ('long_linker', 'FARVW', ('VH', 'VH'), 'EAAAK' * 9, ('VH', 'L', 'VH')),
            ('scfv', 'GLEWR', ('VH', 'VL'), linker, ('VH', 'L', 'VL')),
            ('ch1', 'FARVW', ('VH', 'CH1'), '', ('VH', 'CH1')),
            ('cl', 'GLEWR', ('VH', 'CL'), '', ('VH', 'CL')),
            ('fc', 'GLEWR', ('VH', 'CH2', 'CH3'), '', ('VH', 'CH2', 'CH3')),
            ('ordinary', 'GLEWW', ('VH',), '', ('VH',)),
            ('missing_fr2_position', 'FRVW', ('VH',), '', ('VH',)),
            ('inserted_118', 'GLEWR', ('VH',), '', ('VH',)),
            ('low_confidence', 'FARVW', ('VH',), '', ('VH',)),
        )
        for name, first, kinds, spacer, expected in cases:
            with self.subTest(name=name):
                sequences = (first, 'GLEWR' if kinds[-1] == 'VH' else 'ACDE', 'FGHI')[:len(kinds)]
                positions = (42, 49, 50, 52, 118) if name != 'missing_fr2_position' else (42, 50, 52, 118)
                insertion = 'A' if name == 'inserted_118' else ''
                start = 0
                hits = []
                for kind, sequence in zip(kinds, sequences):
                    coverage = .7 if name == 'low_confidence' else 1
                    hits.append(Hit(kind, start, start + len(sequence), 100, 1e-20, kind, coverage))
                    start += len(sequence) + len(spacer)
                scanner = SimpleNamespace(scan=lambda _, hits=hits: [hits], eu_references={})
                chains = read_chains(f'>chain\n{spacer.join(sequences)}', 'fasta')

                def maps(queries: list[tuple[str, str]], positions: tuple[int, ...] = positions,
                         insertion: str = insertion) -> list[dict]:
                    return [{
                        'variable_numbering': [
                            {
                                'scheme': 'IMGT',
                                'residues': [
                                    {
                                        'position': pos,
                                        'observed': aa,
                                        'insertion': insertion if pos == 118 else '',
                                    }
                                    for pos, aa in zip(positions, seq)
                                ],
                            }
                        ]
                    } for _, seq in queries]

                with patch(f'{__package__}.recognize.number_variable_domains', side_effect=maps) as run:
                    result, = annotate_chains(chains, scanner)
                run.assert_called_once_with([(kind, sequence) for kind, sequence in zip(kinds, sequences)
                                             if kind in {'VH', 'VL'}])
                self.assertEqual(tuple(d['type'] for d in result['chains'][0]['domains']), expected)
                self.assertEqual(result['abml'].count('VHH'), expected.count('VHH'))
                self.assertEqual([record['domain_type'] for record in result['domain_annotations']
                                  if 'variable_numbering' in record],
                                 [kind for kind in expected if kind in {'VH', 'VHH', 'VL'}])
                candidates = [domain for domain in result['chains'][0]['domains'] if domain['type'] == 'VHH']
                self.assertEqual([(d['confidence'], d['profile_confidence'], d['classification']['rule']) for d in candidates],
                                 [('tentative', 'high', 'contextual')] * expected.count('VHH'))
                self.assertEqual(len([note for note in result['pending'] if 'VHH classification candidate' in note]),
                                 expected.count('VHH'))

    def test_complementary_fc_signatures_support_reverse_cysteine_sites(self) -> None:
        for first, second, roles, label in (
            ([], [], ('KIH-knob', 'KIH-hole'), 'KiH'),
            ([], [], ('ZW1-A', 'ZW1-B'), 'ZW1'),
            ([], [], ('EW-RVT-A', 'EW-RVT-B'), 'EW-RVT'),
            (['E356K', 'D399K'], ['K392D', 'K409D'], ('', ''), 'DD-KK'),
            (['D356K'], ['K439E'], ('', ''), 'ART-S3'),
        ):
            with self.subTest(design=label):
                chains = []
                for i, (role, changes, eu) in enumerate(zip(roles, (first, second), (349, 354))):
                    name = str(i)
                    evidence = {
                        'substitutions': [{'name': change} for change in changes],
                        'residues': [{'eu': site, 'observed': 'C' if site == eu else 'A', 'chain_position': j}
                                     for j, site in enumerate((349, 354), 2)],
                    }
                    if role:
                        evidence['pairing_role'] = role
                    domains = [{'id': i*2+1, 'type': 'CH2', 'confidence': 'high', 'start': 1, 'end': 1},
                               {'id': i*2+2, 'type': 'CH3', 'confidence': 'high', 'start': 2, 'end': 3, 'eu': evidence}]
                    chains.append({'name': name, 'domains': domains})
                pairs = infer_fc_pairs(chains)
                self.assertEqual(len(pairs), 1)
                bonds = resolve_disulfides({'0': 'ACA', '1': 'AAC'}, {c['name']: c for c in chains},
                                            {2: 'CA', 4: 'AC'}, {}, pairs, {}, {}, [])
                bond, = bonds
                self.assertEqual(bond['evidence'], 'predicted')
                self.assertIn(f'Complementary {label}', bond['source'])
                self.assertIn('C349 / C354', bond['source'])

    def test_hallmark_positive_constant_junction_requires_review_after_reannotation(self) -> None:
        for kind in ('CH1', 'CL'):
            with self.subTest(kind=kind):
                chains = read_chains('>junction\nFERGACDE\n>standalone\nFERG', 'fasta')
                vh = Hit('VH', 0, 4, 100, 1e-20, 'human_H', 1)
                constant = Hit(kind, 4, 8, 100, 1e-20, 'constant', 1)
                scanner = SimpleNamespace(scan=lambda _, hits=[[vh, constant], [vh]]: hits, eu_references={})
                numbering = {
                    'variable_numbering': [
                        {
                            'scheme': 'IMGT',
                            'residues': [
                                {'position': site, 'observed': aa, 'insertion': ''}
                                for site, aa in zip((42, 49, 50, 52), 'FERG')
                            ],
                        }
                    ]
                }
                with patch(f'{__package__}.recognize.number_variable_domains', return_value=[numbering, numbering]) as run:
                    result, = annotate_chains(chains, scanner)
                run.assert_called_once()
                self.assertEqual([[d['type'] for d in chain['domains']] for chain in result['chains']],
                                 [['VH', kind], ['VHH']])
                review, = [note for note in result['pending'] if 'VH/VHH classification requires review' in note]
                self.assertIn('junction:', review)
                self.assertIn(f'adjacent {kind}', review)
                record = result['domain_annotations'][0]
                self.assertEqual(record['classification_review'],
                                 {'current': 'VH', 'alternate': 'VHH', 'rule': 'constant_junction'})
                self.assertIn({'code': 'vhh_classification', 'message': review, 'domain_ids': [record['domain_id']]},
                              result['warnings'])

    def test_context_keeps_hallmark_positive_fab_and_scfv_as_vh(self) -> None:
        scanner = SimpleNamespace(eu_references={})
        numbering = {
            'variable_numbering': [
                {
                    'scheme': 'IMGT',
                    'residues': [
                        {'position': site, 'observed': aa, 'insertion': ''}
                        for site, aa in zip((42, 49, 50, 52), 'FERG')
                    ],
                }
            ]
        }
        for kind, spacer in (('CH1', ''), ('VL', 'GSTSGSGKPGSGEGSTKG')):
            with self.subTest(kind=kind):
                start = 4 + len(spacer)
                chains = read_chains(f'>chain\nFERG{spacer}ACDE', 'fasta')
                hits = [Hit('VH', 0, 4, 100, 1e-20, 'human_H', 1),
                        Hit(kind, start, start + 4, 100, 1e-20, 'partner', 1)]
                scanner.scan = lambda _, hits=hits: [hits]
                with patch(f'{__package__}.recognize.number_variable_domains', side_effect=lambda qs: [numbering] * len(qs)):
                    result, = annotate_chains(chains, scanner)
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']],
                                 ['VH', 'L', 'VL'] if spacer else ['VH', 'CH1'])
                reviews = [note for note in result['pending'] if 'VH/VHH classification requires review' in note]
                if spacer:
                    self.assertRegex(result['abml'], r'VH\.a\(1:3\)-L.*-VL\.a\(3:1\)')
                    self.assertEqual(reviews, [])
                else:
                    self.assertEqual(len(reviews), 1)

    def test_morrison_linkers_remain_separate_from_ch3_and_variable_domains(self) -> None:
        for linker in ('GSTSGSGKPGSGEGSTKG', 'GGGGSGGGGSGGGGS'):
            with self.subTest(linker=linker):
                fasta = f'>fusion\nQPRE{linker}ACDE'
                start = 4 + len(linker)
                hits = [Hit('CH3', 0, 4, 100, 1e-20, 'P01857_CH3', 1),
                        Hit('VH', start, start + 4, 100, 1e-20, 'human_H', 1)]
                result, = annotate(read_chains(fasta, 'fasta'), [hits])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['CH3', 'L', 'VH'])
                self.assertNotIn('ASEQ(', result['abml'])
                self.assertEqual(result['domain_sequences']['2'], linker)
                with patch(f'{__package__}.recognize.number_variable_domains', return_value=[{}]):
                    scanner = SimpleNamespace(scan=lambda _, hits=hits: [hits], eu_references={})
                    finalized, = annotate_chains(read_chains(fasta, 'fasta'), scanner)
                self.assertEqual([d['type'] for d in finalized['chains'][0]['domains']], ['CH3', 'L', 'VH'])
                self.assertEqual(finalized['domain_annotations'][-1]['classification_review']['rule'], 'topology')

    def test_tandem_vhh_accepts_supported_linker_motifs(self) -> None:
        for linker, expected in (('EAAAK' * 3, 'VHH'), ('GSTSGSGKPGSGEGSTKG', 'VHH'),
                                 ('EAAAK' * 9, 'VH'), ('WVY' * 5, 'VH')):
            with self.subTest(linker=linker):
                offset = 4 + len(linker)
                hits = [Hit('VHH', 0, 4, 100, 1e-30, 'vhh', 1), Hit('VH', offset, offset + 4, 100, 1e-30, 'human_H', 1),
                        Hit('VHH', offset, offset + 4, 98, 1e-30, 'vhh', 1)]
                result, = annotate(read_chains(f'>tandem\nACDE{linker}FGHI', 'fasta'), [hits])
                self.assertEqual(result['chains'][0]['domains'][-1]['type'], expected)

    def test_tandem_scfv_import_preserves_adjacent_nonoverlapping_pairs(self) -> None:
        linker = 'GGGGS' * 3
        for shape in (('VH', 'VL', 'VH', 'VL'), ('VL', 'VH', 'VL', 'VH'), ('VH', 'VL', 'VH')):
            with self.subTest(shape=shape):
                sequence = linker.join(['ACDE', 'FGHI', 'KLMN', 'PQRT'][:len(shape)])
                hits = [Hit(kind, offset, offset + 4, 100, 1e-30, kind, 1)
                        for kind, offset in zip(shape, range(0, len(sequence), 4 + len(linker)))]
                result, = annotate(read_chains(f'>tandem\n{sequence}', 'fasta'), [hits])
                if len(shape) == 4:
                    self.assertIn('(1:3)', result['abml'])
                    self.assertIn('(5:7)', result['abml'])
                    self.assertNotIn('(3:5)', result['abml'])
                    self.assertFalse(any('review potential dimerization' in note for note in result['pending']))
                    self.assertEqual(result['warnings'], [])
                else:
                    self.assertNotIn('(1:3)', result['abml'])
                    self.assertTrue(any('competing intrachain VH/VL' in note for note in result['pending']))

    def test_scfab_requires_a_long_linker(self) -> None:
        for kinds in (('VH', 'CH1', 'VL', 'CL'), ('VL', 'CL', 'VH', 'CH1')):
            for length in (15, 23, 24, 29, 30, 32):
                with self.subTest(length=length, kinds=kinds):
                    linker = ('GGGGS' * 7)[:length]
                    sequence = f'AAAAWWWW{linker}FFFFYYYY'
                    start = 8 + length
                    hits = [Hit(kind, offset, offset + 4, 100, 1e-20, kind, 1)
                            for kind, offset in zip(kinds, (0, 4, start, start + 4))]
                    result, = annotate(read_chains(f'>scFab\n{sequence}', 'fasta'), [hits])
                    self.assertEqual([d['type'] for d in result['chains'][0]['domains']], [*kinds[:2], 'L', *kinds[2:]])
                    self.assertEqual('(2:5)' in result['abml'], length >= 24)
                    self.assertEqual(any(w["code"] == "scfab_short" for w in result["warnings"]), 24 <= length < 30)

    def test_scfab_import_binds_the_retained_upper_hinge_cysteine(self) -> None:
        linker = 'GGGGS' * 6
        for hinge in ('EPKSC', 'EPKSCD'):
            with self.subTest(hinge=hinge):
                light_start = 8 + len(hinge + linker)
                sequence = f'AAAADDDD{hinge}{linker}FFFFFNRGEC'
                hits = [Hit('VH', 0, 4, 100, 1e-30, 'human_H', 1),
                        Hit('CH1', 4, 8, 100, 1e-30, 'P01857_CH1', 1),
                        Hit('VL', light_start, light_start + 4, 100, 1e-30, 'human_K', 1),
                        Hit('CL', light_start + 4, len(sequence), 100, 1e-30, 'P01834_CL', 1)]
                result, = annotate(read_chains(f'>scfab\n{sequence}', 'fasta'), [hits])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['VH', 'CH1', 'H', 'L', 'VL', 'CL'])
                bond, = result['structure_annotations']['disulfides']
                self.assertEqual((bond['left']['chainPosition'], bond['right']['chainPosition'], bond['evidence']),
                                 (13, len(sequence), 'predicted'))

    def test_mixed_igg2_igg4_a231_belongs_to_hinge(self) -> None:
        ch1, ch2 = 'ACDE' * 24, 'PEFLGGPS' * 12
        hinge = 'ERKCCVECPPCPA'
        start = len(ch1 + hinge)
        profiles = {'P01859_CH1': ch1, 'P01861_CH2': ch2}
        hits = [Hit('CH1', 0, len(ch1), 100, 1e-20, 'P01859_CH1', 1, model_span=(0, len(ch1))),
                Hit('CH2', start, start + len(ch2), 100, 1e-20, 'P01861_CH2', 1, model_span=(0, len(ch2)))]
        result, = annotate(read_chains(f'>hybrid\n{ch1 + hinge + ch2}', 'fasta'), [hits], profiles)
        self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['CH1', 'H', 'CH2'])
        _, hinge_record, ch2_record = result['domain_annotations']
        self.assertEqual((hinge_record['eu']['residues'][-1]['eu'], hinge_record['eu']['residues'][-1]['observed']), (231, 'A'))
        self.assertEqual(ch2_record['eu']['residues'][0]['eu'], 232)
        self.assertIn('IgG2', [record.get('subclass') for record in result['domain_metadata'].values()])
        self.assertTrue(any('IgG2 Fc hinge disulfides require review' in note for note in result['pending']))

    def test_igg3_nonreference_hinge_marks_repeated_segment_for_review(self) -> None:
        for hinge, expected in (('CPRCP' * 3, True), ('CPRCP' + 'ACDE' * 3, False)):
            with self.subTest(hinge=hinge):
                ch2_start = 4 + len(hinge)
                hits = [Hit('CH1', 0, 4, 100, 1e-30, 'P01860_CH1', 1),
                        Hit('CH2', ch2_start, ch2_start + 4, 100, 1e-30, 'P01860_CH2', 1)]
                result, = annotate(read_chains(f'>heavy\nACDE{hinge}FGHI', 'fasta'), [hits])
                _, gap, _ = result['chains'][0]['domains']
                self.assertEqual(gap['type'], 'X')
                candidate = {'type': 'H', 'evidence': 'igg3_polymorphic_hinge'} if expected else None
                self.assertEqual(gap.get('candidate'), candidate)
                self.assertTrue(any('IgG3 Fc hinge is unassigned' in note for note in result['pending']))
                self.assertEqual(any('Polymorphic hinge candidate' in note for note in result['pending']), expected)

    def test_igg3_repeat_variants_with_anchored_flanks_are_recognized(self) -> None:
        for copies in (1, 2, 3):
            with self.subTest(copies=copies):
                hinge = 'ELKTPLGDTTHTCPRCP' + 'EPKSCDTPPPCPRCP' * copies + 'A'
                boundary = 4 + len(hinge)
                hits = [Hit('CH1', 0, 4, 100, 1e-30, 'P01860_CH1', 1),
                        Hit('CH2', boundary, boundary + 4, 100, 1e-30, 'P01860_CH2', 1)]
                result, = annotate([Chain('m', 'heavy', 'ACDE' + hinge + 'FGHI')], [hits])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['CH1', 'H', 'CH2'])
                self.assertTrue(any('IgG3 Fc hinge disulfides require review' in note for note in result['pending']))

    def test_truncated_lambda3_uses_verified_kabat_cysteine_for_the_fab_bond(self) -> None:
        heavy, light = 'ACDE', 'VAPTEC'
        ch1 = {
            'id': 1,
            'type': 'CH1',
            'start': 1,
            'end': 4,
            'confidence': 'high',
            'profile': 'P01861_CH1',
            'eu': {'residues': [{'eu': 131, 'chain_position': 2, 'observed': 'C'}]},
        }
        cl = {
            'id': 2,
            'type': 'CL',
            'start': 1,
            'end': 6,
            'confidence': 'high',
            'profile': 'P0DOY3_CL',
            'eu': {
                'coordinate_system': 'Kabat',
                'residues': [{'eu': 214, 'chain_position': 6, 'observed': 'C'}],
            },
        }
        bonds = resolve_disulfides({'heavy': heavy, 'light': light}, {'heavy': {'domains': [ch1]}, 'light': {'domains': [cl]}},
                                   {1: heavy, 2: light}, {1: [2], 2: [1]}, [], {}, {}, [])
        self.assertEqual([(bond['left']['position'], bond['right']['position']) for bond in bonds], [(2, 6)])

    def test_lambda7_light_type_and_fab_bond_use_the_native_tail(self) -> None:
        heavy, light = 'ACDEFGHIEPKSCDKTHTCPPCPA', 'FFFFVAPAECS'
        heavy_hits = [Hit('VH', 0, 4, 100, 1e-20, 'human_H', 1),
                      Hit('CH1', 4, 8, 100, 1e-20, 'P01857_CH1', 1)]
        light_hits = [Hit('VL', 0, 4, 100, 1e-20, 'human_L', 1),
                      Hit('CL', 4, len(light), 100, 1e-20, 'A0M8Q6_CL', 1)]
        chains = [Chain('fab', 'heavy', heavy), Chain('fab', 'light', light)]
        result, = annotate(chains, [heavy_hits, light_hits], {'P01857_CH1': 'FGHI'})
        cl = result['chains'][1]['domains'][1]
        self.assertEqual(result['domain_metadata'][cl['id']]['lightType'], 'lambda')
        bond, = result['structure_annotations']['disulfides']
        self.assertEqual((bond['right']['chain'], bond['right']['position'], bond['right']['chainPosition']), ('light', 6, 10))

    def test_fab2_requires_two_paired_terminal_igg1_hinges(self) -> None:
        heavy, light = 'ACDEFGHI', 'WYVTFNRGEC'
        heavy_hits = [Hit('VH', 0, 4, 50, 1e-20, 'human_H', 1),
                      Hit('CH1', 4, 8, 50, 1e-20, 'P01857_CH1', 1, model_span=(0, 4))]
        light_hits = [Hit('VL', 0, 4, 50, 1e-20, 'human_K', 1),
                      Hit('CL', 4, 10, 50, 1e-20, 'P01834_CL', 1)]
        for tail, two_arms, expected in (
            ('EPKSCDKTHTCPPC', True, [(19, 19), (22, 22)]),
            ('EPKSCDKTHTCPPS', True, []),
            ('EPKSCDKTHTCPPC', False, []),
        ):
            with self.subTest(tail=tail, two_arms=two_arms):
                records = [('H1', heavy + tail, heavy_hits), ('L1', light, light_hits)]
                if two_arms:
                    records += [('H2', heavy + tail, heavy_hits), ('L2', light, light_hits)]
                result, = annotate([Chain('fab', name, seq) for name, seq, _ in records],
                                   [hits for _, _, hits in records], {'P01857_CH1': 'FGHI'})
                bonds = result.get('structure_annotations', {}).get('disulfides', [])
                interheavy = [(bond['left']['chainPosition'], bond['right']['chainPosition']) for bond in bonds
                              if all(bond[side]['chain'].startswith('H') for side in ('left', 'right'))]
                self.assertEqual(interheavy, expected)

        leader = 'MKWVTFISLLFLFSSAYS'
        tags = [('', spacer + 'H' * n, True) for spacer in ('', 'GS', 'LE') for n in range(6, 11)]
        rejected = [('', tag, False) for tag in ('HHHHH', 'H' * 11, 'GHHHHHH', 'GAHHHHHH', 'GSHHHHHHA', 'AHHHHHHA')]
        for prefix, tag, paired in (*tags, *rejected, (leader, '', True), (leader, 'HHHHHH', True),
                                    ('SG', '', False), ('', 'XXXX', False)):
            with self.subTest(prefix=prefix, tag=tag):
                offset = len(prefix)
                shifted = [replace(h, start=h.start + offset, end=h.end + offset) for h in heavy_hits]
                seq = prefix + heavy + 'EPKSCDKTHTCPPC' + tag
                records = [(f'H{i}', seq, shifted) for i in (1, 2)] + [(f'L{i}', light, light_hits) for i in (1, 2)]
                result, = annotate([Chain('fab', name, value) for name, value, _ in records],
                                   [hits for _, _, hits in records], {'P01857_CH1': 'FGHI'})
                bonds = result.get('structure_annotations', {}).get('disulfides', [])
                sites = [(b['left']['chainPosition'], b['right']['chainPosition'], b['evidence']) for b in bonds
                         if all(b[side]['chain'].startswith('H') for side in ('left', 'right'))]
                self.assertEqual(sites, [(i + offset, i + offset, 'predicted') for i in (19, 22)] if paired else [])
                if not paired:
                    self.assertTrue(any('review' in item for item in result['pending']))

    def test_igg4_review_messages_use_numbered_single_letter_sites(self) -> None:
        domains = [
            {'id': 1, 'type': 'H', 'eu': {'reference': 'P01861', 'residues': [{'eu': 228, 'observed': 'S'}]}},
            {'id': 2, 'type': 'CH2'},
            {'id': 3, 'type': 'CH3', 'eu': {'pairing_role': 'KIH-hole', 'residues': [{'eu': 409, 'observed': 'R'}]}},
        ]
        pending, warnings = [], []
        _review_igg4_fc('example', domains, 2, set(), pending, warnings, cfae_pair=False)
        self.assertIn('EU R409.', pending[0])
        self.assertIn('EU S228.', pending[1])
        self.assertEqual([warning['message'] for warning in warnings], pending)

    def test_fc_hinge_bonds_require_compatible_local_evidence(self) -> None:
        for accession, ch2_ref, present, expected in (
            ('P01857', 'P01861', True, ['predicted', 'predicted']),
            ('P01857', 'P01861', False, []),
            ('P01859', 'P01861', True, []),
            ('P01860', 'P01861', True, []),
            ('P01859', 'P01859', True, []),
            ('P01860', 'P01860', True, []),
            ('P01861', 'P01861', True, ['canonical', 'canonical']),
        ):
            with self.subTest(accession=accession, ch2=ch2_ref, both_sites=present):
                chain_names = ('a', 'b')
                hinge = 'CC' if present else 'CS'
                chains, numbering, final = {}, {}, {}
                for index, name in enumerate(chain_names):
                    first = index * 3 + 1
                    domains = [{'type': kind, 'id': first + offset, 'start': start, 'end': end, 'confidence': 'high', 'profile': profile}
                               for offset, (kind, start, end, profile) in enumerate((
                                   ('H', 1, 2, ''), ('CH2', 3, 3, f'{ch2_ref}_CH2'), ('CH3', 4, 4, f'{ch2_ref}_CH3')))]
                    chains[name] = {'name': name, 'domains': domains}
                    numbering[first] = {
                        'reference': accession,
                        'residues': [
                            {'eu': position, 'chain_position': i + 1, 'observed': aa}
                            for i, (position, aa) in enumerate(zip((226, 229), hinge))
                        ],
                    }
                    final.update({first: hinge, first + 1: 'A', first + 2: 'A'})
                pending: list[str] = []
                bonds = resolve_disulfides(dict.fromkeys(chain_names, hinge + 'AA'), chains, final, {},
                                           infer_fc_pairs(list(chains.values())), {}, numbering, pending)
                self.assertEqual(any('mixed-subclass Fc requires review' in note for note in pending), accession != ch2_ref)
                self.assertEqual([bond['evidence'] for bond in bonds], expected)
                if bonds:
                    self.assertEqual([bond['source'] for bond in bonds],
                                     [f'Paired Fc hinge modules · {accession} EU C{site}' for site in (226, 229)])
                if accession in {'P01859', 'P01860'}:
                    subclass = 'IgG2' if accession == 'P01859' else 'IgG3'
                    self.assertTrue(any(f'{subclass} Fc hinge disulfides require review' in note for note in pending))

    def test_mutated_lambda_keeps_consensus_cysteine_and_shared_light_reports_each_arm(self) -> None:
        cl_profiles = {key: CL_REFERENCES[key][0] for key in ('P0CG04_CL', 'P0DOY2_CL')}
        cl = cl_profiles['P0CG04_CL'][:-1] + 'A'
        hinge = 'EPKSCDKTHTCPPCPA'
        heavy = 'AAAAWWWW' + hinge + 'QQQQRRRR'
        heavy_hits = [Hit(kind, start, start + 4, 100, 1e-20, profile, 1) for kind, start, profile in (
            ('VH', 0, 'human_H'), ('CH1', 4, 'P01857_CH1'), ('CH2', 8 + len(hinge), 'P01857_CH2'),
            ('CH3', 12 + len(hinge), 'P01857_CH3'))]
        light_hits = [Hit('VL', 0, 4, 100, 1e-20, 'human_L', 1), *[
            Hit('CL', 4, 4 + len(cl), score, 1e-20, profile, 1, model_span=(0, len(cl)))
            for profile, score in zip(cl_profiles, (100, 98))]]
        for shared in (False, True):
            with self.subTest(shared=shared):
                fasta = f'>heavy1\n{heavy}\n>light\nFFFF{cl}'
                scans = [heavy_hits, light_hits]
                if shared:
                    fasta += f'\n>heavy2\nTTTT{heavy[4:]}'
                    scans.append(heavy_hits)
                result, = annotate(read_chains(fasta, 'fasta'), scans, cl_profiles)
                eu = next(d['eu'] for d in result['domain_annotations'] if d['domain_type'] == 'CL')
                self.assertEqual(eu['alternate_reference'], 'P0DOY2_CL')
                bonds = result['structure_annotations']['disulfides']
                light_bonds = [bond for bond in bonds if bond['right']['chain'] == 'light']
                if shared:
                    self.assertEqual(light_bonds, [])
                    shared_notes = [note for note in result['pending'] if 'CL record is shared' in note]
                    self.assertEqual(len(shared_notes), 2)
                    for note in shared_notes:
                        self.assertRegex(note, r'candidate at C\d+ / C\d+ requires review')
                    self.assertEqual(len(result['common_light_pair_candidates']), 1)
                else:
                    bond, = light_bonds
                    self.assertEqual(bond['right']['chainPosition'], len(cl) + 3)

    def test_cfae_and_art_s3_require_their_complementary_roles(self) -> None:
        for accession, signatures, design in (
            ('P01857', ('F405L', 'K409R'), 'cfae'), ('Y14737', ('F405L', 'K409R'), 'cfae'),
            ('P01861', ('F405L', 'R409K'), 'cfae'), ('P01857', ('D356K', 'K439E'), 'arts3'),
        ):
            with self.subTest(accession=accession, design=design):
                ch2 = 'ACDE' * 25
                ch3 = list('ACDEFGHIKLMNPQRSTVWY' * 5)
                positions = eu_positions(accession, 'CH3', len(ch3))
                for signature in signatures:
                    ch3[positions.index(int(signature[1:-1]))] = signature[0]
                profile = f'{accession}_CH3'
                refs = {profile: ''.join(ch3)}
                hits = [Hit('CH2', 0, len(ch2), 100, 1e-20, f'{accession}_CH2', 1),
                        Hit('CH3', len(ch2), len(ch2) + len(ch3), 100, 1e-20, profile, 1, model_span=(0, len(ch3)))]
                sequences = []
                for signature in signatures:
                    edited = ch3.copy()
                    edited[positions.index(int(signature[1:-1]))] = signature[-1]
                    sequences.append(ch2 + ''.join(edited))
                if accession == 'P01857' and design == 'cfae':
                    fasta = f'>wt\n{ch2 + refs[profile]}\n>mutant\n{sequences[1]}'
                    single, = annotate(read_chains(fasta, 'fasta'), [hits, hits], refs)
                    self.assertEqual(single['fc_pair_candidates'], [])
                    self.assertIn({
                        'code': 'fc_pairing',
                        'message': 'mutant: Fc pairing role cFAE-K409R requires a complementary Fc chain.',
                    }, single['warnings'])
                for symmetric in (False, True):
                    left = sequences[int(symmetric)]
                    fasta = f'>left\n{left}\n>right\n{sequences[1]}'
                    result, = annotate(read_chains(fasta, 'fasta'), [hits, hits], refs)
                    eus = [chain['domains'][-1]['eu'] for chain in result['chains']]
                    if accession == 'P01861':
                        self.assertEqual(result['fc_pair_candidates'], [])
                        self.assertEqual([eu['presets'] for eu in eus], [['IgG4-R409K']] * 2 if symmetric else [[], ['IgG4-R409K']])
                        self.assertEqual([eu['substitutions'][0]['name'] for eu in eus], [signatures[int(symmetric)], signatures[1]])
                    elif symmetric:
                        self.assertEqual(result['fc_pair_candidates'], [])
                        if design == 'arts3':
                            self.assertEqual([eu['presets'] for eu in eus], [[], []])
                            self.assertTrue(all(eu['substitutions'][0]['name'] == 'K439E' for eu in eus))
                    else:
                        pair, = result['fc_pair_candidates']
                        self.assertEqual(pair['evidence'], f'complementary_{design}_eu_signatures')
                        roles = [f'cFAE-{site}' for site in signatures] if design == 'cfae' else ['ARTS3-pos-D', 'ARTS3-neg']
                        self.assertEqual([eu['presets'] for eu in eus], [[role] for role in roles])

    def test_igg4_cfae_pairs_double_mutant_with_verified_f405_r409(self) -> None:
        profile = 'P01861_CH3'
        ch2 = 'ACDE' * 25
        ch3 = ('GQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSRLTVDKSRWQE'
               'GNVFSCSVMHEALHNHYTQKSLSLSL')
        positions = eu_positions('P01861', 'CH3', len(ch3))
        edited = list(ch3)
        edited[positions.index(405)] = 'L'
        edited[positions.index(409)] = 'K'
        query = ch2 + ''.join(edited)
        hits = [Hit('CH2', 0, len(ch2), 100, 1e-20, 'P01861_CH2', 1),
                Hit('CH3', len(ch2), len(query), 100, 1e-20, profile, 1, model_span=(0, len(ch3)))]
        fasta = f'>wt\n{ch2}{ch3}\n>double\n{query}'
        result, = annotate(read_chains(fasta, 'fasta'), [hits, hits], {profile: ch3})
        self.assertEqual(result['fc_pair_candidates'], [{
            'chains': ['double', 'wt'],
            'confidence': 'tentative',
            'evidence': 'complementary_cfae_eu_signatures',
        }])
        self.assertEqual([chain['domains'][-1]['eu']['presets'] for chain in result['chains']],
                         [['GKdel'], ['cFAE-F405L-R409K', 'GKdel']])
        self.assertEqual(infer_fc_pairs([*result['chains'], {**result['chains'][0], 'name': 'competitor'}]), [])
        wt_eu = result['chains'][0]['domains'][-1]['eu']
        wt_eu['alternate_reference'] = 'P01857_CH3'
        self.assertEqual(infer_fc_pairs(result['chains']), [])
        wt_eu['alternate_reference'] = None
        wt_eu['residues'] = [site for site in wt_eu['residues'] if site['eu'] != 405]
        self.assertEqual(infer_fc_pairs(result['chains']), [])

    def test_grouped_input_and_invalid_sequences(self):
        fasta = read_chains('>heavy\nACDE\n>light\nFGHI', 'fasta', '中文')
        csv = read_chains('ID,Chain,Sequence\n中文,heavy,ACDE\n中文,light,FGHI', 'csv')
        self.assertEqual(fasta, csv)
        for invalid in ('ACDE', '>one\nAC1', '>one\nACß', '>one\nAC\n>one\nDE'):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                read_chains(invalid, 'fasta')

    def test_csv_rejects_duplicate_headers_and_wrong_row_width(self):
        for text in ('ID,id,Chain,Sequence\nm,m,h,ACDE', 'ID,Chain,Sequence\nm,h,ACDE,extra',
                     'ID,Chain,Sequence,Notes\nm,h,ACDE'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                read_chains(text, 'csv')
        self.assertEqual(read_chains('ID,Chain,Sequence,Notes\nm,h,ACDE,', 'csv')[0].sequence, 'ACDE')

    def test_geometry_confidence_and_exact_scoring(self):
        chains = read_chains('>chain1\nACDEGGGSHIKL\n>chain2\nACDE', 'fasta', 'm1')
        hit = Hit('VH', 0, 4, 36, 1e-12, 'test-variable', 0.95)
        near = Hit('VHH', 0, 3, 33, 1e-9, 'test-alternative', 0.80)
        constant = Hit('CH1', 8, 12, 28, 1e-4, 'test-constant', 0.65)
        result = annotate(chains, [[near, constant, hit], [hit]])
        molecule = result[0]
        self.assertEqual(molecule['abml'], 'VH.a(1)-L(2)[LENGTH:4]-CH1(3)|VH.a(4)')
        self.assertEqual(molecule['domain_sequences'], {'1': 'ACDE', '2': 'GGGS', '3': 'HIKL', '4': 'ACDE'})
        self.assertIn('Overlapping possible VHH', ' '.join(molecule['pending']))
        self.assertEqual({w['code'] for w in molecule['warnings']}, {'profile_overlap', 'profile_confidence'})
        self.assertEqual(molecule['chains'][0]['domains'][2]['confidence'], 'tentative')
        self.assertEqual(score({('m1', 'chain1'): 'VH L CH1', ('m1', 'chain2'): 'VL'}, result)['molecule_accuracy'], 0)
        self.assertEqual(score({('m1', 'chain1'): 'VH L CH1', ('m1', 'chain2'): 'VH'}, result)['chain_accuracy'], 1)

    def test_short_variable_constant_junction_uses_high_confidence_envelopes(self):
        chain = read_chains('>junction\nACDESSTGHIK', 'fasta')
        for left_end, right_start, evalue, expected in (
            (5, 5, 1e-20, ['VL', 'CH1']),
            (5, 6, 1e-20, ['VL', 'X', 'CH1']),
            (6, 4, 1e-20, ['VL', 'X', 'CH1']),
            (5, 5, 1e-5, ['VL', 'X', 'CH1']),
        ):
            with self.subTest(left_end=left_end, right_start=right_start, evalue=evalue):
                left = Hit('VL', 0, 4, 50, evalue, 'left', 0.95, (0, left_end))
                right = Hit('CH1', 6, 11, 50, 1e-20, 'right', 0.95, (right_start, 11))
                result, = annotate(chain, [[left, right]])
                domains = result['chains'][0]['domains']
                self.assertEqual([domain['type'] for domain in domains], expected)
                if evalue == 1e-20 and left_end <= right_start:
                    self.assertEqual(domains[0]['end'], 5)
                    self.assertEqual(domains[0]['junction_adjustment']['alignment_end'], 4)
                    self.assertTrue(all(a['end'] + 1 == b['start'] for a, b in zip(domains, domains[1:])))
                    self.assertEqual(domains[-1]['start'], right_start + 1)

    def test_observed_fab_junctions_preserve_exact_input(self) -> None:
        for v, profile, left in [('VH', 'human_H', 'WGQGTLVTVSS'), ('VL', 'human_K', 'FGQGTKVEIK'),
                                 ('VL', 'human_L', 'FGGGTKLTVL')]:
            for c, cp, prefix in [('CH1', 'P01857_CH1', 'ASTKGPSVFPLA'), ('CL', 'P01834_CL', 'RTVAAPSVFIFP'),
                                  ('CL', 'P0CG04_CL', 'GQPKANPTVTLF'), ('CL', 'A0M8Q6_CL', 'GQPKAAPSVTLF')]:
                for op, skip in [('insert', 0), ('substitute', 1)]:
                    if (v, c) == ('VL', 'CH1'):
                        continue  # This seam requires a crossed Fab partner.
                    with self.subTest(v=profile, c=cp, op=op):
                        right = 'S' + prefix[skip:]
                        seq = left + right
                        chain = read_chains(f'>sample\n{seq}', 'fasta')
                        n = len(left)
                        hits = [Hit(v, 0, n, 50, 1e-20, profile, .95, (0, n + 1)),
                                Hit(c, n + 1, len(seq), 50, 1e-20, cp, .95, model_span=(skip, len(prefix)))]
                        result, = annotate(chain, [hits])
                        var, const = result['chains'][0]['domains']
                        self.assertEqual((var['type'], var['end'], const['type'], const['start']), (v, n, c, n + 1))
                        obs = const['junction_observation']
                        self.assertEqual((obs['operation'], obs['position'], obs['constant_reference'], obs['variable_flank']),
                                         (op, n + 1, cp, left))
                        self.assertIn({'placement': 'constant', 'operation': op, 'reference': prefix[0] if skip else '', 'observed': 'S'},
                                      [record.get('observedJunction') for record in result['domain_metadata'].values()])
                        self.assertEqual(result['domain_sequences'], {'1': left, '2': right})

    def test_crossed_seam_emits_one_linker_for_scan_gaps_or_absorbed_residues(self) -> None:
        constant = 'ASTKGPSVFPLA'
        partner = [Hit('VH', 0, 4, 50, 1e-20, 'vh', 1), Hit('CL', 4, 8, 50, 1e-20, 'cl', 1)]
        for v_profile, variable in [('human_K', 'FGQGTKVEIK'), ('human_L', 'FGGGTKLTVL')]:
            cut = len(variable)
            for operation, replaced in [('insert', 0), ('substitute', 1)]:
                for spacer in ('S', 'G', 'SS', 'GS', 'SG', 'GG'):
                    observed = variable + spacer + constant[replaced:]
                    linker_end = cut + len(spacer)
                    alignments = [(cut, linker_end, replaced), (linker_end, linker_end, replaced),
                                  (cut, linker_end - 1, 0), (cut, linker_end + 1, replaced + 1)]
                    for v_end, c_start, model_start in alignments:
                        with self.subTest(v_profile=v_profile, operation=operation, spacer=spacer,
                                          v_end=v_end, c_start=c_start):
                            chains = read_chains(f'>fd\n{observed}\n>partner\nACDEFGHI', 'fasta')
                            short = [Hit('VL', 0, v_end, 50, 1e-20, v_profile, .95, (0, linker_end)),
                                     Hit('CH1', c_start, len(observed), 50, 1e-20, 'P01857_CH1', .95,
                                         (cut, len(observed)), (model_start, len(constant)))]
                            result, = annotate(chains, [short, partner])
                            vl, linker, ch1 = result['chains'][0]['domains']
                            self.assertEqual((vl['end'], linker['type'], linker['start'], linker['end'], ch1['start']),
                                             (cut, 'L', cut + 1, linker_end, linker_end + 1))
                            obs = ch1['junction_observation']
                            self.assertEqual(obs['reference_position'], 118 if replaced else None)
                            self.assertEqual(obs['observed_residue'], spacer)
                            ref = 'A' if replaced else '-'
                            self.assertIn({'placement': 'linker', 'operation': operation,
                                          'reference': '' if ref == '-' else ref, 'observed': spacer},
                                          [record.get('observedJunction') for record in result['domain_metadata'].values()])
                            self.assertIn(f"L({linker['id']})[LENGTH:{len(spacer)}]", result['abml'])
                            self.assertEqual(result['domain_sequences'][str(linker['id'])], spacer)
                            self.assertEqual(result['domain_sequences'][str(ch1['id'])], constant[replaced:])
                            standalone, = annotate(chains[:1], [short])
                            self.assertEqual(standalone['chains'][0]['domains'], result['chains'][0]['domains'])
                            self.assertEqual(standalone['fab_pair_candidates'], [])

    def test_standalone_vl_ch1_gap_requires_local_boundary_evidence(self) -> None:
        constant = 'ASTKGPSVFPLA'
        for tail, gap, prefix, coverage, model_start in (
            ('AAAAAAAAIK', 'S', constant, .95, 0),
            ('FGQGTKVEIK', 'S', 'ASTKGAAAAAAA', .95, 0),
            ('FGQGTKVEIK', 'S', constant, .75, 0),
            ('FGQGTKVEIK', 'S', constant, .95, 2),
            ('FGQGTKVEIK', 'ST', constant, .95, 0),
            ('FGQGTKVEIK', 'SSS', constant, .95, 0),
        ):
            with self.subTest(tail=tail, gap=gap, prefix=prefix, coverage=coverage, model_start=model_start):
                sequence = tail + gap + prefix
                hits = [Hit('VL', 0, len(tail), 50, 1e-20, 'human_K', .95),
                        Hit('CH1', len(tail + gap), len(sequence), 50, 1e-20, 'P01857_CH1', coverage,
                            model_span=(model_start, 98))]
                result, = annotate(read_chains(f'>light\n{sequence}', 'fasta'), [hits])
                self.assertEqual([domain['type'] for domain in result['chains'][0]['domains']], ['VL', 'X', 'CH1'])
                self.assertNotIn('observed:v2', result['abml'])
                self.assertEqual(result['domain_sequences']['2'], gap)

    def test_short_gly_ser_gap_outside_crossed_fab_stays_unassigned(self) -> None:
        for kind, profile, variable, constant_kind, constant_profile, constant in (
            ('VH', 'human_H', 'WGQGTLVTVSS', 'CH1', 'P01857_CH1', 'ASTKGPSVFPLA'),
            ('VL', 'human_K', 'FGQGTKVEIK', 'CL', 'P01834_CL', 'RTVAAPSVFIFP'),
        ):
            with self.subTest(kind=kind, constant_kind=constant_kind):
                sequence = variable + 'SS' + constant
                hits = [Hit(kind, 0, len(variable), 50, 1e-20, profile, .95),
                        Hit(constant_kind, len(variable) + 2, len(sequence), 50, 1e-20, constant_profile, .95,
                            model_span=(0, len(constant)))]
                result, = annotate(read_chains(f'>conventional\n{sequence}', 'fasta'), [hits])
                self.assertEqual([domain['type'] for domain in result['chains'][0]['domains']], [kind, 'X', constant_kind])
                self.assertNotIn('observed:v2', result['abml'])

    def test_junction_with_abutting_alignments_is_observed_not_reapplied(self) -> None:
        left, native = 'FGQGTKVEIK', 'GQPKAAPSVTLF'
        for prefix, offset, op in [(native, 0, None), ('S' + native[1:], 0, 'substitute'), ('S' + native, 1, 'insert')]:
            with self.subTest(op=op):
                seq = left + prefix
                cut = len(left) + offset  # variable alignment can include the inserted S
                hits = [Hit('VL', 0, cut, 100, 1e-20, 'human_K', .95),
                        Hit('CL', cut, len(seq), 100, 1e-20, 'P0DOY2_CL', .95, model_span=(0, 12))]
                result, = annotate(read_chains(f'>sample\n{seq}', 'fasta'), [hits])
                var, const = result['chains'][0]['domains']
                self.assertEqual((var['end'], const['start']), (len(left), len(left) + 1))
                self.assertEqual(const.get('junction_observation', {}).get('operation'), op)
                self.assertEqual(result['domain_sequences'], {'1': left, '2': prefix})

    def test_unconfirmed_fab_gaps_remain_unassigned(self) -> None:
        for tail, gap, prefix, profile, evalue, model_start in (
            ('WGQGTLVTVSA', 'S', 'ASTKGPSVFPLA', 'P01857_CH1', 1e-20, 0),  # wrong V flank
            ('WGQGTLVTVSS', 'S', 'ASTKGAAAAAAA', 'P01857_CH1', 1e-20, 0),  # wrong constant flank
            ('WGQGTLVTVSS', 'S', 'ASTKGPSVFPLA', 'unknown', 1e-20, 0),
            ('WGQGTLVTVSS', 'S', 'ASTKGPSVFPLA', 'P01857_CH1', 1e-5, 0),
            ('WGQGTLVTVSS', 'S', 'ASTKGPSVFPLA', 'P01857_CH1', 1e-20, 2),
            ('WGQGTLVTVSS', 'SS', 'ASTKGPSVFPLA', 'P01857_CH1', 1e-20, 0),
            ('WGQGTLVTVSS', 'T', 'ASTKGPSVFPLA', 'P01857_CH1', 1e-20, 0),
        ):
            with self.subTest(tail=tail, gap=gap, prefix=prefix, profile=profile, evalue=evalue, model_start=model_start):
                seq = tail + gap + prefix
                hits = [Hit('VH', 0, len(tail), 100, evalue, 'human_H', .95),
                        Hit('CH1', len(tail + gap), len(seq), 100, 1e-20, profile, .95, model_span=(model_start, 98))]
                result, = annotate(read_chains(f'>sample\n{seq}', 'fasta'), [hits])
                self.assertFalse(any('observedJunction' in record for record in result['domain_metadata'].values()))
                self.assertEqual(result['domain_sequences']['2'], gap)
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['VH', 'X', 'CH1'])

    def test_n_terminal_fusion_hinge_requires_contiguous_fc_and_reference_suffix(self) -> None:
        receptor = 'MKTAVDLQKNSATVQVAGHSTVEK'
        for upstream, hinge, profile, model_start, ch3_gap, expected in (
            (receptor, 'DKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            (receptor, 'EPKSCDKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            (receptor + 'A', 'THTCPPCPA', 'P01857_CH2', 0, 0, True),
            (receptor, 'HTCPPCPA', 'P01857_CH2', 0, 0, True),
            (receptor, 'CPPCPA', 'P01857_CH2', 0, 0, True),
            (receptor, 'PPCPSCPA', 'P01861_CH2', 0, 0, True),
            (receptor, 'CPSCPA', 'P01861_CH2', 0, 0, True),
            (receptor, 'APPAPA', 'P01857_CH2', 0, 0, True),
            (receptor, 'SPSCPA', 'P01861_CH2', 0, 0, True),
            (receptor, 'PPCPA', 'P01857_CH2', 0, 0, False),
            (receptor, 'VPPVPA', 'P01857_CH2', 0, 0, False),
            (receptor, 'ESKYGPPCPSCPA', 'P01861_CH2', 0, 0, True),
            (receptor, 'ESKYGPPCPPCPA', 'P01861_CH2', 0, 0, True),
            (receptor, 'DKTHTCAPCPA', 'P01857_CH2', 0, 0, False),
            (receptor, 'DKTHTCPPCPA', 'P01861_CH2', 0, 0, False),
            (receptor, 'DKTHTCPPCPA', 'P01857_CH2', 1, 0, False),
            (receptor, 'DKTHTCPPCPA', 'P01857_CH2', 0, 1, False),
            ('', 'DKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            ('', 'EPKSCDKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            ('', 'EPKSSDKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            ('', 'EPKSSDKTHTSPPCPA', 'P01857_CH2', 0, 0, True),
            (receptor, 'ESKYGPPCPPSPA', 'P01861_CH2', 0, 0, True),
        ):
            with self.subTest(hinge=hinge, profile=profile, model_start=model_start, ch3_gap=ch3_gap, upstream=bool(upstream)):
                ch2_start = len(upstream + hinge)
                ch2_end = ch2_start + 4
                seq = upstream + hinge + 'PELL' + 'A' * ch3_gap + 'QPRE'
                hits = [Hit('CH2', ch2_start, ch2_end, 100, 1e-20, profile, .95, model_span=(model_start, 110)),
                        Hit('CH3', ch2_end + ch3_gap, len(seq), 100, 1e-20, 'P01857_CH3', .95)]
                result, = annotate(read_chains(f'>fusion\n{seq}', 'fasta'), [hits])
                domains = result['chains'][0]['domains']
                self.assertEqual([d['type'] for d in domains[:2]],
                                 ['H', 'CH2'] if expected and not upstream else ['X', 'H' if expected else 'CH2'])
                if expected:
                    offset = bool(upstream)
                    self.assertEqual((domains[offset]['start'], domains[offset]['end'], domains[offset + 1]['start']),
                                     (len(upstream) + 1, ch2_start, ch2_start + 1))
                    self.assertEqual(domains[offset]['confidence'], 'tentative')
                    self.assertEqual(result['domain_sequences'][str(1 + offset)], hinge)
                self.assertEqual(''.join(seq[d['start'] - 1:d['end']] for d in domains), seq)

    def test_kappa_cl_first_residue_resolves_only_a_supported_envelope_conflict(self) -> None:
        reference_tail = 'ACDEFGGGTKVDIK'
        for tail, prefix, profile, model_start, competing, expected in (
            (reference_tail, 'GTVAAPSVFIFP', 'P01834_CL', 1, True, True),
            ('ACDEFGPGTKVDIK', 'RTVAAPSVFIFP', 'P01834_CL', 1, True, True),
            ('ACDEFGQGTRLEIK', 'RTVAAPSVFIFP', 'P01834_CL', 1, True, True),
            (reference_tail, 'RTVAAPSVFIFP', 'P01834_CL', 1, True, True),
            (reference_tail, 'STVAAPSVFIFP', 'P01834_CL', 1, True, False),
            (reference_tail, 'GTVAAPSVFAAA', 'P01834_CL', 1, True, False),
            (reference_tail, 'GTVAAPSVFIFP', 'P0CG04_CL', 1, True, False),
            (reference_tail, 'GTVAAPSVFIFP', 'P01834_CL', 0, True, False),
            (reference_tail, 'GTVAAPSVFIFP', 'P01834_CL', 1, False, False),
            ('ACDEFGGGTKVDIA', 'GTVAAPSVFIFP', 'P01834_CL', 1, True, False),
        ):
            with self.subTest(tail=tail, prefix=prefix, profile=profile, model_start=model_start, competing=competing):
                n = len(tail)
                seq = tail + prefix
                hits = [Hit('VL', 0, n, 100, 1e-20, 'human_K', .99, (0, n + 1)),
                        Hit('CL', n + 1, len(seq), 100, 1e-20, profile, .99,
                            (n if competing else n + 1, len(seq)), (model_start, 107))]
                result, = annotate(read_chains(f'>light\n{seq}', 'fasta'), [hits])
                domains = result['chains'][0]['domains']
                if expected:
                    self.assertEqual([d['type'] for d in domains], ['VL', 'CL'])
                    self.assertEqual((domains[0]['end'], domains[1]['start']), (n, n + 1))
                    self.assertEqual(domains[1]['junction_adjustment']['alignment_start'], n + 2)
                    self.assertEqual(result['domain_sequences'], {'1': tail, '2': prefix})
                    self.assertFalse(any('observedJunction' in record for record in result['domain_metadata'].values()))
                elif competing:
                    self.assertEqual([d['type'] for d in domains], ['VL', 'X', 'CL'])
                else:
                    self.assertEqual(domains[0]['end'], n + 1)  # Only VL covers the residue in this control.

    def test_hits_cannot_reintroduce_retired_domain_types(self) -> None:
        for kind in ('VA', 'VB', 'VG', 'VD', 'CA', 'CB', 'CG', 'CD'):
            with self.subTest(kind=kind), self.assertRaisesRegex(ValueError, 'Unsupported hit domain type'):
                Hit(kind, 0, 4, 50, 1e-20, 'legacy', 0.95)

    def test_crossed_light_chain_terminal_hinge_prefix_remains_unassigned(self):
        for tail, expected in (('EPKSC', True), ('AAAAA', False), ('EPKS', False)):
            with self.subTest(tail=tail):
                chain = read_chains(f'>light\nACDEFGHI{tail}', 'fasta')
                hits = [Hit('VL', 0, 4, 50, 1e-20, 'variable', 0.95),
                        Hit('CH1', 4, 8, 50, 1e-20, 'constant', 0.95)]
                result, = annotate(chain, [hits])
                region = result['chains'][0]['domains'][-1]
                self.assertEqual(region['type'], 'X')
                self.assertEqual(region.get('candidate'), {'type': 'H', 'evidence': 'igg_hinge_prefix'} if expected else None)
                self.assertEqual(result['domain_sequences']['3'], tail)

    def test_fab_pair_candidates_require_unique_complementary_chains(self):
        chains = read_chains('>a\nACDEFGHI\n>b\nACDEFGHI\n>c\nACDEFGHI\n>d\nACDEFGHI', 'fasta')
        scans = [[Hit(variable, 0, 4, 50, 1e-20, 'variable', 0.95),
                  Hit(constant, 4, 8, 50, 1e-20, 'constant', 0.95)]
                 for variable, constant in (('VH', 'CH1'), ('VL', 'CL'), ('VH', 'CL'), ('VL', 'CH1'))]
        result, = annotate(chains, scans)
        self.assertEqual(result['fab_pair_candidates'], [
            {'heavy': 'a', 'light': 'b', 'confidence': 'tentative', 'evidence': 'conventional_fab_modules'},
            {'heavy': 'c', 'light': 'd', 'confidence': 'tentative', 'evidence': 'crossed_fab_modules'},
        ])
        competing, = read_chains('>extra\nACDEFGHI', 'fasta')
        weak_competitor = [Hit('VL', 0, 4, 30, 1e-5, 'weak-variable', 0.95), scans[1][1]]
        result, = annotate([*chains, competing], [*scans, weak_competitor])
        self.assertEqual([pair['light'] for pair in result['fab_pair_candidates']], ['d'])
        self.assertEqual(result['abml'].splitlines()[0],
                         'VH.a(1)-CH1(2)|VL.b(3)-CL(4)|VH.c(5:7)-CL(6:8)|VL.c(7:5)-CH1(8:6)|VL.b(9)-CL(10)')
        self.assertIn('fab_pairing', {w['code'] for w in result['warnings']})

    def test_tandem_crossed_fab_leaves_competing_conventional_arms_unpaired(self) -> None:
        hits = [[Hit(kind, start, start + 4, 50, 1e-20, kind, 1)
                 for start, kind in zip(range(0, 4 * len(kinds), 4), kinds, strict=True)]
                for kinds in (('VH', 'CH1', 'VH', 'CL'), ('VH', 'CH1'), ('VL', 'CL'), ('VL', 'CL'), ('VL', 'CH1'))]
        for other in ('ACDEFGHI', 'QCDEFGHI'):
            with self.subTest(equivalent=other.startswith('A')):
                chains = [Chain('m', name, sequence) for name, sequence in zip(
                    ('tandem', 'heavy', 'light-1', 'light-2', 'crossed-light'),
                    ('ACDEFGHIKLMNPQRS', other, 'TACDEFGH', 'TACDEFGH', 'IKLMNPQR'), strict=True)]
                result, = annotate(chains, hits)
                self.assertIn(('tandem', 'crossed-light'),
                              {(p['heavy'], p['light']) for p in result['fab_pair_candidates']})
                self.assertEqual(len(result['fab_pair_candidates']), 3 if other.startswith('A') else 1)
                self.assertEqual('fab_pairing' in {w['code'] for w in result['warnings']}, not other.startswith('A'))

    def test_appended_scfv_retains_original_fab_domain_ids(self):
        chains = read_chains('>heavy\nACDEFGHIGGGGSGGGGSAFDEGGGGSGGGGSGGGGSFGHK\n>light\nACDEFGHI', 'fasta')
        scans = [
            [Hit(kind, start, end, 50, 1e-20, kind, 1) for kind, start, end in
             [('VH', 0, 4), ('CH1', 4, 8), ('VH', 18, 22), ('VL', 37, 41)]],
            [Hit('VL', 0, 4, 50, 1e-20, 'VL', 1), Hit('CL', 4, 8, 50, 1e-20, 'CL', 1)],
        ]
        trace = {}
        result, = annotate(chains, scans, trace=trace)
        self.assertEqual(result['fab_pair_candidates'][0]['heavy'], 'heavy')
        heavy, light = (chain['domains'] for chain in result['chains'])
        links = trace[chains[0].molecule]['partners']
        self.assertEqual(links[heavy[0]['id']], [light[0]['id']])
        self.assertEqual(links[heavy[1]['id']], [light[1]['id']])
        self.assertEqual(links[heavy[3]['id']], [heavy[5]['id']])

    def test_terminal_linker_requires_an_anchored_repeat_and_payload(self):
        anchor = Hit('CH3', 0, 10, 50, 1e-20, 'CH3', 1)
        linker = 'GGGGSGGGGS'
        payload = 'ACDEFGHIKLMNPQRSTVWY'
        self.assertEqual(gap_parts(linker + payload, anchor, None), [('L', None, 10), ('X', None, 20)])
        self.assertEqual(gap_parts(payload + linker, anchor, None), [('X', None, 30)])
        self.assertEqual(gap_parts(linker, anchor, None), [('X', None, 10)])

    # docs/antibody-engineering-qa.md#fc-配对和工程编辑
    def test_two_compatible_fc_chains_pair_without_requiring_hinge_bonds(self) -> None:
        ch2, ch3 = 'PEFLGGPS' * 10, 'QPREPQVY' * 10
        for accession, hinge in (
            ('P01857', 'EPKSCDKTHTCPPCPA'), ('P01857', 'EPKSCDKTHTSPPSPA'),
            ('P01859', 'ERKCCVECPPCPA'), ('P01860', 'ELKTPLGDTTHTCPRCPEPKSCDTPPPCPRCPA'),
            ('P01861', 'ESKYGPPCPSCPA'),
        ):
            with self.subTest(accession=accession, hinge=hinge):
                offset = len(hinge)
                sequence = hinge + ch2 + ch3
                hits = [
                    Hit('CH2', offset, offset + len(ch2), 100, 1e-20, f'{accession}_CH2', 1),
                    Hit('CH3', offset + len(ch2), len(sequence), 100, 1e-20, f'{accession}_CH3', 1),
                ]
                chains = [Chain('Fc', name, sequence) for name in ('a', 'b')]
                result, = annotate(chains, [hits, hits])
                a, b = (next(d['id'] for d in row['domains'] if d['type'] == 'CH3') for row in result['chains'])
                if accession in {'P01859', 'P01860'}:
                    self.assertEqual(result['fc_pair_candidates'], [])
                    self.assertTrue(any(w['code'] == 'outside_scope' for w in result['warnings']))
                    continue
                self.assertIn(f'CH3({a}:{b})', result['abml'])
                self.assertIn(f'CH3({b}:{a})', result['abml'])
                self.assertNotIn(f'CH3({a}:{b})' + '{', result['abml'])
                self.assertNotIn(f'CH3({b}:{a})' + '{', result['abml'])
                self.assertEqual(result['fc_pair_candidates'][0]['chains'], ['a', 'b'])
                extra, = annotate([*chains, Chain('Fc', 'c', sequence)], [hits, hits, hits])
                self.assertEqual(extra['fc_pair_candidates'], [])

    def test_new_fc_pairs_require_complementary_and_unambiguous_ch3_signatures(self) -> None:
        def module(name: str, changes: tuple[str, ...]) -> dict:
            eu = {'reference': 'P01857', 'substitutions': [{'name': change} for change in changes]}
            eu['pairing_role'] = fc_role(eu)
            ch2 = {'type': 'CH2', 'start': 1, 'end': 110, 'confidence': 'high'}
            ch3 = {'type': 'CH3', 'start': 111, 'end': 216, 'confidence': 'high', 'eu': eu}
            return {'name': name, 'domains': [ch2, ch3]}

        for design, first, second in (
            ('zw1', ('T350V', 'L351Y', 'F405A', 'Y407V'), ('T350V', 'T366L', 'K392L', 'T394W')),
            ('ew_rvt', ('K360E', 'K409W'), ('Q347R', 'D399V', 'F405T')),
        ):
            with self.subTest(design=design):
                left, right = module('left', first), module('right', second)
                pair, = infer_fc_pairs([left, right])
                self.assertEqual(pair['evidence'], f'complementary_{design}_eu_signatures')
                pending: list[str] = []
                self.assertEqual(infer_fc_pairs([left], pending), [])
                self.assertTrue(any('requires a complementary Fc chain' in note for note in pending))
                pending.clear()
                self.assertEqual(infer_fc_pairs([module('mixed', (*first, 'T366W')), right], pending), [])
                self.assertTrue(any('Multiple CH3 pairing signatures' in note for note in pending))
                pending.clear()
                self.assertEqual(infer_fc_pairs([left, right, module('competitor', second)], pending), [])
                self.assertTrue(any('Competing' in note for note in pending))

    def test_fc_uses_unique_complementary_unambiguous_presets(self) -> None:
        def fc(name: str, role: str | None, alternate: str | None = None, reference: str = 'P01857') -> dict:
            ch2 = {'type': 'CH2', 'confidence': 'high'}
            eu = {'alternate_reference': alternate, 'pairing_role': role, 'reference': reference}
            ch3 = {'type': 'CH3', 'confidence': 'high', 'eu': eu}
            return {'name': name, 'domains': [ch2, ch3]}

        knob, hole = fc('a', 'KIH-knob'), fc('b', 'KIH-hole')
        self.assertEqual(infer_fc_pairs([knob, hole]), [
            {'knob': 'a', 'hole': 'b', 'confidence': 'tentative', 'evidence': 'complementary_kih_eu_signatures'},
        ])
        self.assertEqual(infer_fc_pairs([knob, hole, fc('c', 'KIH-hole')]), [])
        self.assertEqual(infer_fc_pairs([knob, fc('b', None, 'alternate')]), [])
        self.assertEqual(len(infer_fc_pairs([knob, fc('b', 'KIH-hole', 'alternate')])), 1)
        self.assertEqual(infer_fc_pairs([knob, fc('b', 'RF')]), [])
        pending = []
        self.assertEqual(infer_fc_pairs([knob, fc('b', None)], pending), [])
        self.assertEqual(pending, ['a: Fc pairing role KIH-knob requires a complementary Fc chain.'])
        left, right = fc('left', 'cFAE-F405L'), fc('right', 'cFAE-K409R')
        self.assertEqual(infer_fc_pairs([left, right]), [
            {'chains': ['left', 'right'], 'confidence': 'tentative', 'evidence': 'complementary_cfae_eu_signatures'},
        ])
        self.assertEqual(infer_fc_pairs([left, right, fc('extra', 'cFAE-K409R')]), [])
        combined = [knob, hole, left, right]
        expected = infer_fc_pairs([knob, hole]) + infer_fc_pairs([left, right])
        self.assertEqual(infer_fc_pairs(combined), expected)
        self.assertEqual(infer_fc_pairs(combined[::-1]), expected)
        pending = []
        self.assertEqual(infer_fc_pairs([*combined, fc('extra', 'KIH-hole')], pending), expected[1:])
        self.assertIn('Competing kih', pending[0])
        knob['domains'].insert(1, {'type': 'X', 'start': 101, 'end': 300})
        self.assertEqual(infer_fc_pairs(combined, pending), expected[1:])
        self.assertTrue(any('CH3 signature KIH-knob' in note for note in pending))
        legacy_left = fc('left', 'cFAE-F405L', reference='P01861')
        legacy_right = fc('right', 'cFAE-R409K', reference='P01861')
        self.assertEqual(infer_fc_pairs([legacy_left, legacy_right]), [])
        self.assertEqual(infer_fc_pairs([legacy_left, right]), [])
        self.assertEqual(infer_fc_pairs([fc('left', 'cFAE-F405L', reference=''), right]), [])
        self.assertEqual(infer_fc_pairs([left, fc('right', 'cFAE-K409R', reference='Y14737')]),
                         infer_fc_pairs([left, right]))

    def test_reference_supported_ch2_extension_resolves_engineered_hinge(self):
        seq = 'ACDEESKYGPPCPPCPPEFLFGHI'
        chains = read_chains(f'>heavy\n{seq}', 'fasta')
        ch1 = Hit('CH1', 0, 4, 100, 1e-20, 'P01861_CH1', 1)
        ch2 = Hit('CH2', 20, 24, 100, 1e-20, 'P01861_CH2', .95, model_span=(4, 8))
        alternate = Hit('CH2', 16, 24, 96, 1e-20, 'P01859_CH2', 1, model_span=(0, 8))
        references = {ch2.profile: 'PEFLFGHI'}
        for hits, expected in (([ch1, ch2, alternate], 'H'), ([ch1, ch2], 'X')):
            with self.subTest(expected=expected):
                result, = annotate(chains, [hits], references)
                regions = result['chains'][0]['domains']
                self.assertEqual([d['type'] for d in regions], ['CH1', expected, 'CH2'])
                self.assertEqual(regions[1]['end'], 16 if expected == 'H' else 20)
                if expected == 'H':
                    self.assertEqual(regions[1]['eu']['residues'][0], {'chain_position': 5, 'eu': 216, 'reference': 'E', 'observed': 'E'})
                    self.assertEqual(regions[1]['eu']['residues'][-1], {'chain_position': 16, 'eu': 230, 'reference': 'P', 'observed': 'P'})
                    self.assertEqual(regions[1]['eu']['presets'], ['S228P'])
                    self.assertEqual(regions[1]['eu']['substitutions'][0]['eu'], 228)
                eu = regions[2]['eu']
                self.assertEqual(eu['residues'][0]['chain_position'], 17 if expected == 'H' else 21)
                self.assertEqual(eu['unnumbered'], 0)

    def test_common_light_accepts_one_light_or_two_identical_physical_copies(self) -> None:
        chains = read_chains('>a\nACDEFGHI\n>b\nFGDEFGHI\n>c\nACDE', 'fasta')
        heavy = [Hit(kind, start, start + 2, 50, 1e-20, kind, 1)
                 for start, kind in zip(range(0, 8, 2), ('VH', 'CH1', 'CH2', 'CH3'))]
        light = [Hit('VL', 0, 2, 50, 1e-20, 'VL', 1), Hit('CL', 2, 4, 50, 1e-20, 'CL', 1)]
        predicted = annotate(chains, [heavy, heavy, light])
        self.assertEqual(predicted[0]['common_light_pair_candidates'], [
            {
                'heavy': ['a', 'b'],
                'light': 'c',
                'confidence': 'tentative',
                'evidence': 'two_distinct_igg_arms_single_conventional_light',
            },
        ])
        self.assertEqual(predicted[0]['abml'].splitlines()[0],
                         'VH.a(1:9)-CH1(2:10)-CH2(3)-CH3(4:8)|VH.b(5:9)-CH1(6:10)-CH2(7)-CH3(8:4)|VL(9:1,5)-CL(10:2,6)')
        labels = {chains[0].molecule: {'common_light_pairs': [['b', 'c'], ['a', 'c']]}}
        self.assertEqual(score_annotations(labels, chains, {}, predicted)['common_light_pairs']['matched'], 2)
        same_vh = read_chains('>a\nACDEFGHI\n>b\nACKLFGHI\n>c\nACDE', 'fasta')
        self.assertEqual(annotate(same_vh, [heavy, heavy, light])[0]['common_light_pair_candidates'], [])
        extra, = read_chains('>d\nFGHI', 'fasta')
        self.assertEqual(annotate([*chains, extra], [heavy, heavy, light, light])[0]['common_light_pair_candidates'], [])
        same_light, = read_chains('>d\nACDE', 'fasta')
        trace: dict = {}
        result, = annotate([*chains, same_light], [heavy, heavy, light, light], trace=trace)
        self.assertEqual([(pair['heavy'], pair['light']) for pair in result['common_light_pair_candidates']],
                         [(['a'], 'c'), (['b'], 'd')])
        self.assertEqual(trace[chains[0].molecule]['partners'], {1: [9], 9: [1], 2: [10], 10: [2], 4: [8], 8: [4],
                                                                5: [11], 11: [5], 6: [12], 12: [6]})

    def test_common_light_accepts_a_recognized_terminal_fusion(self) -> None:
        chains = read_chains('>a\nACDEFGHIGGGGSKLMN\n>b\nFGDEFGHI\n>c\nACDE', 'fasta')
        heavy = [Hit(kind, offset, offset + 2, 50, 1e-20, kind, 1)
                 for kind, offset in zip(('VH', 'CH1', 'CH2', 'CH3'), range(0, 8, 2))]
        vhh = Hit('VHH', 13, 17, 50, 1e-20, 'VHH', 1)
        light = [Hit('VL', 0, 2, 50, 1e-20, 'VL', 1), Hit('CL', 2, 4, 50, 1e-20, 'CL', 1)]
        result, = annotate(chains, [[*heavy, vhh], heavy, light])
        self.assertEqual([pair['heavy'] for pair in result['common_light_pair_candidates']], [['a', 'b']])

    def test_paired_ch3_bond_requires_complementary_numbered_sites(self) -> None:
        for roles, left, right, expected in (
            (('', ''), 'SC', 'CY', 'Paired CH3 domains with complementary cysteines'),
            (('KIH-hole', 'KIH-knob'), 'SC', 'CY', 'Complementary KiH CH3 roles'),
            (('KIH-hole', 'KIH-knob'), 'CC', 'CC', None),
            (('', ''), 'CC', 'CY', None),
            (('', ''), 'C', 'CY', None),
        ):
            with self.subTest(roles=roles, left=left, right=right):
                sequences = {'first': left, 'second': right}
                chains = {}
                final = {}
                for index, ((name, sequence), role) in enumerate(zip(sequences.items(), roles), start=1):
                    eu = {
                        'pairing_role': role,
                        'residues': [
                            {'eu': site, 'chain_position': position, 'observed': aa}
                            for position, (site, aa) in enumerate(
                                zip((349, 354)[-len(sequence) :], sequence), start=1
                            )
                        ],
                    }
                    chains[name] = {
                        'domains': [
                            {
                                'id': index,
                                'type': 'CH3',
                                'start': 1,
                                'end': len(sequence),
                                'confidence': 'high',
                                'eu': eu,
                            }
                        ]
                    }
                    final[index] = sequence
                pairs = [{'chains': ['first', 'second']}]
                pending = []
                bonds = resolve_disulfides(sequences, chains, final, {}, pairs, {}, {}, pending)
                if roles[0] and not expected:
                    self.assertIn('EU C354 and C349 not uniquely resolved', pending[0])
                if expected:
                    conflicts = []
                    self.assertEqual(resolve_disulfides(sequences, chains, final, {}, pairs * 2, {}, {}, conflicts), [])
                    self.assertEqual(conflicts, ['Disulfide endpoints require review: first C2 / second C1.'] * 2)
                    bond, = bonds
                    self.assertEqual(bond['evidence'], 'predicted')
                    self.assertEqual(bond['source'], f'{expected} · EU C354 / C349')
                    self.assertEqual((bond['left']['chainPosition'], bond['right']['chainPosition']), (2, 1))
                else:
                    self.assertEqual(bonds, [])
                self.assertEqual(resolve_disulfides(sequences, chains, final, {}, [], {}, {}, []), [])

    def test_compatible_fc_pair_keeps_hinge_bonds_and_predicts_unique_ch3_bond(self) -> None:
        chains, sequences, final, hinges = {}, {}, {}, {}
        for index, (name, tail) in enumerate((('first', 'SC'), ('second', 'CY'))):
            hinge, ch2, ch3 = range(index * 3 + 1, index * 3 + 4)
            sequences[name] = 'CCA' + tail
            final.update({hinge: 'CC', ch2: 'A', ch3: tail})
            hinges[hinge] = {
                'reference': 'P01857',
                'residues': [
                    {'eu': site, 'chain_position': position, 'observed': 'C'}
                    for position, site in enumerate((226, 229), start=1)
                ],
            }
            eu = {
                'reference': 'P01857',
                'residues': [
                    {'eu': site, 'chain_position': position, 'observed': aa}
                    for position, (site, aa) in enumerate(zip((349, 354), tail), start=4)
                ],
            }
            chains[name] = {
                'name': name,
                'domains': [
                    {'id': hinge, 'type': 'H', 'start': 1, 'end': 2, 'confidence': 'tentative'},
                    {
                        'id': ch2,
                        'type': 'CH2',
                        'start': 3,
                        'end': 3,
                        'confidence': 'high',
                        'profile': 'P01857_CH2',
                    },
                    {
                        'id': ch3,
                        'type': 'CH3',
                        'start': 4,
                        'end': 5,
                        'confidence': 'high',
                        'eu': eu,
                    },
                ],
            }

        pairs = infer_fc_pairs(list(chains.values()))
        self.assertEqual([pair['chains'] for pair in pairs], [['first', 'second']])
        bonds = resolve_disulfides(sequences, chains, final, {}, pairs, {}, hinges, [])
        self.assertEqual([bond['evidence'] for bond in bonds], ['canonical', 'canonical', 'predicted'])

        chains['first']['domains'][-1]['eu']['pairing_role'] = 'cFAE-F405L'
        chains['second']['domains'][-1]['eu']['pairing_role'] = 'cFAE-K409R'
        pairs = infer_fc_pairs(list(chains.values()))
        self.assertEqual([pair['evidence'] for pair in pairs], ['complementary_cfae_eu_signatures'])
        bonds = resolve_disulfides(sequences, chains, final, {}, pairs, {}, hinges, [])
        generic, = [bond for bond in bonds if bond['evidence'] == 'predicted']
        self.assertEqual(generic['source'], 'Paired CH3 domains with complementary cysteines · EU C354 / C349')

    def test_common_light_accepts_an_n_terminal_scfv_and_a_c_terminal_tag(self) -> None:
        linker = 'GGGGS' * 3
        extension = f'KLMN{linker}PQRS{linker}'
        offset = len(extension)
        chains = read_chains(f'>a\n{extension}ACDEFGHIHHHHHH\n>b\nFGDEFGHI\n>c\nACDE\n>d\nACDE', 'fasta')
        heavy = [Hit(kind, start, start + 2, 50, 1e-20, kind, 1)
                 for kind, start in zip(('VH', 'CH1', 'CH2', 'CH3'), range(0, 8, 2))]
        fused = [Hit('VH', 0, 4, 50, 1e-20, 'VH', 1),
                 Hit('VL', 4 + len(linker), 8 + len(linker), 50, 1e-20, 'VL', 1),
                 *(Hit(hit.kind, hit.start + offset, hit.end + offset, 50, 1e-20, hit.profile, 1) for hit in heavy)]
        light = [Hit('VL', 0, 2, 50, 1e-20, 'VL', 1), Hit('CL', 2, 4, 50, 1e-20, 'CL', 1)]
        scans = [fused, heavy, light, light]
        result, = annotate(chains, scans)
        self.assertEqual([(pair['heavy'], pair['light']) for pair in result['common_light_pair_candidates']],
                         [(['a'], 'c'), (['b'], 'd')])
        unknown_tag = read_chains(f'>a\n{extension}ACDEFGHIWWWWWW\n>b\nFGDEFGHI\n>c\nACDE\n>d\nACDE', 'fasta')
        result, = annotate(unknown_tag, scans)
        self.assertEqual(result['common_light_pair_candidates'], [])

    def test_numbered_engineered_fv_bonds_follow_the_resolved_topology(self) -> None:
        vh = Hit('VH', 0, 4, 50, 1e-20, 'VH', 1)
        vl = Hit('VL', 0, 4, 50, 1e-20, 'VL', 1)
        linker = 'GGGGS' * 3
        light_offset = 4 + len(linker)
        for name, fasta, scans, inserted, sources in (
            ('Fab', '>h\nACCDEFGH\n>l\nTCCTKLMN', [[vh, Hit('CH1', 4, 8, 50, 1e-20, 'CH1', 1)],
                                                    [vl, Hit('CL', 4, 8, 50, 1e-20, 'CL', 1)]], False, 2),
            ('Fv', '>h\nACCD\n>l\nTCCT', [[vh], [vl]], False, 2),
            ('scFv', f'>single\nACCD{linker}TCCT', [[vh, Hit('VL', light_offset, light_offset + 4,
                                                            50, 1e-20, 'VL', 1)]], True, 1),
            ('competing Fv', '>h\nACCD\n>l\nTCCT\n>other\nTCCT', [[vh], [vl], [vl]], False, 0),
        ):
            with self.subTest(name=name):
                def number(queries: list[tuple[str, str]], inserted: bool = inserted) -> list[dict]:
                    return [{
                        'variable_numbering': [
                            {
                                'scheme': 'Kabat',
                                'residues': [
                                    {
                                        'position': position,
                                        'domain_position': offset,
                                        'observed': sequence[offset - 1],
                                        'insertion': 'A' if inserted and position == 43 else '',
                                    }
                                    for offset, position in enumerate(
                                        (44, 105) if kind == 'VH' else (100, 43), start=2
                                    )
                                ],
                            }
                        ]
                    } for kind, sequence in queries]

                scanner = SimpleNamespace(scan=lambda _, scans=scans: scans, eu_references={})
                with patch(f'{__package__}.recognize.number_variable_domains', side_effect=number):
                    result, = annotate_chains(read_chains(fasta, 'fasta'), scanner)
                bonds = result.get('structure_annotations', {}).get('disulfides', [])
                self.assertEqual(len(bonds), sources)
                topology = 'intrachain' if name == 'scFv' else 'interchain'
                for bond, sites in zip(bonds, ('VH44C / VL100C', 'VH105C / VL43C')):
                    self.assertEqual(bond['evidence'], 'predicted')
                    self.assertEqual(bond['source'], f'Paired {topology} Fv · Kabat {sites}')
                    self.assertEqual(bond['left']['chain'] == bond['right']['chain'], name == 'scFv')
                if sources:
                    self.assertEqual(result['abml'].splitlines()[0].count(f'{{{sources}}}'), 2)

    def test_common_light_rejects_unresolved_internal_sequence(self) -> None:
        chains = read_chains('>a\nACDEESKYGPPCPPCPAFGHIKL\n>b\nFGDEWWWWWWWWWWWWWFGHIKL\n>c\nACDE', 'fasta')
        heavy = [Hit('VH', 0, 2, 50, 1e-20, 'VH', 1), Hit('CH1', 2, 4, 50, 1e-20, 'CH1', 1),
                 Hit('CH2', 17, 20, 50, 1e-20, 'CH2', 1), Hit('CH3', 20, 23, 50, 1e-20, 'CH3', 1)]
        light = [Hit('VL', 0, 2, 50, 1e-20, 'VL', 1), Hit('CL', 2, 4, 50, 1e-20, 'CL', 1)]
        result, = annotate(chains, [heavy, heavy, light])
        self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['VH', 'CH1', 'H', 'CH2', 'CH3'])
        self.assertEqual([d['type'] for d in result['chains'][1]['domains']], ['VH', 'CH1', 'X', 'CH2', 'CH3'])
        self.assertEqual(result['common_light_pair_candidates'], [])
        self.assertEqual(result['fab_pair_candidates'], [])
        self.assertTrue(any('competing VH–CH1 and VL–CL modules' in note for note in result['pending']))

    def test_scfv_linker_lengths_distinguish_tandem_and_diabody_topologies(self) -> None:
        variable = ('ACDE', 'FGHI', 'KLMN', 'PQRS')
        for linkers, expected in (
            (('GGGGS',), {}),
            (('GGGS' * 3, 'GGGGS', 'GGGGS' * 3), {1: [3], 3: [1], 5: [7], 7: [5]}),
            (('GGGGS' * 3,) * 3, {1: [3], 3: [1], 5: [7], 7: [5]}),
            (('EAAAK' * 3,), {1: [3], 3: [1]}),
            (('ASTKGPSVFPLAP',), {1: [3], 3: [1]}),
        ):
            with self.subTest(linkers=linkers):
                seq, hits = '', []
                for index, region in enumerate(variable[:len(linkers) + 1]):
                    kind = ('VH', 'VL')[index % 2]
                    hits.append(Hit(kind, len(seq), len(seq) + len(region), 50, 1e-20, kind, 1))
                    seq += region + (linkers[index] if index < len(linkers) else '')
                trace = {}
                chains = read_chains(f'>tandem\n{seq}', 'fasta')
                result, = annotate(chains, [hits], trace=trace)
                self.assertEqual(trace[chains[0].molecule]['partners'], expected)
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']][1::2], ['L'] * len(linkers))

    def test_split_parts_share_id_and_preserve_intervening_sequence(self):
        left, middle, right = 'ACDE' * 10, 'FGLM' * 15, 'TVWY' * 15
        chains = read_chains(f'>a\n{left}{middle}{right}', 'fasta')
        first = Hit('VL', 0, 40, 55, 1e-12, 'variable', 0.4, model_span=(0, 40))
        insertion = Hit('VH', 40, 100, 90, 1e-20, 'insertion', 1)
        last = Hit('VL', 100, 160, 80, 1e-15, 'variable', 0.6, model_span=(40, 100))
        predicted = annotate(chains, [[last, insertion, first]])
        molecule = predicted[0]
        self.assertEqual(molecule['abml'], "VL'1.a(1)[LENGTH:40]-VH.b(2)-VL'2.a(1)[LENGTH:60]")
        self.assertEqual(molecule['domain_sequences'], {'1': f'{left}{right}', '2': middle})
        labels = {chains[0].molecule: {'split_groups': {'a': [[[1, 40], [101, 160]]]}}}
        self.assertEqual(score_annotations(labels, chains, {}, predicted)['split_groups']['matched'], 1)
        for invalid_last in (Hit('VL', 100, 160, 80, 1e-4, 'variable', 0.6, model_span=(40, 100)),
                             Hit('VL', 100, 160, 80, 1e-15, 'variable', 1, model_span=(0, 100)),
                             Hit('VL', 100, 160, 80, 1e-15, 'variable', 0.6, model_span=(30, 90))):
            invalid, = annotate(chains, [[first, insertion, invalid_last]])
            self.assertNotIn("'1", invalid['abml'])

    def test_boundary_and_pair_metrics_use_only_explicit_truth(self):
        chains = read_chains('>heavy\nACDEFGHI\n>light\nACDEFGHI', 'fasta', 'm1')
        scans = [[Hit(variable, 0, 4, 50, 1e-20, 'variable', 0.95),
                  Hit(constant, 4, 8, 50, 1e-20, 'constant', 0.95)]
                 for variable, constant in (('VH', 'CH1'), ('VL', 'CL'))]
        predicted = annotate(chains, scans)
        expected = {('m1', 'heavy'): 'VH CH1', ('m1', 'light'): 'VL X CL'}
        labels = {'m1': {'boundaries': {'heavy': [[1, 3], None], 'light': [[1, 3], None, [5, 8]]},
                         'fab_pairs': [['heavy', 'light']]}}
        result = score_annotations(labels, chains, expected, predicted)
        self.assertEqual(result['boundaries'], {
            'scored': 1,
            'skipped_domain_order': 2,
            'exact': 0,
            'mean_absolute_start_error': 0,
            'mean_absolute_end_error': 1,
        })
        self.assertEqual(result['fab_pairs'], {'molecules': 1, 'expected': 1, 'candidates': 1, 'matched': 1})
        labels['m1']['boundaries']['heavy'][0] = [0, 4]
        with self.assertRaisesRegex(ValueError, 'invalid boundary'):
            score_annotations(labels, chains, expected, predicted)

    def test_igg_hinge_requires_a_reference_like_gap_before_ch2(self):
        igg1 = 'EPKSCDKTHTCPPCPA'
        igg4 = 'ESKYGPPCPSCPA'
        for gap, left, right, expected in (
            (igg1, 'CH1', 'CH2', 'H'),
            (igg4, 'CH1', 'CH2', 'H'),
            ('ESKYGPPCPPCPA', 'CH1', 'CH2', 'H'),
            ('AAAAAAA' + igg4[7:], 'CH1', 'CH2', 'X'),
            (igg4.replace('CP', 'VP'), 'CH1', 'CH2', 'X'),
            ('EPKSCDKTHTSPPSPA', 'CH1', 'CH2', 'H'),
            ('EPKSCDKTHTSPPCPA', 'CH1', 'CH2', 'H'),
            ('EPKSCDKTHTCPPSPA', 'CH1', 'CH2', 'H'),
            ('EPKSCDKTHTAPPAPA', 'CH1', 'CH2', 'H'),
            ('DKTHTSPPSPA', 'CH1', 'CH2', 'H'),
            ('EPKSSDKTHTSPPSPA', 'CH1', 'CH2', 'H'),
            (igg4, 'VH', 'CH2', 'H'),
            (igg1, 'VL', 'CH2', 'H'),
            ('PPCPSCPA', 'CL', 'CH2', 'H'),
            ('PPCPPCPA', 'CL', 'CH2', 'H'),
            (igg1[5:], 'CL', 'CH2', 'H'),
            ('AAAAAA' + igg1[-5:], 'CL', 'CH2', 'X'),
            (igg1[-6:], 'CL', 'CH2', 'X'),
            (igg4, 'CH1', 'CH3', 'X'),
            ('A' + igg4, 'CH1', 'CH2', 'X'),
            ('GGGS', 'CH1', 'CH2', 'L'),
        ):
            with self.subTest(gap=gap, left=left, right=right):
                chain = read_chains(f'>heavy\nACDE{gap}HIKLY', 'fasta')
                end = 4 + len(gap)
                hits = [Hit(left, 0, 4, 36, 1e-12, 'left', 1),
                        Hit(right, end, end + 4, 36, 1e-12, 'right', 1)]
                molecule, = annotate(chain, [hits])
                domains = molecule['chains'][0]['domains']
                self.assertEqual([domain['type'] for domain in domains], [left, expected, right, 'X'])
                self.assertEqual((domains[1]['start'], domains[1]['end']), (5, end))
                self.assertIn(f'{expected}(2)[LENGTH:{len(gap)}]', molecule['abml'])
                self.assertEqual(molecule['domain_sequences']['2'], gap)
                self.assertIn(f'heavy: unassigned residues {end + 5}–{end + 5}.', molecule['pending'])
                if expected == 'H':
                    self.assertEqual(domains[1]['confidence'], 'tentative')
                    self.assertFalse(any('tentative IgG hinge' in note for note in molecule['pending']))

    def test_fd_terminal_hinge_fragment_requires_a_reference_prefix(self):
        for tail, expected in (('EPKSCDKTH', 'H'), ('EPKSCDKTHTCAA', 'H'), ('EPKSCDK', 'H'), ('EPKSC', 'H'), ('EPKSCD', 'H'), ('EPKSS', 'X'),
                               ('EPKSCDKTHTCAAAAA', 'X'), ('AAAAAAAAA', 'X'),
                               ('EPKSCDKTHTCPPCPA', 'H'), ('EPKSCDKTHTCPPCPAP', 'H'),
                               ('EPKSCDKTHTCPPCPAPELLGGPS', 'H'), ('EPKSCDKTHTCPPCPAPELLGGPSV', 'X')):
            with self.subTest(tail=tail):
                chain = read_chains(f'>fd\nACDEFGHI{tail}', 'fasta')
                hits = [Hit('VH', 0, 4, 50, 1e-20, 'variable', 0.95), Hit('CH1', 4, 8, 50, 1e-20, 'constant', 0.95)]
                result, = annotate(chain, [hits])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['VH', 'CH1', expected])
                if expected == 'H':
                    light = read_chains('>light\nACDEFGHI', 'fasta')[0]
                    both, = annotate([*chain, light], [hits, [Hit('VL', 0, 4, 50, 1e-20, 'v', 0.95), Hit('CL', 4, 8, 50, 1e-20, 'c', 0.95)]])
                    self.assertEqual(len(both['fab_pair_candidates']), 1)

    def test_hinge_boundaries_for_vhh_extra_residue_and_linker_prefix(self):
        igg1 = 'EPKSCDKTHTCPPCPA'
        for left, gap, expected in (
            ('VHH', igg1, ['VHH', 'H', 'CH2']),
            ('CH1', 'A' + igg1, ['CH1', 'H', 'CH2']),
            ('CH1', 'AA' + igg1, ['CH1', 'X', 'CH2']),
            ('VL', 'GGGG' + igg1[5:], ['VL', 'L', 'H', 'CH2']),
            ('CH3', 'GGGS' * 6 + igg1[5:], ['CH3', 'L', 'H', 'CH2']),
            ('CH3', 'GGGS' * 6 + 'AAAACPPCPA', ['CH3', 'L', 'CH2']),
            ('VL', 'AAAA' + igg1[5:], ['VL', 'X', 'CH2']),
        ):
            with self.subTest(left=left, gap=gap):
                chain = read_chains(f'>heavy\nACDE{gap}HIKL', 'fasta')
                end = 4 + len(gap)
                hits = [Hit(left, 0, 4, 36, 1e-12, 'left', 1), Hit('CH2', end, end + 4, 36, 1e-12, 'right', 1)]
                result, = annotate(chain, [hits])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], expected)
                self.assertNotIn('ASEQ(', result['abml'])
                self.assertEqual(len(result['domain_sequences']), len(expected))

    def test_short_serine_linker_requires_a_tethered_fab_and_complete_ch1_start(self):
        upstream = [Hit('VH', 0, 4, 50, 1e-20, 'vh', 0.95), Hit('CH1', 4, 8, 50, 1e-20, 'P01857_CH1', 0.95)]
        for clipped in (0, 1):
            prefix = 'A' * clipped
            chains = read_chains(f'>tandem\nACDEFGHIEPKSCDGGGS{prefix}VWKLSSNPQR', 'fasta')
            light = Hit('VL', 18 + clipped, 22 + clipped, 50, 1e-20, 'vl', 0.95, (18, 23 + clipped), (clipped, 100))
            for model_start, expected, start in ((0, 'L', 23), (1, 'X', 24)):
                with self.subTest(model_start=model_start, clipped=clipped):
                    seam = 24 + clipped
                    constant = Hit('CH1', seam, seam + 4, 50, 1e-20, 'P01857_CH1', 0.95,
                                   (seam, seam + 4), (model_start, 10))
                    result, = annotate(chains, [[*upstream, light, constant]])
                    domains = result['chains'][0]['domains']
                    self.assertEqual([d['type'] for d in domains], ['VH', 'CH1', 'H', 'L', 'VL', expected, 'CH1'])
                    self.assertEqual(domains[-3]['start'], 19)
                    self.assertEqual((domains[-2]['start'], domains[-2]['end']), (start + clipped, seam))

    def test_tandem_vhh_requires_matching_boundaries_and_supported_linkers(self):
        first = Hit('VHH', 0, 4, 50, 1e-20, 'vhh', 0.95)
        second = Hit('VH', 8, 12, 50, 1e-20, 'vh', 0.95)
        for linker, alternative_start, alternative_score, expected in (
            ('GGGS', 8, 48, ['VHH', 'L', 'VHH']),
            ('GGGS', 9, 48, ['VHH', 'L', 'VH']),
            ('GGGS', 8, 42, ['VHH', 'L', 'VH']),
            ('DDDD', 8, 48, ['VHH', 'X', 'VH']),
        ):
            with self.subTest(linker=linker, alternative_start=alternative_start, alternative_score=alternative_score):
                chains = read_chains(f'>tandem\nACDE{linker}HIKL', 'fasta')
                alternative = Hit('VHH', alternative_start, 12, alternative_score, 1e-20, 'vhh', 0.95)
                result, = annotate(chains, [[first, second, alternative]])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], expected)

    def test_mutated_igg2_hinge_requires_matching_constant_profiles(self):
        for gap, profile, expected in (
            ('ERKCAAECPPCA', 'P01859_CH2', 'H'),
            ('ERKCAAECPPCA', 'P01857_CH2', 'X'),
            ('ERKCAAEAPPCA', 'P01859_CH2', 'X'),
        ):
            with self.subTest(gap=gap, profile=profile):
                end = 4 + len(gap)
                chains = read_chains(f'>heavy\nACDE{gap}HIKL', 'fasta')
                hits = [Hit('CH1', 0, 4, 50, 1e-20, 'P01859_CH1', 0.95),
                        Hit('CH2', end, end + 4, 50, 1e-20, profile, 0.95)]
                result, = annotate(chains, [hits])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['CH1', expected, 'CH2'])

    # Boundary rules and fixture expectations: docs/antibody-engineering-qa.md, 可变域 N 端与接头边界.
    def test_envelope_supported_n_terminal_residue_joins_the_first_variable_domain(self) -> None:
        for start, envelope, model_span, evalue, coverage, joins in (
            (1, (0, 5), (1, 127), 1e-20, 0.95, True),
            (2, (0, 6), (2, 127), 1e-20, 0.95, True),
            (3, (0, 7), (3, 127), 1e-20, 0.95, True),
            (4, (0, 8), (4, 127), 1e-20, 0.95, False),
            (1, (1, 5), (1, 127), 1e-20, 0.95, False),
            (1, None, (1, 127), 1e-20, 0.95, False),
            (1, (0, 5), None, 1e-20, 0.95, False),
            (2, (0, 6), (1, 127), 1e-20, 0.95, False),
            (1, (0, 5), (1, 127), 1e-7, 0.95, False),
            (1, (0, 5), (1, 127), 1e-20, 0.79, False),
        ):
            with self.subTest(start=start, envelope=envelope, model_span=model_span, evalue=evalue, coverage=coverage):
                chain = read_chains('>light\nAACDEFGHI', 'fasta')
                hit = Hit('VL', start, start + 4, 50, evalue, 'variable', coverage, envelope, model_span)
                result, = annotate(chain, [[hit]])
                first = result['chains'][0]['domains'][0]
                self.assertEqual((first['type'], first['start']) == ('VL', 1), joins)
                if not joins:
                    self.assertEqual(first['type'], 'X')

    def test_variable_nterm_restores_linkers_or_respects_a_preceding_gap(self) -> None:
        g4s = 'GGGGS'
        for left, profile, spacer, variable, kind, clipped, lookback, expected_spacer in (
            ('VH', 'human_H', g4s * 3, 'AIQLTQ', 'VL', 1, 1, ('L',)),
            ('VH', 'human_H', 'GSTSGSGKPGSGEGSTKG', 'AIQLTQ', 'VL', 1, 1, ('L',)),
            ('VH', 'human_H', g4s * 3, 'LPVLTQ', 'VL', 2, 2, ('L',)),
            ('VH', 'human_H', 'EAAAK' * 3, 'AYDMTQ', 'VL', 3, 3, ('L',)),
            ('VH', 'human_H', 'GSSGSSGSGSGGQ', 'SYELTQ', 'VL', 2, 2, ('L',)),
            ('VH', 'human_H', 'GSSGSSGSGSGGQ', 'AIQLTQ', 'VL', 1, 1, ('L',)),
            ('VH', 'human_H', g4s, 'DIKLQQ', 'VH', 1, 1, ('L',)),
            ('VL', 'human_K', g4s * 2, 'QSVEESGGG', 'VH', 3, 3, ('L',)),
            ('VH', 'human_H', 'GGGPGSSG', 'QVQLVES', 'VHH', 1, 1, ('L',)),
            ('CH1', 'P01857_CH1', 'EPKSCD' + g4s * 2, 'AIQLTQ', 'VL', 1, 1, ('H', 'L')),
            (None, '', 'METDTLLLWVLLLWVPGSTG', 'AIQLTQ', 'VL', 1, 1, ('X',)),
            ('VH', 'human_H', '', 'DIKLQQ', 'VH', 1, 2, ()),
        ):
            with self.subTest(spacer=spacer, variable=variable, left=left):
                prefix = 'ACDE' if left else ''
                start = len(prefix + spacer) + clipped
                sequence = prefix + spacer + variable
                hit = Hit(kind, start, len(sequence), 100, 1e-30, 'variable', 1,
                          (start - lookback, len(sequence)), (clipped, 128))
                hits = [Hit(left, 0, len(prefix), 100, 1e-30, profile, 1), hit] if left else [hit]
                molecule, = annotate([Chain('m', 'A', sequence)], [hits])
                domains = molecule['chains'][0]['domains']
                self.assertEqual([d['type'] for d in domains], [*([left] if left else []), *expected_spacer, kind])
                self.assertEqual(domains[-1]['start'], len(prefix + spacer) + 1)
                self.assertEqual(domains[-1]['junction_adjustment']['alignment_start'], start + 1)
                self.assertEqual(molecule['domain_sequences'][str(domains[-1]['id'])], variable)
                self.assertNotIn('junction boundary', ' '.join(molecule['pending']))
                self.assertTrue(all(warning['code'] == 'signal_peptide' for warning in molecule['warnings']))

    def test_variable_nterm_preserves_the_longest_exact_linker_in_the_envelope(self) -> None:
        for spacer in ('GGGGS', 'GGGGS' * 3, 'GSTSGSGKPGSGEGSTKG', 'ASTKGP', 'EAAAK' * 3, 'EPKSCD' + 'GGGGS' * 2):
            for variable, clipped in (('IQLTQ', 0), ('QVLTQ', 1)):
                with self.subTest(spacer=spacer, variable=variable):
                    sequence = 'ACDE' + spacer + variable
                    cut = 4 + len(spacer)
                    left, profile = ('CH1', 'P01857_CH1') if spacer.startswith('EPKSCD') else ('VH', 'human_H')
                    anchor = Hit(left, 0, 4, 100, 1e-30, profile, 1)
                    hit = Hit('VL', cut + clipped, len(sequence), 100, 1e-30, 'human_K', 1,
                              (cut - 1, len(sequence)), (clipped + 1, 127))
                    molecule, = annotate([Chain('m', 'A', sequence)], [[anchor, hit]])
                    *_, linker, light = molecule['chains'][0]['domains']
                    self.assertEqual((linker['type'], linker['end'], light['start']), ('L', cut, cut + 1))
                    self.assertEqual('junction_adjustment' in light, bool(clipped))

    def test_variable_nterm_protects_the_reference_supported_ch3_tail(self) -> None:
        profile = 'P01857_CH3'
        ch3 = ('QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
               'GNVFSCSVMHEALHNHYTQKSLSLSP')
        anchor = Hit('CH3', 0, len(ch3), 100, 1e-30, profile, 1, model_span=(0, len(ch3)))
        for tail, spacer, variable, clipped, lookback in (
            ('GK', '', 'IQLTQ', 0, 2),
            ('GK', 'ASTKGP', 'AIQLTQ', 1, 1),
            ('', 'GGGGS' * 3, 'AIQLTQ', 1, 1),
        ):
            with self.subTest(tail=tail, spacer=spacer):
                tail_end = len(ch3 + tail)
                cut = tail_end + len(spacer)
                sequence = ch3 + tail + spacer + variable
                start = cut + clipped
                light = Hit('VL', start, len(sequence), 100, 1e-30, 'human_K', 1,
                            (start - lookback, len(sequence)), (lookback, 127))
                molecule, = annotate([Chain('m', 'A', sequence)], [[anchor, light]], {profile: ch3})
                domains = molecule['chains'][0]['domains']
                expected = [('CH3', 1, tail_end)]
                if spacer:
                    expected.append(('L', tail_end + 1, cut))
                expected.append(('VL', cut + 1, len(sequence)))
                self.assertEqual([(d['type'], d['start'], d['end']) for d in domains], expected)
                self.assertEqual(molecule['warnings'], [])
                self.assertEqual(molecule['pending'], [])
                eu = next(r['eu'] for r in molecule['domain_annotations'] if r['domain_id'] == domains[0]['id'])
                self.assertEqual([d['name'] for d in eu['deletions']], [] if tail else ['G446del', 'K447del'])

    def test_variable_nterm_and_observed_fab_seam_retain_evidence_without_warning(self) -> None:
        prefix = 'ACDEGGGGS'
        variable = 'DIKLQQWGQGTLVTVSS'
        cut = len(prefix + variable)
        sequence = prefix + variable + 'SASTKGPSVFPLA'
        hits = [
            Hit('VL', 0, 4, 50, 1e-20, 'human_K', 1),
            Hit('VH', len(prefix) + 1, cut + 1, 50, 1e-20, 'human_H', 1, (len(prefix), cut + 1), (1, 128)),
            Hit('CH1', cut + 1, len(sequence), 50, 1e-20, 'P01857_CH1', 1, model_span=(0, 98)),
        ]
        molecule, = annotate([Chain('m', 'A', sequence)], [hits])
        _, linker, vh, ch1 = molecule['chains'][0]['domains']
        self.assertEqual((linker['end'], vh['start'], vh['end'], ch1['start']), (len(prefix), len(prefix) + 1, cut, cut + 1))
        self.assertEqual(ch1['junction_observation']['operation'], 'insert')
        self.assertEqual(vh['junction_adjustment']['alignment_start'], len(prefix) + 2)
        self.assertEqual(molecule['pending'], [])
        self.assertEqual(molecule['warnings'], [])

    def test_select_hits_ignores_cross_subclass_seam_overlap_but_keeps_real_overlap(self) -> None:
        ch2 = Hit('CH2', 0, 110, 180, 1e-40, 'P01857_CH2', 1.0)
        igg1_ch3 = Hit('CH3', 110, 214, 178, 1e-40, 'P01857_CH3', 1.0)
        igg4_ch3 = Hit('CH3', 109, 214, 176, 1e-40, 'P01861_CH3', 1.0)
        for hits in ([ch2, igg1_ch3, igg4_ch3], [ch2, replace(igg4_ch3, score=179), igg1_ch3]):
            review: list[str] = []
            selected, uncertain = select_hits(hits, 214, review=review)
            self.assertEqual([(h.kind, h.start, h.end) for h in selected], [('CH2', 0, 110), ('CH3', 110, 214)])
            self.assertEqual(uncertain, [])
            self.assertEqual(review, [])
        # A genuine competing domain assignment at the same locus still warns.
        review = []
        competing_cl = Hit('CL', 110, 214, 175, 1e-35, 'P01834_CL', 1.0)
        selected, uncertain = select_hits([ch2, igg1_ch3, competing_cl], 214, review=review)
        self.assertEqual([h.kind for h in selected], ['CH2', 'CH3'])
        self.assertEqual(len(uncertain), 1)
        self.assertEqual(len(review), 1)

    def test_variable_nterm_with_default_hmmer_and_anarci(self) -> None:
        models = Path(os.environ.get('MULTIAB_NUMBERING_TEST_MODELS') or Path(__file__).resolve().parents[2] / 'reference/default')
        scanner = ProfileScanner(models / 'reference.hmm', json.loads((models / 'profiles.json').read_text()),
                                 eu_reference_path=models / 'eu-references.json')
        acceptance = Path(__file__).parent / 'acceptance'
        public = {}
        for dataset in ('patent-truth', 'patent-holdout-truth', 'independent-full-chain-v2', 'independent-full-chain-v3'):
            with (acceptance / f'{dataset}.csv').open(encoding='utf-8-sig', newline='') as source:
                public.update({(row['ID'], row['Chain']): row['Sequence'] for row in csv.DictReader(source)})
        light = public['amivantamab', 'EGFR-LC'][:107]
        eptinezumab = public['eptinezumab', 'LC'][:112]
        heavy = public['trastuzumab', 'HC'][:120]
        ch1 = scanner.eu_references['P01857_CH1']
        ch3 = scanner.eu_references['P01857_CH3']
        g4s = 'GGGGS'
        examples = (
            ('g4s', heavy, g4s * 3, light, ('VH', 'L', 'VL')),
            ('whitlow', heavy, 'GSTSGSGKPGSGEGSTKG', light, ('VH', 'L', 'VL')),
            ('eaaak', heavy, 'EAAAK' * 3, light, ('VH', 'L', 'VL')),
            ('clipped-ch3', ch3, g4s * 3, light, ('CH3', 'L', 'VL')),
            ('ch1-hinge', ch1, 'EPKSCD' + g4s * 2, light, ('CH1', 'H', 'L', 'VL')),
            ('leader', '', 'METDTLLLWVLLLWVPGSTG', light, ('X', 'VL')),
            ('custom-ai', heavy, 'GSSGSSGSGSGGQ', light, ('VH', 'L', 'VL')),
            ('custom-sy', heavy, 'GSSGSSGSGSGGQ', 'SYE' + light[3:], ('VH', 'L', 'VL')),
            ('imgt-1-iqltq', heavy, g4s * 3, light[1:], ('VH', 'L', 'VL')),
            ('imgt-1-qvltq', heavy, g4s * 3, eptinezumab, ('VH', 'L', 'VL')),
            ('blinatumomab', public['blinatumomab', 'tandem-scFv'][:250], g4s,
             public['blinatumomab', 'tandem-scFv'][255:374], ('VL', 'L', 'VH', 'L', 'VH')),
            ('nebratamig', public['nebratamig', 'fusion-HC'][:246], g4s * 2,
             public['nebratamig', 'fusion-HC'][256:371], ('VL', 'L', 'VH', 'L', 'VH')),
        )
        queries = [Chain(name, 'A', left + spacer + right) for name, left, spacer, right, _ in examples]
        molecules = annotate_chains(queries, scanner)
        for (name, left, spacer, right, order), query, molecule in zip(examples, queries, molecules, strict=True):
            with self.subTest(name=name):
                domains = molecule['chains'][0]['domains']
                self.assertEqual([d['type'] for d in domains], list(order))
                self.assertEqual(domains[-1]['start'], len(left + spacer) + 1)
                if name == 'clipped-ch3':
                    self.assertEqual(domains[0]['end'], len(ch3))
                    ch3_eu = next(r['eu'] for r in molecule['domain_annotations'] if r['domain_id'] == domains[0]['id'])
                    self.assertEqual([d['name'] for d in ch3_eu['deletions']], ['G446del', 'K447del'])
                records = molecule['domain_sequences']
                self.assertEqual(''.join(records[str(d['id'])] for d in domains), query.sequence)
                self.assertEqual(records[str(domains[-1]['id'])], right)
                evidence = next(r for r in molecule['domain_annotations'] if r['domain_id'] == domains[-1]['id'])
                self.assertEqual([m['scheme'] for m in evidence['variable_numbering']], ['Kabat', 'IMGT'])
                for mapping in evidence['variable_numbering']:
                    self.assertEqual(mapping['aseq_sha256'], aseq_sha256(right))
                    for residue in mapping['residues']:
                        self.assertEqual(residue['observed'], right[residue['domain_position'] - 1])

    def test_ch3_terminal_extension_requires_a_supported_anchored_tail(self):
        for aligned, tail, kind, evalue, expected in (
            ('ACDESLSLSP', 'GK', 'CH3', 1e-30, True),
            ('ACDESLSLSL', 'G', 'CH3', 1e-30, True),
            ('ACDESLSLS', 'P', 'CH3', 1e-30, True),
            ('ACDESLSLS', 'LGK', 'CH3', 1e-30, True),
            ('ACDESLSLSP', '', 'CH3', 1e-30, False),
            ('ACDESLSLSP', 'K', 'CH3', 1e-30, False),
            ('ACDESLSLSP', 'GKHHHHHH', 'CH3', 1e-30, False),
            ('ACDESLSLSP', 'GP', 'CH3', 1e-30, False),
            ('ACDESLSL', 'SP', 'CH3', 1e-30, False),
            ('ACDEAAAAAP', 'GK', 'CH3', 1e-30, False),
            ('ACDESLSLSP', 'GK', 'CH2', 1e-30, False),
            ('ACDESLSLSP', 'GK', 'CH3', 1e-5, False),
        ):
            with self.subTest(aligned=aligned, tail=tail, kind=kind, evalue=evalue):
                sequence = aligned + tail
                chain = read_chains(f'>heavy\n{sequence}', 'fasta')
                hit = Hit(kind, 0, len(aligned), 50, evalue, 'test-profile', 0.95)
                molecule, = annotate(chain, [[hit]])
                domains = molecule['chains'][0]['domains']
                self.assertEqual([d['type'] for d in domains], [kind, 'X'] if tail and not expected else [kind])
                self.assertEqual(domains[0]['end'], len(sequence) if expected else len(aligned))
                self.assertEqual(domains[0]['coverage'], hit.coverage)
                if expected:
                    extension = {'start': len(aligned) + 1, 'end': len(sequence), 'confidence': 'tentative'}
                    self.assertEqual(domains[0]['terminal_extension'], extension)
                    self.assertEqual(molecule['domain_sequences']['1'], sequence)
                    self.assertEqual(molecule['pending'], [])
                else:
                    self.assertNotIn('terminal_extension', domains[0])
                    self.assertEqual(molecule['domain_sequences']['1'], aligned)

    def test_ch3_eu_tail_uses_verified_anchor_for_terminal_and_fused_domains(self) -> None:
        profile = 'P01857_CH3'
        reference = ('QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
                     'GNVFSCSVMHEALHNHYTQKSLSLSP')
        hit = Hit('CH3', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
        payload = 'ACDEFGHIKLMNPQRSTVWY' * 5
        for suffix, fused, expected, changes in (
            ('GK', False, [445, 446, 447], []),
            ('CK', False, [445, 446, 447], ['G446C']),
            ('K', False, [444, 445, 447], []),
            ('CK', True, [445, 446, 447], ['G446C']),
            ('G', False, [443, 444, 445, 446], ['K447del']),
            ('GR', False, [445, 446, 447], ['K447R']),
            ('', True, [443, 444, 445], ['G446del', 'K447del']),
            ('GK', True, [445, 446, 447], []),
            ('G', True, [443, 444, 445, 446], ['K447del']),
            ('GGGGS', True, [443, 444, 445], ['G446del', 'K447del']),
            ('GGGGS' * 3, True, [443, 444, 445], ['G446del', 'K447del']),
            ('G' + 'GGGGS' * 3, True, [443, 444, 445, 446], ['K447del']),
            ('G' + 'GGGGSGGGGSG', True, [443, 444, 445, 446], ['K447del']),
            ('GK' + 'GGGGSGGGGSG', True, [445, 446, 447], []),
            ('GKHHHH', False, [443, 444, 445], []),
        ):
            with self.subTest(suffix=suffix, fused=fused):
                sequence = reference + suffix
                hits = [hit]
                if fused:
                    hits.append(Hit('VH', len(sequence), len(sequence) + len(payload), 100, 1e-30, 'human_H', 1))
                    sequence += payload
                result, = annotate(read_chains(f'>heavy\n{sequence}', 'fasta'), [hits], {profile: reference})
                region = result['chains'][0]['domains'][0]
                eu = result['domain_annotations'][0]['eu']
                self.assertEqual(any(w['code'] == 'ch3_ambiguous' for w in result['warnings']), suffix == 'K')
                end_sites = eu['residues'][-len(expected):]
                self.assertEqual([site['eu'] for site in end_sites], expected)
                self.assertEqual(end_sites[-1]['domain_position'], region['end'])
                self.assertEqual(eu['unnumbered'], 0)
                if 'GGGGS' in suffix:
                    linker = result['chains'][0]['domains'][1]
                    self.assertEqual(linker['type'], 'L')
                    expected_linker = suffix if 'G446del' in changes else suffix.removeprefix('G').removeprefix('K')
                    self.assertEqual(sequence[linker['start'] - 1:linker['end']], expected_linker)
                if 'G446del' in changes:
                    successor = result['chains'][0]['domains'][1]
                    self.assertEqual([dep['domain_id'] for dep in eu['dependencies']], [successor['id']])
                self.assertEqual([change['name'] for change in eu['deletions'] + eu['substitutions']], changes)
                deleted = changes == ['K447del']
                self.assertEqual('K447del' in eu['presets'], deleted)
                self.assertEqual('CH3*(1)[MOD:OTHER,NOTE:K447del]' in result['abml'], deleted)

    def test_ch3_tail_does_not_take_a_g_from_a_linker_before_an_unprofiled_payload(self) -> None:
        profile = 'P01857_CH3'
        reference = ('QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
                     'GNVFSCSVMHEALHNHYTQKSLSLSP')
        hit = Hit('CH3', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
        linker = 'GGGGS' * 3
        payload = 'ACDEFGHIKLMNPQRSTVWY' * 5
        for tail, deletions in (('', ['G446del', 'K447del']), ('G', ['K447del']), ('GK', [])):
            with self.subTest(tail=tail):
                sequence = reference + tail + linker + payload
                result, = annotate(read_chains(f'>Fc-fusion\n{sequence}', 'fasta'), [[hit]], {profile: reference})
                self.assertEqual([(d['type'], d['end']) for d in result['chains'][0]['domains']],
                                 [('CH3', len(reference + tail)), ('L', len(reference + tail + linker)), ('X', len(sequence))])
                self.assertNotIn('ASEQ(', result['abml'])
                self.assertEqual(result['domain_sequences']['2'], linker)
                eu = result['domain_annotations'][0]['eu']
                self.assertEqual([change['name'] for change in eu['deletions']], deletions)

    def test_igg2_and_igg3_ch3_terminal_review_requires_unnumbered_residues(self) -> None:
        reference = ('QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
                     'GNVFSCSVMHEALHNHYTQKSLSLSP')
        for accession, subclass in (('P01859', 'IgG2'), ('P01860', 'IgG3')):
            profile = f'{accession}_CH3'
            hit = Hit('CH3', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
            for suffix, kinds, deletions in (('', ['CH3'], ['G446del', 'K447del']), ('GK', ['CH3'], []), ('HHHH', ['CH3', 'X'], [])):
                with self.subTest(subclass=subclass, suffix=suffix):
                    result, = annotate(read_chains(f'>heavy\n{reference + suffix}', 'fasta'), [[hit]], {profile: reference})
                    self.assertEqual([domain['type'] for domain in result['chains'][0]['domains']], kinds)
                    eu = result['domain_annotations'][0]['eu']
                    self.assertEqual(eu['unnumbered'], 0)
                    self.assertEqual([site['name'] for site in eu['deletions']], deletions)
                    message = f'{subclass} CH3 C-terminal tail has unnumbered residues'
                    self.assertEqual(any(message in note for note in result['pending']), suffix == 'HHHH')

    def test_ch3_tail_recovers_eu_445_and_446_after_verified_444_anchor(self) -> None:
        profile = 'P01857_CH3'
        reference = ('QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
                     'GNVFSCSVMHEALHNHYTQKSLSLSP')
        aligned = len(reference) - 1
        hit = Hit('CH3', 0, aligned, 100, 1e-30, profile, 1, model_span=(0, aligned))
        result, = annotate(read_chains(f'>heavy\n{reference}G', 'fasta'), [[hit]], {profile: reference})
        eu = result['domain_annotations'][0]['eu']
        self.assertEqual([site['eu'] for site in eu['residues'][-3:]], [444, 445, 446])
        self.assertEqual(eu['unnumbered'], 0)
        self.assertEqual([site['name'] for site in eu['deletions']], ['K447del'])
        self.assertIn('K447del', result['abml'])

    def test_standalone_fv_ignores_only_a_signal_like_leader(self) -> None:
        vh = Hit('VH', 0, 20, 100, 1e-30, 'human_H', 1)
        vl = replace(vh, kind='VL', profile='human_K')
        sequence = 'ACDEFGHIKLMNPQRSTVWY'
        for leader, expects_pair in (('MKWVTFISLLFLFSSAYS', True), ('SG', False)):
            with self.subTest(leader=leader):
                chains = [Chain('m', 'VH', leader + sequence), Chain('m', 'VL', sequence)]
                result, = annotate(chains, [[replace(vh, start=len(leader), end=len(leader) + 20)], [vl]])
                self.assertEqual(result['domain_sequences']['1'], leader)
                self.assertEqual('(2:3)' in result['abml'], expects_pair)
                if expects_pair:
                    warning, = result['warnings']
                    self.assertEqual(warning['code'], 'signal_peptide')
                    self.assertEqual(warning['domain_ids'], [1])
                    self.assertIn('original input retained', warning['message'])
                    self.assertEqual(result['pending'], [warning['message']])
                else:
                    self.assertEqual({warning['code'] for warning in result['warnings']},
                                     {'unassigned_residues', 'unresolved_pairing'})

    def test_offline_truth_can_exceed_request_limit(self):
        source = ' ID, Chain, Sequence, Domains\n' + ''.join(f'组,{index},acde,{"VH" if index == 61 else "X"}\n' for index in range(130))
        chains, truth = read_truth(io.StringIO(source))
        scans = []

        class EmptyScanner:
            def scan(self, batch):
                scans.append(len(batch))
                return [[] for _ in batch]

        result = score(truth, scan_in_batches(EmptyScanner(), chains, 64), details=True)
        self.assertEqual(scans, [64, 64, 2])
        self.assertEqual(result['exact_domain_order_chains'], 129)
        self.assertEqual(result['exact_domain_order_molecules'], 0)
        self.assertEqual(result['mismatches'], [{'id': '组', 'chain': '61', 'expected': 'VH', 'predicted': 'X'}])
        self.assertNotIn('ACDE', str(result))

    def test_invalid_truth_is_not_silently_scored(self):
        for records, message in (
            ('m1,a,ACDE,X\nm1,a,ACDE,X\n', 'duplicate'),
            ('m1,a,ACDE,UNKNOWN\n', 'domain types'),
            ('m1,a,ACDE\n', 'number of columns'),
            ('', 'no chains'),
        ):
            with self.subTest(records=records), self.assertRaisesRegex(ValueError, message):
                read_truth(io.StringIO('ID,Chain,Sequence,Domains\n' + records))

    @unittest.skipUnless(all(shutil.which(tool) for tool in ('hmmbuild', 'hmmpress', 'hmmscan')), 'HMMER tools not installed')
    def test_local_hmmer_adapter_with_nonbiological_fixture(self):
        seq = 'ACDEFGHIKLMNPQRSTVWY' * 3
        with tempfile.TemporaryDirectory() as folder:
            alignment = Path(folder) / 'toy.fasta'
            database = Path(folder) / 'toy.hmm'
            alignment.write_text(f'>toy\n{seq}\n>toy2\n{seq}\n', encoding='ascii')
            subprocess.run(['hmmbuild', '-n', 'test-profile', str(database), str(alignment)], check=True, capture_output=True, timeout=15)
            subprocess.run(['hmmpress', str(database)], check=True, capture_output=True, timeout=15)
            chains = read_chains(f'>toy\n{seq}', 'fasta')
            hits = ProfileScanner(database, {'test-profile': 'VL'}).scan(chains)
            self.assertTrue(hits[0])
            self.assertEqual(hits[0][0].kind, 'VL')
            self.assertEqual((hits[0][0].start, hits[0][0].end), (0, len(seq)))

    def test_mgd21_split_uses_exact_reference_module_and_preserves_chain(self) -> None:
        fixture = Path(__file__).parent / 'acceptance' / 'split-structure-truth.csv'
        with fixture.open(encoding='utf8') as source:
            (chain,), _ = read_truth(source)
        sequence = chain.sequence
        vh = Hit('VH', 0, 99, 133.8, 7.5e-42, 'human_H', 107 / 128, (0, 108), (0, 107))
        ch1 = Hit('CH1', 250, 346, 125.4, 1.3e-39, 'P01859_CH1', 97 / 98, (250, 347), (0, 97))
        for query, hits in ((sequence, [vh, ch1]), (sequence[:250], [vh])):
            with self.subTest(length=len(query)):
                chains = read_chains(f'>renamed\n{query}', 'fasta', 'Other ID')
                result, = annotate(chains, [hits])
                domains = result['chains'][0]['domains']
                self.assertEqual([(d['type'], d.get('split'), d['start'], d['end']) for d in domains[:3]],
                                 [('VH', 1, 1, 98), ('X', None, 99, 234), ('VH', 2, 235, 250)])
                left, insertion, right = domains[:3]
                self.assertEqual(left['id'], right['id'])
                self.assertEqual(left['junction_adjustment']['alignment_end'], 99)
                self.assertEqual(left['split_reference'], right['split_reference'])
                self.assertIn('5NST', right['split_reference'])
                self.assertNotIn('profile', right)
                self.assertNotIn('evalue', right)
                self.assertEqual(right['confidence'], 'tentative')
                self.assertIn('5NST', ' '.join(result['pending']))
                self.assertIn(f"VH'1.a({left['id']})[LENGTH:98]", result['abml'])
                self.assertIn(f"VH'2.a({right['id']})[LENGTH:16]", result['abml'])
                records = result['domain_sequences']
                combined = records[str(left['id'])]
                self.assertEqual(combined, query[:98] + query[234:250])
                self.assertEqual(combined[:98] + records[str(insertion['id'])] + combined[98:]
                                 + ''.join(records[str(d['id'])] for d in domains[3:]), query)

        altered = sequence[:100] + ('A' if sequence[100] != 'A' else 'G') + sequence[101:]
        conflict = Hit('VL', 120, 220, 90, 1e-20, 'other', 0.9)
        weak = Hit('VH', 0, 99, 30, 1e-5, 'human_H', 107 / 128)
        for query, hits in ((altered, [vh, ch1]), (sequence[:249], [vh]), (sequence, [weak, ch1]),
                            (sequence, [vh, conflict, ch1])):
            with self.subTest(length=len(query), hits=hits):
                chains = read_chains(f'>same name is insufficient\n{query}', 'fasta', chain.molecule)
                result, = annotate(chains, [hits])
                self.assertTrue(all('split' not in d for d in result['chains'][0]['domains']))

    @unittest.skipUnless(all(shutil.which(tool) for tool in ('hmmbuild', 'hmmpress', 'hmmscan')), 'HMMER tools not installed')
    def test_local_hmmer_recovers_split_flanks_with_overlapping_alignments(self):
        rng = random.Random(23)
        alphabet = 'ACDEFGHIKLMNPQRSTVWY'
        outer, insert = (''.join(rng.choices(alphabet, k=112)) for _ in range(2))
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            blocks = []
            for name, seq in [('outer', outer), ('insertion', insert)]:
                fasta, model = directory / f'{name}.fa', directory / f'{name}.hmm'
                fasta.write_text(f'>{name}\n{seq}\n')
                subprocess.run(['hmmbuild', str(model), str(fasta)], check=True, capture_output=True, timeout=15)
                blocks.append(model.read_bytes())
            database = directory / 'combined.hmm'
            database.write_bytes(b''.join(blocks))
            subprocess.run(['hmmpress', str(database)], check=True, capture_output=True, timeout=15)
            scanner = ProfileScanner(database, {'outer': 'VL', 'insertion': 'VH'})
            chains = read_chains(f'>split\n{outer[:56]}{insert}{outer[56:]}\n>tandem\n{outer}{insert}{outer}', 'fasta')
            result, = scan_in_batches(scanner, chains, 1)
            split, tandem = [chain['domains'] for chain in result['chains']]
            self.assertEqual([(d['type'], d.get('split'), d['start'], d['end']) for d in split],
                             [('VL', 1, 1, 56), ('VH', None, 57, 168), ('VL', 2, 169, 224)])
            self.assertEqual([(d['type'], d.get('split')) for d in tandem], [('VL', None), ('VH', None), ('VL', None)])
            self.assertEqual(result['domain_sequences']['1'], outer)


if __name__ == '__main__':
    unittest.main()


class AlpacaEvidenceTest(unittest.TestCase):
    def test_requires_hmm_and_v_species_but_not_j_species(self) -> None:
        from .recognize import alpaca_evidence
        fields = ('hmm_species', 'v_species', 'j_species')
        for mask in range(8):
            evidence = {field: 'alpaca' if mask & (1 << i) else 'human' for i, field in enumerate(fields)}
            self.assertEqual(alpaca_evidence({'germline': evidence}), mask & 3 == 3)
        for field in fields[:2]:
            evidence = {'hmm_species': 'alpaca', 'v_species': 'alpaca', 'j_species': 'human'}
            del evidence[field]
            self.assertFalse(alpaca_evidence({'germline': evidence}))


class Igg3HingeTest(unittest.TestCase):
    PREFIX = 'ELKTPLGDTTHTCPRCP'
    REPEAT = 'EPKSCDTPPPCPRCP'

    def test_matches_zero_to_four_repeat_exons_and_few_point_substitutions(self) -> None:
        from .recognize import _match_igg_hinge
        for repeats in range(5):
            hinge = self.PREFIX + self.REPEAT * repeats + 'A'
            self.assertEqual(_match_igg_hinge(hinge), ('P01860', hinge, 0, 0), repeats)
        classic = self.PREFIX + self.REPEAT * 3 + 'A'
        self.assertEqual(len(classic), 63)
        engineered = classic[:3] + 'G' + classic[4:30] + 'S' + classic[31:]
        self.assertEqual(_match_igg_hinge(engineered), ('P01860', engineered, 0, 0))
        self.assertIsNone(_match_igg_hinge(classic[:3] + 'GGG' + classic[6:]))


class PhaseTwoTests(unittest.TestCase):
    def test_germline_without_j(self) -> None:
        from .variable_numbering import _germline
        engine = SimpleNamespace(run_germline_assignment=lambda *args, **kwargs: {'v_gene': (('human', 'IGHV3-1*01'), .9)})
        result = _germline(engine, '', [], {'chain_type': 'H', 'species': 'human'})
        self.assertEqual(result['v_gene'], 'IGHV3-1')
        self.assertNotIn('j_gene', result)

    def test_alpaca_with_light(self) -> None:
        from .recognize import _hallmark_hits
        domains = [{'id': i, 'type': t, 'start': i*10, 'end': i*10+9, 'confidence': 'high'}
                   for i, t in enumerate(['VH', 'CH1', 'VL', 'CL'], 1)]
        chains = [{'name': 'H', 'domains': domains[:2]}, {'name': 'L', 'domains': domains[2:]}]
        trace = {'m': {'variable_queries': [({'domain_type': 'VH', 'domain_id': 1}, 's')], 'partners': {1: [3], 3: [1]}}}
        evidence = {('VH', 's'): {'germline': {'v_species': 'alpaca', 'hmm_species': 'alpaca'}}}
        self.assertFalse(_hallmark_hits([{'id': 'm', 'chains': chains}], trace, evidence))

    def test_profile_and_roles(self) -> None:
        from .acceptance.build_reference_profiles import DEFAULT_REFERENCES
        from .disulfides import fc_pair_design
        self.assertTrue({'P01859', 'P01860'} <= {item[0] for item in DEFAULT_REFERENCES})
        for name in ('ZW1', 'EW-RVT'):
            self.assertEqual(fc_pair_design([name+'-A', name+'-B']), name)
