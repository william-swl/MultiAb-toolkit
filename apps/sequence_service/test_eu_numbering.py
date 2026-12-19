import hashlib
import json
import re
import shutil
import subprocess
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from .eu_numbering import (
    CL_REFERENCES,
    COMPOSITE_FC_PRESETS,
    IGG1_ONLY_PRESETS,
    IGG4_ONLY_PRESETS,
    NEW_FC_PAIR_ROLES,
    PRESET_RULES,
    alignment_evidence,
    alignment_positions,
    annotate_eu,
    eu_positions,
    map_eu,
    read_eu_references,
)
from .recognize import Chain, Hit, annotate


class EuNumberingTests(unittest.TestCase):
    def test_ambiguous_candidates_are_not_site_calls(self) -> None:
        for ref, observed in [('VV', 'V'), ('GGG', 'GG'), ('VV', 'W')]:
            reference = 'ACDEFA' + ref + 'TVPSSSL'
            query = 'ACDEFA' + observed + 'TVPSSSL'
            hit = Hit('CH1', 0, len(query), 100, 1e-20, 'P01857_CH1', 1, model_span=(0, len(reference)))
            eu = map_eu(query, hit, {hit.profile: reference})
            self.assertEqual(eu['ambiguities'], [
                {'domain_position': 7 + i, 'candidates': [124 + i, 125 + i], 'possible_insertion': False,
                 **({'display_deletion': 123 + len(ref)} if observed != 'W' and i == len(observed) - 1 else {'replacement': 'V→W'} if observed == 'W' else {})}
                for i in range(len(observed))])
            self.assertEqual(eu['unnumbered'], len(observed))
            self.assertEqual(eu['deletions'] + eu['substitutions'], [])

    def test_enhancement_backgrounds(self) -> None:
        self.assertTrue({'SELF', 'HEXABODY-E430G', 'HEXABODY-E345R'} <= IGG1_ONLY_PRESETS)

    def test_shared_preset_modifiers_and_terms_match_typescript(self) -> None:
        source = Path(__file__).resolve().parents[2] / 'packages/core/src/abml-presets.ts'
        fields = re.findall(
            r"\{ id: '([^']+)', name: '[^']+', domain: '([^']+)', flag: '([^']+)', (?:term: '([^']+)', )?scope:",
            source.read_text(encoding='utf-8'),
        )
        frontend = {identifier: (kind, flag, term or None) for identifier, kind, flag, term in fields}
        for kind, rules in PRESET_RULES.items():
            for identifier, flag, term, _ in rules:
                with self.subTest(preset=identifier):
                    self.assertEqual(frontend[identifier], (kind, flag, term))

    def test_igg2_igg4_ch1_ambiguity_requires_agreement_at_cys131(self) -> None:
        reference = 'ACDEFGHIKLMNPC' + 'QRSTVWYACDEFGHIKLMNPQRSTVWY' * 3
        sequence = 'E' + reference[1:]
        primary = Hit('CH1', 0, len(sequence), 100, 1e-30, 'P01861_CH1', 1, model_span=(0, len(reference)))
        alternate = replace(primary, score=98, profile='P01859_CH1')
        for offset in (0, 1):
            with self.subTest(offset=offset):
                refs = {primary.profile: reference, alternate.profile: 'A' * offset + reference}
                competitor = replace(alternate, model_span=(offset, len(reference) + offset))
                sites: dict[int, int] = {}
                evidence = annotate_eu(sequence, primary, [primary, competitor], refs, consensus_cysteines=sites)
                self.assertEqual(evidence['alternate_reference'], alternate.profile)
                self.assertEqual(sites, {131: 14} if offset == 0 else {})

    def test_ch3_near_tie_with_shifted_boundary_uses_the_adjacent_ch2_reference(self) -> None:
        common = 'ACDEFGHIKLMNPQRSTVWY' * 5
        query = 'G' + common[:-1] + 'K'
        refs = {'P01857_CH3': common, 'P01861_CH3': 'G' + common, 'P01861_CH2': common}
        left = Hit('CH2', 0, 50, 100, 1e-30, 'P01861_CH2', 1, model_span=(0, 50))
        primary = Hit('CH3', 51, 51 + len(common), 100, 1e-30, 'P01857_CH3', 1, model_span=(0, len(common)))
        alternate = replace(primary, start=50, profile='P01861_CH3', score=97, model_span=(0, len(common) + 1))
        evidence = annotate_eu('A' * 50 + query, primary, [primary, alternate], refs, left)
        self.assertEqual(evidence['reference'], 'P01861')
        self.assertEqual(evidence['alternate_reference'], 'P01857_CH3')
        self.assertEqual(evidence['residues'][0]['eu'], 342)

    def test_numbering_handles_subclass_boundaries_and_ighg2_gap(self):
        self.assertEqual(eu_positions('P01857', 'CH1', 98)[-1], 215)
        self.assertEqual(eu_positions('P01859', 'CH2', 110)[:5], [231, 232, 233, 234, 235])
        self.assertEqual(eu_positions('P01859', 'CH2', 110)[-1], 341)
        self.assertEqual(eu_positions('P01861', 'CH2', 109)[-1], 340)
        self.assertEqual(eu_positions('P01861', 'CH3', 105), list(range(341, 446)))

    def test_reports_reference_identity_and_actual_position_for_igg4_and_rem(self) -> None:
        # UniProt P01861 CH2 opening and ENA Y14737 translated CH1 ending.
        for profile, start, sequence, expected in (
            ('P01861_CH2', 17, 'PEFLGGPS', (20, 234, 'F')),
            ('Y14737_CH1', 95, 'DKRV', (98, 214, 'R')),
        ):
            with self.subTest(profile=profile):
                accession, kind = profile.split('_')
                offset = 94 if kind == 'CH1' else 0
                reference = 'A' * offset + sequence
                hit = Hit(kind, start, start + len(sequence), 100, 1e-30, profile, 1,
                          model_span=(offset, len(reference)))
                result = map_eu(sequence, hit, {profile: reference})
                self.assertEqual(result['scheme'], 'EU')
                self.assertEqual(result['reference'], accession)
                self.assertEqual(result['reference_sha256'], hashlib.sha256(reference.encode('ascii')).hexdigest())
                chain_position, eu, residue = expected
                self.assertEqual(result['residues'][2], {'chain_position': chain_position, 'eu': eu,
                                                           'reference': residue, 'observed': residue})
                self.assertEqual(result['substitutions'], [])

    def test_alignment_keeps_only_unambiguous_query_positions(self):
        self.assertEqual(alignment_positions('ACDE', 'ACFDE'), [0, 1, None, 2, 3])
        self.assertEqual(alignment_positions('ACDE', 'ACE'), [0, 1, 3])
        self.assertEqual(alignment_positions('CAAD', 'CAD'), [0, None, 3])

    def test_eu_deletions_require_internal_unambiguous_alignment(self):
        self.assertEqual(alignment_evidence('ACDEF', 'ACEF'), ([0, 1, 3, 4], [2]))
        self.assertEqual(alignment_evidence('ACDDEF', 'ACDEF'), ([0, 1, None, 4, 5], []))
        self.assertEqual(alignment_evidence('ACDEF', 'CDEF'), ([1, 2, 3, 4], []))

    def test_lower_hinge_calls_canonical_igg1_and_igg2_edits(self) -> None:
        suffix = 'VFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVL'
        for accession, reference, query, edits in (
            ('P01857', 'PELLGGPS', 'PELLGPS', set()),
            ('P01857', 'PELLGGPS', 'PEAAGPS', {'L234A', 'L235A'}),
            ('P01857', 'PELLGGPS', 'PPVAGPS', {'E233P', 'L234V', 'L235A'}),
            ('P01857', 'PELLGGPS', 'PEAAAPS', {'L234A', 'L235A', 'G237A'}),
            ('P01857', 'PELLGGPS', 'PPVAAPS', {'E233P', 'L234V', 'L235A', 'G237A'}),
            ('P01857', 'PELLGGPS', 'PPAAGPS', {'E233P', 'L234A', 'L235A'}),
            ('P01857', 'PELLGGPS', 'PPAAGAT', {'E233P', 'L234A', 'L235A', 'P238A', 'S239T'}),
            ('Y14737', 'PELLGGPS', 'PEAAAPS', {'L234A', 'L235A', 'G237A'}),
            ('P01857', 'PELLGGPS', 'PPAAGGPS', {'E233P', 'L234A', 'L235A'}),
            ('P01861', 'PEFLGGPS', 'PPVAGGPS', {'E233P', 'F234V', 'L235A'}),
            ('P01861', 'PEFLGGPS', 'PPVAGPS', {'E233P', 'F234V', 'L235A'}),
            ('P01861', 'PEFLGGPS', 'PPVAAPS', {'E233P', 'F234V', 'L235A', 'G237A'}),
            ('P01861', 'PEFLGGPS', 'PPAAGPS', {'E233P', 'F234A', 'L235A'}),
            ('P01861', 'PEFLGGPS', 'PPVAGPD', {'E233P', 'F234V', 'L235A', 'S239D'}),
            ('P01861', 'PEFLGGPS', 'PEFLGPS', set()),
            ('P01861', 'PEFLGGPS', 'PEFEGPS', {'L235E'}),
            ('P01861', 'PEFLGGPS', 'PEAAGPS', {'F234A', 'L235A'}),
            ('P01861', 'PEFLGGPS', 'PEAAGGPS', {'F234A', 'L235A'}),
            ('P01859', 'APPVAGPS', 'APPAAGPS', {'V234A'}),
        ):
            with self.subTest(accession=accession, query=query):
                reference += suffix
                query += suffix
                profile = f'{accession}_CH2'
                hit = Hit('CH2', 0, len(query), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
                eu = map_eu(query, hit, {profile: reference})
                self.assertEqual({site['name'] for site in eu['substitutions']}, edits)
                self.assertEqual(eu['unnumbered'], 0)
                has_gap = len(query) < len(reference)
                expected = [{'eu': 236, 'reference': 'G', 'name': 'G236del', 'canonical_gap': True}] if has_gap else []
                self.assertEqual(eu['deletions'], expected)
                sites = {site['eu']: site['observed'] for site in eu['residues']}
                self.assertEqual(236 in sites, not has_gap and accession != 'P01859')
                self.assertEqual(sites[237], query[4 if has_gap else 5])

    def test_clipped_igg4_pva(self) -> None:
        suffix = 'VFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKP'
        for hinge in ('ESKYGPPCPSCPA', 'ESKYGPPCPPCPA'):
            sequence = 'ACDE' + hinge + 'PPVAGPS' + suffix
            ref = 'PEFLGGPS' + suffix
            hits = [Hit('CH1', 0, 4, 100, 1e-20, 'P01861_CH1', 1),
                    Hit('CH2', 23, len(sequence), 100, 1e-30, 'P01861_CH2', 1, model_span=(7, len(ref)))]
            result, = annotate([Chain('m', 'heavy', sequence)], [hits], {'P01861_CH2': ref})
            domain = result['chains'][0]['domains'][-1]
            self.assertEqual(domain['start'], 18)
            self.assertEqual(domain['eu']['unnumbered'], 0)
            self.assertEqual([x['name'] for x in domain['eu']['substitutions']], ['E233P', 'F234V', 'L235A'])
            self.assertEqual([x['name'] for x in domain['eu']['deletions']], ['G236del'])

    def test_clipped_igg1_ch2_recovers_canonical_gap_after_modified_hinge(self) -> None:
        ch1 = 'ACDE' * 24
        hinge = 'EPKSCDKTHTSPPSPA'
        suffix = 'VFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVL'
        ch2 = 'PPAAAAT' + suffix
        start = len(ch1 + hinge)
        sequence = ch1 + hinge + ch2
        hits = [Hit('CH1', 0, len(ch1), 100, 1e-30, 'P01857_CH1', 1, model_span=(0, len(ch1))),
                Hit('CH2', start + 6, len(sequence), 100, 1e-30, 'P01857_CH2', 1,
                    model_span=(7, len(ch2) + 1))]
        references = {'P01857_CH1': ch1, 'P01857_CH2': 'PELLGGPS' + suffix}
        result, = annotate([Chain('m', 'heavy', sequence)], [hits], references)
        self.assertEqual([domain['type'] for domain in result['chains'][0]['domains']], ['CH1', 'H', 'CH2'])
        _, hinge_record, ch2_record = result['domain_annotations']
        self.assertEqual({site['name'] for site in hinge_record['eu']['substitutions']}, {'C226S', 'C229S'})
        eu = ch2_record['eu']
        self.assertEqual(eu['residues'][0]['chain_position'], start + 1)
        self.assertEqual(eu['residues'][0]['eu'], 232)
        self.assertEqual([site['name'] for site in eu['deletions']], ['G236del'])
        self.assertIn('G237A', {site['name'] for site in eu['substitutions']})

    def test_numbering_starts_at_hmm_slice_and_ignores_nondiagnostic_residues(self):
        reference = 'ACDEFGHIKLMNPQRSTVWY' * 5
        fragment = reference[3:-2]
        sequence = 'HH' + fragment[:30] + 'J' + fragment[31:] + 'HH'
        hit = Hit('CH2', 2, len(sequence) - 2, 100, 1e-30, 'P01857_CH2', 0.95, model_span=(3, len(reference) - 2))
        result, = annotate([Chain('m', 'test', sequence)], [[hit]], {hit.profile: reference})
        eu = result['chains'][0]['domains'][1]['eu']
        self.assertEqual(eu['residues'][0], {'chain_position': 3, 'eu': 235, 'reference': 'E', 'observed': 'E'})
        self.assertEqual(eu['residues'][-1]['chain_position'], len(sequence) - 2)
        self.assertEqual(eu['substitutions'], [])
        self.assertEqual(eu['presets'], [])
        self.assertEqual(sum(record.get('subclass') == 'IgG1' for record in result['domain_metadata'].values()), 1)

    def test_light_metadata_requires_unambiguous_high_confidence_type(self) -> None:
        sequence = 'ACDEFGHIKLMNPQRSTVWY' * 5
        variable = Hit('VL', 0, len(sequence), 100, 1e-30, 'human_K', 1)
        lambda_hit = replace(variable, profile='human_L', score=96)
        for hits, expected in (([variable], 'kappa'), ([lambda_hit], 'lambda'),
                               ([variable, lambda_hit], None), ([replace(variable, evalue=1e-5)], None)):
            with self.subTest(hits=hits):
                result, = annotate([Chain('m', 'test', sequence)], [hits])
                self.assertEqual(sum('lightType' in record for record in result['domain_metadata'].values()), int(expected is not None))
                if expected:
                    self.assertIn(expected, [record.get('lightType') for record in result['domain_metadata'].values()])

    def test_cl_reference_positions_keep_kappa_eu_and_label_lambda_kabat(self) -> None:
        for accession, length, first, end, system in (
            ('P01834', 107, 108, 214, 'EU'), ('P0CG04', 106, 107, 215, 'Kabat'), ('P0DOY2', 106, 107, 215, 'Kabat'),
        ):
            with self.subTest(accession=accession):
                reference = ('ACDEFGHIKLMNPQRSTVWY' * 6)[:length]
                profile = f'{accession}_CL'
                hit = Hit('CL', 0, length, 100, 1e-30, profile, 1, model_span=(0, length))
                result, = annotate([Chain('m', 'test', reference)], [[hit]], {profile: reference})
                record, = result['domain_annotations']
                eu = record['eu']
                self.assertEqual(eu.get('coordinate_system', 'EU'), system)
                self.assertEqual((eu['residues'][0]['domain_position'], eu['residues'][0]['eu']), (1, first))
                self.assertEqual(eu['residues'][-1]['eu'], end)
                self.assertEqual(eu['unnumbered'], 0)
                if system == 'Kabat':
                    self.assertEqual(eu['residues'][0]['insertion'], 'A')
                    self.assertFalse({169, 201, 202} & {site['eu'] for site in eu['residues']})

    def test_lambda_107a_preserves_insertion_in_substitution_and_ignores_ambiguous_residue(self) -> None:
        reference = 'G' + ('ACDEFGHIKLMNPQRSTVWY' * 6)[:105]
        profile = 'P0CG04_CL'
        hit = Hit('CL', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
        for observed, names in (('W', ['G107AW']), ('X', [])):
            with self.subTest(observed=observed):
                result, = annotate([Chain('m', 'test', observed + reference[1:])], [[hit]], {profile: reference})
                record, = result['domain_annotations']
                eu = record['eu']
                self.assertEqual(eu['residues'][0], {
                    'domain_position': 1,
                    'chain_position': 1,
                    'eu': 107,
                    'insertion': 'A',
                    'observed': observed,
                    'reference': 'G',
                })
                self.assertEqual([site['name'] for site in eu['substitutions']], names)

    def test_all_supported_presets_require_complete_reference_relative_signatures(self):
        for kind, rules in PRESET_RULES.items():
            for identifier, flag, term, signature in rules:
                if identifier in {'K447del', 'GKdel', 'ARTS3-pos-D', 'ARTS3-pos-E', 'ARTS3-neg'} or identifier[:-4] in COMPOSITE_FC_PRESETS:
                    continue  # Tail, cross-domain, and paired evidence are covered separately.
                accession = 'P01861' if identifier in IGG4_ONLY_PRESETS | {'cFAE-F405L-R409K'} else 'P01857'
                positions = eu_positions(accession, kind, 110 if kind == 'CH2' else 104)
                with self.subTest(preset=identifier):
                    reference = list(('ACDEFGHIKLMNPQRSTVWY' * 6)[:len(positions)])
                    for name in signature:
                        reference[positions.index(int(name[1:-1]))] = name[0]
                    query = reference.copy()
                    for name in signature:
                        query[positions.index(int(name[1:-1]))] = name[-1]
                    profile = f'{accession}_{kind}'
                    hit = Hit(kind, 0, len(query), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
                    refs = {profile: ''.join(reference)}
                    result, = annotate([Chain('m', 'test', ''.join(query))], [[hit]], refs)
                    eu = result['chains'][0]['domains'][0]['eu']
                    self.assertEqual({item['name'] for item in eu['substitutions']}, set(signature))
                    self.assertEqual([name for name in eu['presets'] if name != 'GKdel'], [identifier])
                    self.assertTrue(result['abml'].startswith(f'{kind}{flag}(1)['))
                    mod = f'MOD:{term},' if term else ''
                    self.assertIn(f'[{mod}NOTE:{identifier}]', result['abml'])
                    self.assertEqual(result['domain_metadata'][1]['presets'], {identifier: True})
                    self.assertNotIn('@MultiAb:', result['abml'])
                    is_role = identifier in NEW_FC_PAIR_ROLES | {'KIH-knob', 'KIH-hole', 'cFAE-F405L', 'cFAE-K409R', 'cFAE-F405L-R409K'}
                    expected_role = identifier if is_role else None
                    self.assertEqual(eu.get('pairing_role'), expected_role)
                    weak, = annotate([Chain('m', 'test', ''.join(query))], [[replace(hit, evalue=1e-5)]], refs)
                    self.assertNotIn('eu', weak['chains'][0]['domains'][0])
                    query[positions.index(int(signature[-1][1:-1]))] = signature[-1][0]
                    partial, = annotate([Chain('m', 'test', ''.join(query))], [[hit]], refs)
                    self.assertNotIn(identifier, partial['chains'][0]['domains'][0]['eu']['presets'])

    def test_igg4_charge_presets_match_reference_alleles_and_prefer_ddkk(self) -> None:
        profile = 'P01861_CH3'
        reference = ('GQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSRLTVDKSRWQE'
                     'GNVFSCSVMHEALHNHYTQKSLSLSL')
        hit = Hit('CH3', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
        positions = eu_positions('P01861', 'CH3', len(reference))
        for changes, identifier, flag, substitutions in (
            ({356: 'K', 399: 'K'}, 'DDKK-pos-E', '+', {'E356K', 'D399K'}),
            ({392: 'D', 409: 'D'}, 'DDKK-neg-R', '_', {'K392D', 'R409D'}),
            ({356: 'K'}, 'ARTS3-pos-E', '+', {'E356K'}),
            ({439: 'E'}, 'ARTS3-neg', '_', {'K439E'}),
        ):
            with self.subTest(preset=identifier):
                sequence = ''.join(changes.get(position, aa) for position, aa in zip(positions, reference))
                result, = annotate([Chain('m', 'test', sequence)], [[hit]], {profile: reference})
                eu = result['domain_annotations'][0]['eu']
                paired_only = identifier.startswith('ARTS3-')
                self.assertEqual(eu['presets'], ['GKdel'] if paired_only else [identifier, 'GKdel'])
                self.assertEqual({change['name'] for change in eu['substitutions']}, substitutions)
                self.assertEqual(f'CH3{flag}*(1)[NOTE:{identifier}]' in result['abml'], not paired_only)

    def test_ihh_aaa_requires_both_domains_on_one_chain(self) -> None:
        ch2 = list(('ACDEFGHIKLMNPQRSTVWY' * 6)[:110])
        ch3 = list(('ACDEFGHIKLMNPQRSTVWY' * 6)[:104])
        ch2[253 - 232], ch2[310 - 232], ch3[435 - 342] = 'I', 'H', 'H'
        references = {'P01857_CH2': ''.join(ch2), 'P01857_CH3': ''.join(ch3)}
        ch2[253 - 232] = ch2[310 - 232] = ch3[435 - 342] = 'A'
        hit2 = Hit('CH2', 0, len(ch2), 100, 1e-30, 'P01857_CH2', 1, model_span=(0, len(ch2)))
        hit3 = Hit('CH3', 0, len(ch3), 100, 1e-30, 'P01857_CH3', 1, model_span=(0, len(ch3)))
        seq2, seq3 = ''.join(ch2), ''.join(ch3)
        joined = replace(hit3, start=len(ch2), end=len(ch2 + ch3))
        complete, = annotate([Chain('m', 'fc', seq2 + seq3)], [[hit2, joined]], references)
        self.assertEqual([domain['eu']['presets'] for domain in complete['domain_annotations']],
                         [['IHH-AAA-CH2'], ['IHH-AAA-CH3']])
        for kind in ('CH2', 'CH3'):
            self.assertIn(f'[MOD:REDUCEFCRN,NOTE:IHH-AAA-{kind}]', complete['abml'])
        split, = annotate([Chain('m', 'ch2', seq2), Chain('m', 'ch3', seq3)], [[hit2], [hit3]], references)
        self.assertNotIn('IHH-AAA', split['abml'])
        partial, = annotate([Chain('m', 'fc', seq2 + references[hit3.profile])], [[hit2, joined]], references)
        self.assertNotIn('IHH-AAA', partial['abml'])

    def test_kih_disulfide_presets_preserve_roles_and_share_the_generic_flag(self) -> None:
        profile = 'P01857_CH3'
        reference = ('QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
                     'GNVFSCSVMHEALHNHYTQKSLSLSP')
        hit = Hit('CH3', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
        positions = eu_positions('P01857', 'CH3', len(reference))
        for role, role_flag, role_changes, disulfide in (
            ('KIH-knob', '>', {366: 'W'}, 'S354C'),
            ('KIH-hole', '@', {366: 'S', 368: 'A', 407: 'V'}, 'Y349C'),
        ):
            with self.subTest(role=role, disulfide=disulfide):
                changes = {**role_changes, int(disulfide[1:-1]): 'C', 435: 'R', 436: 'F'}
                sequence = ''.join(changes.get(position, aa) for position, aa in zip(positions, reference))
                result, = annotate([Chain('m', 'test', sequence)], [[hit]], {profile: reference})
                eu = result['chains'][0]['domains'][0]['eu']
                preset = f'KIH-{disulfide}'
                self.assertEqual(eu['pairing_role'], role)
                self.assertEqual(eu['presets'], ['RF', role, preset, 'GKdel'])
                self.assertIn(disulfide, {item['name'] for item in eu['substitutions']})
                self.assertTrue(result['abml'].startswith(f'CH3{role_flag}*(1)['))
                self.assertIn('[MOD:NOPROTEINA,NOTE:RF]', result['abml'])
                self.assertIn(f'[MOD:DISULFIDE,NOTE:{preset}]', result['abml'])
                self.assertEqual(result['domain_metadata'][1]['presets'], {'RF': True, role: True, preset: False, 'GKdel': False})

    def test_ambiguous_subclass_allows_only_consensus_kih_preset(self):
        positions = eu_positions('P01857', 'CH3', 104)
        reference = list(('ACDEFGHIKLMNPQRSTVWY' * 6)[:104])
        for position, residue in [(349, 'Y'), (354, 'S'), (366, 'T'), (435, 'H'), (436, 'Y')]:
            reference[positions.index(position)] = residue
        other = reference.copy()
        other[positions.index(435)] = 'R'
        other[positions.index(436)] = 'F'
        hit = Hit('CH3', 0, 104, 100, 1e-30, 'P01857_CH3', 1, model_span=(0, 104))
        competing = replace(hit, profile='P01860_CH3', score=97)
        sources = {hit.profile: ''.join(reference), competing.profile: ''.join(other)}
        result, = annotate([Chain('m', 'test', ''.join(other))], [[hit, competing]], sources)
        eu = result['chains'][0]['domains'][0]['eu']
        self.assertEqual(eu['reference'], 'P01860')
        self.assertEqual(eu['substitutions'], [])
        self.assertEqual(eu['presets'], [])
        other[positions.index(349)] = 'C'
        other[positions.index(354)] = 'C'
        other[positions.index(366)] = 'W'
        result, = annotate([Chain('m', 'test', ''.join(other))], [[hit, competing]], sources)
        eu = result['chains'][0]['domains'][0]['eu']
        self.assertEqual(eu['alternate_reference'], competing.profile)
        self.assertEqual(eu['pairing_role'], 'KIH-knob')
        self.assertEqual(eu['presets'], ['KIH-knob'])
        self.assertEqual({item['name'] for item in eu['substitutions']}, {'H435R', 'Y436F', 'T366W', 'S354C', 'Y349C'})
        self.assertIn('CH3>(1)', result['abml'])
        self.assertFalse(any(record.get('subclass') for record in result['domain_metadata'].values()))
        self.assertIn('EU reference ambiguous', ' '.join(result['pending']))

    def test_igg4_hinge_substitution_uses_eu_numbering(self) -> None:
        constant = ('ACDEFGHIKLMNPQRSTVWY' * 6)[:109]
        model = 'P01861_CH2'
        for observed in ('S', 'P'):
            with self.subTest(observed=observed):
                sequence = f'ACDEESKYGPPCP{observed}CPA' + constant
                hits = [Hit('CH1', 0, 4, 50, 1e-20, 'P01861_CH1', 1, model_span=(0, 4)),
                        Hit('CH2', 17, len(sequence), 50, 1e-20, model, 1, model_span=(0, 109))]
                result, = annotate([Chain('m', 'test', sequence)], [hits], {'P01861_CH1': 'ACDE', model: constant})
                self.assertEqual(sum(record.get('subclass') == 'IgG4' for record in result['domain_metadata'].values()), 3)
                record = next(record for record in result['domain_annotations'] if record['domain_type'] == 'H')
                eu = record['eu']
                anchor = next(site for site in eu['residues'] if site['eu'] == 228)
                self.assertEqual(anchor, {'domain_position': 10, 'chain_position': 14, 'eu': 228, 'reference': 'S', 'observed': observed})
                expected = ['S228P'] if observed == 'P' else []
                self.assertEqual([item['name'] for item in eu['substitutions']], expected)
                self.assertEqual(eu['presets'], expected)
                self.assertEqual('[MOD:STABILIZATION,NOTE:S228P]' in result['abml'], bool(expected))

    def test_igg1_upper_hinge_presets_use_eu_numbering(self) -> None:
        """C220S and the upper-hinge deletion both remove the free EU C220 of an IgG1 chain."""
        constant = ('ACDEFGHIKLMNPQRSTVWY' * 6)[:109]
        model = 'P01857_CH2'
        for hinge, expected in (
            ('EPKSCDKTHTCPPCPA', []),
            ('EPKSSDKTHTCPPCPA', ['C220S']),
            ('DKTHTCPPCPA', ['H-upper-del']),
        ):
            with self.subTest(hinge=hinge):
                sequence = 'ACDE' + hinge + constant
                hits = [Hit('CH1', 0, 4, 50, 1e-20, 'P01857_CH1', 1, model_span=(0, 4)),
                        Hit('CH2', 4 + len(hinge), len(sequence), 50, 1e-20, model, 1, model_span=(0, 109))]
                result, = annotate([Chain('m', 'test', sequence)], [hits],
                                   {'P01857_CH1': 'ACDE', model: constant})
                record = next(item for item in result['domain_annotations'] if item['domain_type'] == 'H')
                eu = record['eu']
                self.assertEqual(eu['presets'], expected)
                self.assertEqual(f'[MOD:OTHER,NOTE:{expected[0]}]' in result['abml'] if expected
                                 else 'NOTE:' not in result['abml'], True)
                if expected == ['C220S']:
                    self.assertEqual([item['name'] for item in eu['substitutions']], ['C220S'])
                    self.assertEqual(eu['deletions'], [])
                elif expected == ['H-upper-del']:
                    self.assertEqual([item['name'] for item in eu['deletions']],
                                     ['E216del', 'P217del', 'K218del', 'S219del', 'C220del'])
                    self.assertEqual(eu['residues'][0]['eu'], 221)
                    self.assertEqual(eu['substitutions'], [])
                else:
                    self.assertEqual((eu['substitutions'], eu['deletions']), ([], []))

    def test_igg4_hinge_keeps_eu_when_a_different_ch2_profile_supplies_the_start(self) -> None:
        sequence = 'ACDEESKYGPPCPPCPAPEFLGGPS'
        ch1 = Hit('CH1', 0, 4, 100, 1e-20, 'P01857_CH1', 1)
        selected = Hit('CH2', 20, len(sequence), 100, 1e-20, 'P01861_CH2', 1, model_span=(3, 8))
        alternate = replace(selected, start=17, score=97, profile='P01857_CH2', model_span=(0, 8))
        result, = annotate([Chain('m', 'test', sequence)], [[ch1, selected, alternate]], {selected.profile: 'PEFLGGPS'})
        _, hinge, ch2 = result['chains'][0]['domains']
        self.assertEqual((hinge['type'], hinge['end'], ch2['start']), ('H', 17, 18))
        self.assertEqual(hinge['eu']['substitutions'], [{'chain_position': 14, 'eu': 228, 'reference': 'S', 'observed': 'P', 'name': 'S228P'}])

    def test_terminal_igg4_hinge_retains_eu_228_when_present(self) -> None:
        ch1 = Hit('CH1', 0, 4, 100, 1e-20, 'P01861_CH1', 1, model_span=(0, 4))
        for sequence, expected in (('ACDEESKYGPPCP', None), ('ACDEESKYGPPCPP', 'P')):
            with self.subTest(sequence=sequence):
                result, = annotate([Chain('m', 'test', sequence)], [[ch1]], {ch1.profile: 'ACDE'})
                _, hinge = result['domain_annotations']
                eu = hinge['eu']
                positions = {site['eu']: site['observed'] for site in eu['residues']}
                self.assertEqual(positions.get(228), expected)
                self.assertEqual(eu['dependencies'], [{'domain_id': 1, 'aseq_sha256': hashlib.sha256(b'ACDE').hexdigest()}])

    def test_numbering_uses_supported_hinge_offset(self):
        hinge = 'EPKSCDKTHTCPPCPA'
        constant = ('ACDEFGHIKLMNPQRSTVWY' * 6)[:110]
        model = 'P01857_CH2'
        for query, chain_start, eu_start, unnumbered in (
            ('A' + hinge, 6, 216, 1),
            (hinge[2:], 5, 218, 0),
        ):
            with self.subTest(query=query):
                boundary = 4 + len(query)
                sequence = 'ACDE' + query + constant
                hits = [Hit('CH1', 0, 4, 50, 1e-20, 'left', 1),
                        Hit('CH2', boundary, len(sequence), 50, 1e-20, model, 1, model_span=(0, 110))]
                result, = annotate([Chain('m', 'test', sequence)], [hits], {model: constant})
                region = result['chains'][0]['domains'][1]
                self.assertEqual(region['type'], 'H')
                eu = region['eu']
                first = 'E' if eu_start == 216 else 'K'
                self.assertEqual(eu['residues'][0], {'chain_position': chain_start, 'eu': eu_start, 'reference': first, 'observed': first})
                self.assertEqual(eu['residues'][-1], {'chain_position': boundary, 'eu': 231, 'reference': 'A', 'observed': 'A'})
                self.assertEqual(eu['unnumbered'], unnumbered)
                self.assertEqual(eu['substitutions'], [])

    def test_selects_rem_from_multiple_sites_on_the_same_igg1_fc(self) -> None:
        # Published reference modules (P01857 and ENA Y14737). HMM coordinates
        # exclude the terminal GK. Simulate the competing CH3 hit seen by HMMER.
        refs = {
            'P01857_CH1': 'ASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPSNTKVDKKV',
            'P01857_CH2': 'PELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKG',
            'P01857_CH3': 'QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSP',
            'P01861_CH3': 'GQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSRLTVDKSRWQEGNVFSCSVMHEALHNHYTQKSLSLSL',
        }
        ch1, ch2, ch3, igg4 = refs.values()
        rem_ch1 = ch1[:-2] + 'RV'
        rem_ch3 = ('QPREPQVYTLPPSREEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
                   'GNVFSCSVMHEALHNHYTQKSLSLSP')
        hinge = 'EPKSCDKTHTCPPCPA'
        for upstream, tail, expected, substitutions in (
            (rem_ch1 + hinge, rem_ch3, True, []),
            (rem_ch1 + hinge, rem_ch3.replace('SREEMT', 'SRKEMT'), True, ['E356K']),
            ('', rem_ch3 + 'G', False, []),
            ('', rem_ch3 + 'GK', False, []),
            ('', rem_ch3.replace('HNHY', 'HNRF'), False, ['H435R', 'Y436F']),
            (ch1 + hinge, rem_ch3, False, []),
            (ch1 + hinge, rem_ch3.replace('SREEMT', 'SRKEMT'), False, ['E356K']),
            (rem_ch1 + hinge, ch3, False, []),
            ('', rem_ch3.replace('SREEMT', 'SREELT'), False, ['D356E']),
            ('', rem_ch3[:25], False, ['D356E', 'L358M']),
            ('', igg4, False, []),
        ):
            with self.subTest(upstream=upstream[-20:], tail=tail[:25], length=len(tail), expected=expected):
                start = len(upstream)
                end = start + len(ch2)
                aligned_length = len(tail.rstrip('GK'))
                hits = [Hit('CH2', start, end, 100, 1e-30, 'P01857_CH2', 1, model_span=(0, len(ch2))),
                        Hit('CH3', end, end + aligned_length, 100, 1e-30, 'P01857_CH3', 1, model_span=(0, aligned_length))]
                if upstream:
                    hits.insert(0, Hit('CH1', 0, len(ch1), 100, 1e-30, 'P01857_CH1', 1, model_span=(0, len(ch1))))
                if aligned_length == len(igg4):
                    hits.append(replace(hits[-1], profile='P01861_CH3', score=97))
                elif aligned_length == len(rem_ch3):
                    hits.append(replace(hits[-1], profile='P01861_CH3', score=97, model_span=(1, len(igg4))))
                result, = annotate([Chain('m', 'test', upstream + ch2 + tail)], [hits], refs)
                domains = result['chains'][0]['domains']
                eu = domains[-1]['eu']
                self.assertEqual(eu['reference'] == 'Y14737', expected)
                self.assertEqual(any(record.get('subclass') == 'IgG1(REM)' for record in result['domain_metadata'].values()), expected)
                self.assertEqual([site['name'] for site in eu['substitutions']], substitutions)
                if not upstream and tail.startswith(rem_ch3[:25]) and aligned_length == len(rem_ch3):
                    self.assertEqual(eu['reference_version'], 'G1m17,nG1m1 / IGHG1*03')
                    self.assertEqual(eu['reference'], 'P01857')
                    self.assertEqual([(site['eu'], site['reference']) for site in eu['residues'] if site['eu'] in {356, 358}],
                                     [(356, 'E'), (358, 'M')])
                    self.assertNotIn('CH1 EU 214 is unavailable', ' '.join(result['pending']))
                if upstream == ch1 + hinge:
                    self.assertEqual(eu['reference_version'], 'G1m17,nG1m1')
                    self.assertEqual([(site['eu'], site['reference']) for site in eu['residues'] if site['eu'] in {356, 358}],
                                     [(356, 'E'), (358, 'M')])
                    self.assertEqual(domains[0]['eu']['residues'][-2]['observed'], 'K')
                if expected:
                    self.assertEqual(sum(record.get('subclass') == 'IgG1(REM)' for record in result['domain_metadata'].values()), len(domains))
                    self.assertFalse(any(record.get('subclass') == 'IgG1' for record in result['domain_metadata'].values()))
                    self.assertTrue(all(domain['eu']['reference'] == 'Y14737' for domain in domains))
                    self.assertEqual(eu['reference_version'], 'IGHG1*03')
                    self.assertEqual(eu['residues'][14], {'chain_position': end + 15, 'eu': 356, 'reference': 'E', 'observed': 'K' if 'E356K' in substitutions else 'E'})
                    deleted = tail.endswith('PG')
                    self.assertEqual(eu['presets'], ['RF'] if 'H435R' in substitutions else ['K447del'] if deleted else [] if tail.endswith('GK') else ['GKdel'])
                    if len(tail) > aligned_length:
                        self.assertEqual(eu['residues'][-1]['eu'], 446 if deleted else 447)
                        self.assertEqual(eu['unnumbered'], 0)
                    names = ['K447del'] if deleted else [] if tail.endswith('GK') else ['G446del', 'K447del']
                    self.assertEqual([site['name'] for site in eu['deletions']], names)
                    self.assert_rem_dependencies(result, upstream + ch2 + tail)

    def assert_rem_dependencies(self, molecule: dict, sequence: str) -> None:
        domains = molecule['chains'][0]['domains']
        fingerprints = {domain['id']: hashlib.sha256(sequence[domain['start'] - 1:domain['end']].encode('ascii')).hexdigest()
                        for domain in domains}
        for record in molecule['domain_annotations']:
            self.assertEqual(record['eu']['reference'], 'Y14737')
            self.assertEqual(record['eu']['aseq_sha256'], fingerprints[record['domain_id']])
            self.assertEqual(record['eu']['dependencies'], [{'domain_id': domain_id, 'aseq_sha256': digest}
                                                           for domain_id, digest in fingerprints.items() if domain_id != record['domain_id']])

    def test_reference_file_must_match_hmm_and_profile_types(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / 'mock.hmm'
            database.write_bytes(b'test model')
            path = database.with_suffix('.json')
            refs = {'P01857_CH1': 'A' * 98}
            path.write_text(json.dumps({'hmm_sha256': hashlib.sha256(database.read_bytes()).hexdigest(), 'references': refs}))
            self.assertEqual(read_eu_references(path, database, {'P01857_CH1': 'CH1'}), refs)
            with self.assertRaisesRegex(ValueError, 'Invalid EU reference profile'):
                read_eu_references(path, database, {'P01857_CH1': 'CH2'})
            database.write_bytes(b'wrong model')
            with self.assertRaisesRegex(ValueError, 'does not match'):
                read_eu_references(path, database, {'P01857_CH1': 'CH1'})

    @unittest.skipUnless(shutil.which('hmmbuild'), 'HMMER hmmbuild not installed')
    def test_legacy_bundle_recovers_only_matching_cl_consensus(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            fasta, model = directory / 'profile.fasta', directory / 'profile.hmm'
            database, path = directory / 'reference.hmm', directory / 'eu-references.json'
            legacy = {'P01857_CH1': 'A' * 98}
            expected = {name: sequence for name, (sequence, _) in CL_REFERENCES.items()}
            profiles = {'P01857_CH1': 'CH1', **dict.fromkeys(expected, 'CL')}
            blocks = {}
            for name, sequence in (*expected.items(), ('P0DOY2_CL-altered', 'W' + expected['P0DOY2_CL'][1:])):
                fasta.write_text(f'>{name}\n{sequence}\n', encoding='ascii')
                subprocess.run(['hmmbuild', '-n', name, str(model), str(fasta)], check=True, capture_output=True, timeout=15)
                blocks[name] = model.read_bytes()

            def read_fixture(names: list[str], profile_types: dict[str, str], supplied: dict[str, str]) -> dict[str, str]:
                hmm = b''.join(blocks[name].replace(b'P0DOY2_CL-altered', b'P0DOY2_CL') for name in names)
                database.write_bytes(hmm)
                original = json.dumps({'hmm_sha256': hashlib.sha256(hmm).hexdigest(), 'references': supplied})
                path.write_text(original, encoding='ascii')
                references = read_eu_references(path, database, profile_types)
                self.assertEqual(path.read_text(encoding='ascii'), original)
                return references

            self.assertEqual(read_fixture(list(expected), profiles, legacy), legacy | expected)
            self.assertEqual(read_fixture(['P01834_CL', 'P0DOY2_CL-altered'], profiles, legacy),
                             legacy | {'P01834_CL': expected['P01834_CL']})
            supplied = legacy | {'P01834_CL': 'A' * 107}
            self.assertEqual(read_fixture(list(expected), {'P01857_CH1': 'CH1', 'P01834_CL': 'CL'}, supplied), supplied)
