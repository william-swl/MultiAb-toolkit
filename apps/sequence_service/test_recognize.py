import io
import random
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from .benchmark import read_truth, scan_in_batches, score, score_annotations
from .disulfides import resolve_disulfides
from .eu_numbering import CL_REFERENCES, eu_positions
from .recognize import Hit, ProfileScanner, annotate, annotate_chains, gap_parts, infer_fc_pairs, read_chains


class SequenceAnnotationTests(unittest.TestCase):
    def test_numbered_vhh_fc_hallmark_reclassifies_without_renumbering(self) -> None:
        hinge = 'EPKSCDKTHTCPPCPA'
        chains = read_chains(f'>positive\nFERG{hinge}PELLQPRE\n>partial\nFARG{hinge}PELLQPRE\n>negative\nFAVG{hinge}PELLQPRE', 'fasta')
        start = 4 + len(hinge)
        hits = [Hit('VH', 0, 4, 100, 1e-20, 'human_H', .99),
                Hit('CH2', start, start + 4, 100, 1e-20, 'P01857_CH2', .99),
                Hit('CH3', start + 4, start + 8, 100, 1e-20, 'P01857_CH3', .99)]
        scanner = SimpleNamespace(scan=lambda _: [hits, hits, hits], eu_references={})

        def maps(queries: list[tuple[str, str]]) -> list[dict]:
            return [dict(variable_numbering=[dict(scheme='IMGT', residues=[dict(position=pos, observed=aa, insertion='')
                    for pos, aa in zip((42, 49, 50, 52), seq)])]) for _, seq in queries]

        with patch(f'{__package__}.recognize.number_variable_domains', side_effect=maps) as run:
            result, = annotate_chains(chains, scanner)
        run.assert_called_once_with([('VH', 'FERG'), ('VH', 'FARG'), ('VH', 'FAVG')])
        self.assertEqual([[d['type'] for d in chain['domains']] for chain in result['chains']],
                         [['VHH', 'H', 'CH2', 'CH3']] * 2 + [['VH', 'H', 'CH2', 'CH3']])
        self.assertEqual(result['domain_annotations'][0]['domain_type'], 'VHH')
        self.assertIn('variable_numbering', result['domain_annotations'][0])

    def test_complementary_fc_signatures_support_reverse_cysteine_sites(self) -> None:
        for first, second, roles, label in (
            ([], [], ('KIH-knob', 'KIH-hole'), 'KiH'),
            (['E356K', 'D399K'], ['K392D', 'K409D'], ('', ''), 'DD-KK'),
            (['D356K'], ['K439E'], ('', ''), 'ART-Ig'),
        ):
            with self.subTest(design=label):
                chains = []
                for i, (role, changes, eu) in enumerate(zip(roles, (first, second), (349, 354))):
                    name = str(i)
                    evidence = dict(substitutions=[dict(name=change) for change in changes],
                                    residues=[dict(eu=eu, observed='C', chain_position=2)])
                    if role:
                        evidence['pairing_role'] = role
                    domains = [dict(id=i*2+1, type='CH2', confidence='high', start=1, end=1),
                               dict(id=i*2+2, type='CH3', confidence='high', start=2, end=2, eu=evidence)]
                    chains.append(dict(name=name, domains=domains))
                pairs = infer_fc_pairs(chains)
                self.assertEqual(len(pairs), 1)
                bonds = resolve_disulfides({'0': 'AC', '1': 'AC'}, {c['name']: c for c in chains},
                                            {2: 'C', 4: 'C'}, {}, pairs, {}, {}, [])
                bond, = bonds
                self.assertEqual(bond['evidence'], 'predicted')
                self.assertIn(f'Complementary {label}', bond['source'])
                self.assertIn('Cys349 / Cys354', bond['source'])

    def test_context_keeps_hallmark_positive_fab_and_scfv_as_vh(self) -> None:
        scanner = SimpleNamespace(eu_references={})
        numbering = dict(variable_numbering=[dict(scheme='IMGT', residues=[
            dict(position=site, observed=aa, insertion='') for site, aa in zip((42, 49, 50, 52), 'FERG')])])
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
                if spacer:
                    self.assertRegex(result['abml'], r'VH\.a\(1:3\)-L.*-VL\.a\(3:1\)')

    def test_morrison_linkers_remain_separate_from_ch3_and_variable_domains(self) -> None:
        for linker in ('GSTSGSGKPGSGEGSTKG', 'GGGGSGGGGSGGGGS'):
            with self.subTest(linker=linker):
                fasta = f'>fusion\nQPRE{linker}ACDE'
                start = 4 + len(linker)
                hits = [Hit('CH3', 0, 4, 100, 1e-20, 'P01857_CH3', 1),
                        Hit('VH', start, start + 4, 100, 1e-20, 'human_H', 1)]
                result, = annotate(read_chains(fasta, 'fasta'), [hits])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['CH3', 'L', 'VH'])
                self.assertIn(f'ASEQ(2)={linker};', result['abml'])

    def test_scfab_requires_a_long_linker(self) -> None:
        for length in (15, 29, 30, 32):
            with self.subTest(length=length):
                linker = ('GGGGS' * 7)[:length]
                sequence = f'AAAAWWWW{linker}FFFFYYYY'
                start = 8 + length
                hits = [Hit(kind, offset, offset + 4, 100, 1e-20, kind, 1)
                        for kind, offset in [('VH', 0), ('CH1', 4), ('VL', start), ('CL', start + 4)]]
                result, = annotate(read_chains(f'>scFab\n{sequence}', 'fasta'), [hits])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['VH', 'CH1', 'L', 'VL', 'CL'])
                self.assertEqual('(2:5)' in result['abml'], length >= 30)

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
                    self.assertEqual(len([note for note in result['pending'] if 'CL record is shared' in note]), 2)
                    self.assertEqual(len(result['common_light_pair_candidates']), 1)
                else:
                    bond, = light_bonds
                    self.assertEqual(bond['right']['chainPosition'], len(cl) + 3)

    def test_cfae_and_art_ig_require_their_complementary_roles(self) -> None:
        for accession, signatures, design in (
            ('P01857', ('F405L', 'K409R'), 'cfae'), ('Y14737', ('F405L', 'K409R'), 'cfae'),
            ('P01861', ('F405L', 'R409K'), 'cfae'), ('P01857', ('D356K', 'K439E'), 'artig'),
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
                for symmetric in (False, True):
                    left = sequences[int(symmetric)]
                    fasta = f'>left\n{left}\n>right\n{sequences[1]}'
                    result, = annotate(read_chains(fasta, 'fasta'), [hits, hits], refs)
                    eus = [chain['domains'][-1]['eu'] for chain in result['chains']]
                    if symmetric:
                        self.assertEqual(result['fc_pair_candidates'], [])
                        if design == 'artig':
                            self.assertEqual([eu['presets'] for eu in eus], [[], []])
                            self.assertTrue(all(eu['substitutions'][0]['name'] == 'K439E' for eu in eus))
                    else:
                        pair, = result['fc_pair_candidates']
                        self.assertEqual(pair['evidence'], f'complementary_{design}_eu_signatures')
                        roles = [f'cFAE-{site}' for site in signatures] if design == 'cfae' else ['ARTIG-pos', 'ARTIG-neg']
                        self.assertEqual([eu['presets'] for eu in eus], [[role] for role in roles])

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
        near = Hit('VHH', 0, 4, 33, 1e-9, 'test-alternative', 0.80)
        constant = Hit('CH1', 8, 12, 28, 1e-4, 'test-constant', 0.65)
        result = annotate(chains, [[near, constant, hit], [hit]])
        molecule = result[0]
        self.assertEqual(molecule['abml'], 'VH.a(1)-L(2)[LENGTH:4]-CH1(3)|VH.a(4)\nASEQ(1)=ACDE;\nASEQ(2)=GGGS;\nASEQ(3)=HIKL;\nASEQ(4)=ACDE;')
        self.assertIn('Overlapping possible VHH', ' '.join(molecule['pending']))
        self.assertIn('not inferred', ' '.join(molecule['pending']))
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
                                  ('CL', 'P0CG04_CL', 'GQPKANPTVTLF')]:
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
                        self.assertIn(f"[NOTE:@MultiAb:junction=observed:v1:{op}:{prefix[0] if skip else '-'}:S]", result['abml'])
                        self.assertEqual(result['abml'].splitlines()[1:], [f'ASEQ(1)={left};', f'ASEQ(2)={right};'])

    def test_crossed_seam_emits_one_linker_for_scan_gaps_or_absorbed_residues(self) -> None:
        variable, constant = 'FGQGTKVEIK', 'ASTKGPSVFPLA'
        cut = len(variable)
        partner = [Hit('VH', 0, 4, 50, 1e-20, 'vh', 1), Hit('CL', 4, 8, 50, 1e-20, 'cl', 1)]
        for operation, replaced in [('insert', 0), ('substitute', 1)]:
            observed = variable + 'S' + constant[replaced:]
            for v_end, c_start in [(cut, cut + 1), (cut + 1, cut + 1), (cut, cut)]:
                with self.subTest(operation=operation, v_end=v_end, c_start=c_start):
                    chains = read_chains(f'>fd\n{observed}\n>partner\nACDEFGHI', 'fasta')
                    short = [Hit('VL', 0, v_end, 50, 1e-20, 'human_K', .95, (0, cut + 1)),
                             Hit('CH1', c_start, len(observed), 50, 1e-20, 'P01857_CH1', .95,
                                 (cut, len(observed)), (replaced if c_start > cut else 0, len(constant)))]
                    result, = annotate(chains, [short, partner])
                    vl, linker, ch1 = result['chains'][0]['domains']
                    self.assertEqual((vl['end'], linker['type'], linker['start'], linker['end'], ch1['start']),
                                     (cut, 'L', cut + 1, cut + 1, cut + 2))
                    self.assertEqual(ch1['junction_observation']['reference_position'], 118 if replaced else None)
                    self.assertIn(f"[NOTE:@MultiAb:junction=observed:v2:{operation}:{'A' if replaced else '-'}:S]", result['abml'])
                    self.assertIn(f"ASEQ({linker['id']})=S;", result['abml'])
                    self.assertIn(f"ASEQ({ch1['id']})={constant[replaced:]};", result['abml'])
                    standalone, = annotate(chains[:1], [short])
                    self.assertNotIn('observed:v2', standalone['abml'])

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
                self.assertEqual(result['abml'].splitlines()[1:], [f'ASEQ(1)={left};', f'ASEQ(2)={prefix};'])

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
                self.assertNotIn('@MultiAb:junction', result['abml'])
                self.assertIn(f'ASEQ(2)={gap};', result['abml'])
                self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['VH', 'X', 'CH1'])

    def test_n_terminal_fusion_hinge_requires_contiguous_fc_and_reference_suffix(self) -> None:
        receptor = 'MKTAVDLQKNSATVQVAGHSTVEK'
        for upstream, hinge, profile, model_start, ch3_gap, expected in (
            (receptor, 'DKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            (receptor, 'EPKSCDKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            (receptor, 'ESKYGPPCPSCPA', 'P01861_CH2', 0, 0, True),
            (receptor, 'ESKYGPPCPPCPA', 'P01861_CH2', 0, 0, True),
            (receptor, 'DKTHTCAPCPA', 'P01857_CH2', 0, 0, False),
            (receptor, 'DKTHTCPPCPA', 'P01861_CH2', 0, 0, False),
            (receptor, 'DKTHTCPPCPA', 'P01857_CH2', 1, 0, False),
            (receptor, 'DKTHTCPPCPA', 'P01857_CH2', 0, 1, False),
            ('', 'DKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            ('', 'EPKSCDKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
            ('', 'EPKSSDKTHTCPPCPA', 'P01857_CH2', 0, 0, True),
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
                    self.assertIn(f'ASEQ({1 + offset})={hinge};', result['abml'])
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
                    self.assertEqual(result['abml'].splitlines()[1:], [f'ASEQ(1)={tail};', f'ASEQ(2)={prefix};'])
                    self.assertNotIn('@MultiAb:junction', result['abml'])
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
                self.assertEqual(region.get('candidate'), dict(type='H', evidence='igg_hinge_prefix') if expected else None)
                self.assertIn(f'ASEQ(3)={tail};', result['abml'])

    def test_fab_pair_candidates_require_unique_complementary_chains(self):
        chains = read_chains('>a\nACDEFGHI\n>b\nACDEFGHI\n>c\nACDEFGHI\n>d\nACDEFGHI', 'fasta')
        scans = [[Hit(variable, 0, 4, 50, 1e-20, 'variable', 0.95),
                  Hit(constant, 4, 8, 50, 1e-20, 'constant', 0.95)]
                 for variable, constant in (('VH', 'CH1'), ('VL', 'CL'), ('VH', 'CL'), ('VL', 'CH1'))]
        result, = annotate(chains, scans)
        self.assertEqual(result['fab_pair_candidates'], [
            dict(heavy='a', light='b', confidence='tentative', evidence='conventional_fab_modules'),
            dict(heavy='c', light='d', confidence='tentative', evidence='crossed_fab_modules'),
        ])
        competing, = read_chains('>extra\nACDEFGHI', 'fasta')
        weak_competitor = [Hit('VL', 0, 4, 30, 1e-5, 'weak-variable', 0.95), scans[1][1]]
        result, = annotate([*chains, competing], [*scans, weak_competitor])
        self.assertEqual([pair['light'] for pair in result['fab_pair_candidates']], ['d'])
        self.assertEqual(result['abml'].splitlines()[0],
                         'VH.a(1)-CH1(2)|VL.b(3)-CL(4)|VH.c(5:7)-CL(6:8)|VL.c(7:5)-CH1(8:6)|VL.b(9)-CL(10)')
        self.assertIn('Remaining chain pairing is not inferred from the profile hits.', result['pending'])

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

    def test_fc_uses_unique_complementary_unambiguous_presets(self):
        def fc(name, role, alternate=None):
            ch2 = dict(type='CH2', confidence='high')
            eu = dict(alternate_reference=alternate, pairing_role=role)
            ch3 = dict(type='CH3', confidence='high', eu=eu)
            return dict(name=name, domains=[ch2, ch3])

        knob, hole = fc('a', 'KIH-knob'), fc('b', 'KIH-hole')
        self.assertEqual(infer_fc_pairs([knob, hole]), [
            dict(knob='a', hole='b', confidence='tentative', evidence='complementary_kih_eu_signatures'),
        ])
        self.assertEqual(infer_fc_pairs([knob, hole, fc('c', 'KIH-hole')]), [])
        self.assertEqual(infer_fc_pairs([knob, fc('b', None, 'alternate')]), [])
        self.assertEqual(len(infer_fc_pairs([knob, fc('b', 'KIH-hole', 'alternate')])), 1)
        self.assertEqual(infer_fc_pairs([knob, fc('b', 'RF')]), [])
        left, right = fc('left', 'cFAE-F405L'), fc('right', 'cFAE-K409R')
        self.assertEqual(infer_fc_pairs([left, right]), [
            dict(chains=['left', 'right'], confidence='tentative', evidence='complementary_cfae_eu_signatures'),
        ])
        self.assertEqual(infer_fc_pairs([left, right, fc('extra', 'cFAE-K409R')]), [])

    def test_reference_supported_ch2_extension_resolves_engineered_hinge(self):
        seq = 'ACDEESKYGPPCPPCPAPPVFGHI'
        chains = read_chains(f'>heavy\n{seq}', 'fasta')
        ch1 = Hit('CH1', 0, 4, 100, 1e-20, 'P01861_CH1', 1)
        ch2 = Hit('CH2', 20, 24, 100, 1e-20, 'P01861_CH2', .95, model_span=(4, 8))
        alternate = Hit('CH2', 16, 24, 96, 1e-20, 'P01859_CH2', 1, model_span=(0, 8))
        references = {ch2.profile: 'ACDEFGHI'}
        for hits, expected in (([ch1, ch2, alternate], 'H'), ([ch1, ch2], 'X')):
            with self.subTest(expected=expected):
                result, = annotate(chains, [hits], references)
                regions = result['chains'][0]['domains']
                self.assertEqual([d['type'] for d in regions], ['CH1', expected, 'CH2'])
                self.assertEqual(regions[1]['end'], 16 if expected == 'H' else 20)
                if expected == 'H':
                    self.assertEqual(regions[1]['eu']['residues'][0], dict(chain_position=5, eu=216, reference='E', observed='E'))
                    self.assertEqual(regions[1]['eu']['residues'][-1], dict(chain_position=16, eu=230, reference='P', observed='P'))
                    self.assertEqual(regions[1]['eu']['presets'], ['S228P'])
                    self.assertEqual(regions[1]['eu']['substitutions'][0]['eu'], 228)
                eu = regions[2]['eu']
                self.assertEqual(eu['residues'][0]['chain_position'], 21)
                self.assertEqual(eu['unnumbered'], 4 if expected == 'H' else 0)

    def test_common_light_requires_two_distinct_heavy_arms_and_one_light(self):
        chains = read_chains('>a\nACDEFGHI\n>b\nFGDEFGHI\n>c\nACDE', 'fasta')
        heavy = [Hit(kind, start, start + 2, 50, 1e-20, kind, 1)
                 for start, kind in zip(range(0, 8, 2), ('VH', 'CH1', 'CH2', 'CH3'))]
        light = [Hit('VL', 0, 2, 50, 1e-20, 'VL', 1), Hit('CL', 2, 4, 50, 1e-20, 'CL', 1)]
        predicted = annotate(chains, [heavy, heavy, light])
        self.assertEqual(predicted[0]['common_light_pair_candidates'], [
            dict(heavy=['a', 'b'], light='c', confidence='tentative',
                 evidence='two_distinct_igg_arms_single_conventional_light'),
        ])
        self.assertEqual(predicted[0]['abml'].splitlines()[0],
                         'VH.a(1:9)-CH1(2:10)-CH2(3)-CH3(4)|VH.b(5:9)-CH1(6:10)-CH2(7)-CH3(8)|VL(9:1,5)-CL(10:2,6)')
        labels = {chains[0].molecule: {'common_light_pairs': [['b', 'c'], ['a', 'c']]}}
        self.assertEqual(score_annotations(labels, chains, {}, predicted)['common_light_pairs']['matched'], 2)
        same_vh = read_chains('>a\nACDEFGHI\n>b\nACKLFGHI\n>c\nACDE', 'fasta')
        self.assertEqual(annotate(same_vh, [heavy, heavy, light])[0]['common_light_pair_candidates'], [])
        extra, = read_chains('>d\nFGHI', 'fasta')
        self.assertEqual(annotate([*chains, extra], [heavy, heavy, light, light])[0]['common_light_pair_candidates'], [])

    def test_common_light_and_fab_evidence_for_one_arm_are_written_once(self):
        chains = read_chains('>a\nACDEESKYGPPCPPCPAFGHIKL\n>b\nFGDEWWWWWWWWWWWWWFGHIKL\n>c\nACDE', 'fasta')
        heavy = [Hit('VH', 0, 2, 50, 1e-20, 'VH', 1), Hit('CH1', 2, 4, 50, 1e-20, 'CH1', 1),
                 Hit('CH2', 17, 20, 50, 1e-20, 'CH2', 1), Hit('CH3', 20, 23, 50, 1e-20, 'CH3', 1)]
        light = [Hit('VL', 0, 2, 50, 1e-20, 'VL', 1), Hit('CL', 2, 4, 50, 1e-20, 'CL', 1)]
        result, = annotate(chains, [heavy, heavy, light])
        self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['VH', 'CH1', 'H', 'CH2', 'CH3'])
        self.assertEqual([d['type'] for d in result['chains'][1]['domains']], ['VH', 'CH1', 'X', 'CH2', 'CH3'])
        self.assertEqual(result['fab_pair_candidates'][0]['heavy'], 'a')
        self.assertEqual(result['abml'].splitlines()[0],
                         'VH.a(1:11)-CH1(2:12)-H(3)[LENGTH:13]-CH2(4)-CH3(5)|VH.b(6:11)-CH1(7:12)-X(8)[LENGTH:13]-CH2(9)-CH3(10)|VL(11:1,6)-CL(12:2,7)')

    def test_scfv_linker_lengths_distinguish_bite_and_diabody_from_ambiguous_pairs(self) -> None:
        variable = ('ACDE', 'FGHI', 'KLMN', 'PQRS')
        for linkers, expected in (
            (('GGGGS',), {}),
            (('GGGS' * 3, 'GGGGS', 'GGGGS' * 3), {1: [3], 3: [1], 5: [7], 7: [5]}),
            (('GGGGS' * 3,) * 3, {}),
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
        self.assertEqual(molecule['abml'], f"VL'1.a(1)[LENGTH:40]-VH.b(2)-VL'2.a(1)[LENGTH:60]\n"
                                          f'ASEQ(1)={left}{right};\nASEQ(2)={middle};')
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
        self.assertEqual(result['boundaries'], dict(scored=1, skipped_domain_order=2, exact=0,
                                                    mean_absolute_start_error=0, mean_absolute_end_error=1))
        self.assertEqual(result['fab_pairs'], dict(molecules=1, expected=1, candidates=1, matched=1))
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
            (igg4.replace('CP', 'AP'), 'CH1', 'CH2', 'X'),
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
                self.assertIn(f'ASEQ(2)={gap};', molecule['abml'])
                self.assertIn(f'heavy: unassigned residues {end + 5}–{end + 5}.', molecule['pending'])
                if expected == 'H':
                    self.assertEqual(domains[1]['confidence'], 'tentative')
                    self.assertIn(f'heavy: tentative IgG hinge at residues 5–{end}.', molecule['pending'])

    def test_fd_terminal_hinge_fragment_requires_a_reference_prefix(self):
        for tail, expected in (('EPKSCDKTH', 'H'), ('EPKSCDKTHTCAA', 'H'), ('EPKSCDK', 'H'), ('EPKSC', 'H'), ('EPKSCD', 'H'), ('EPKSS', 'X'),
                               ('EPKSCDKTHTCAAAAA', 'X'), ('AAAAAAAAA', 'X')):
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
                self.assertTrue(result['abml'].replace('\n', '').count('ASEQ') == len(expected))

    def test_short_serine_linker_requires_a_tethered_fab_and_complete_ch1_start(self):
        chains = read_chains('>tandem\nACDEFGHIEPKSCDGGGSVWKLSSNPQR', 'fasta')
        upstream = [Hit('VH', 0, 4, 50, 1e-20, 'vh', 0.95),
                    Hit('CH1', 4, 8, 50, 1e-20, 'P01857_CH1', 0.95),
                    Hit('VL', 18, 22, 50, 1e-20, 'vl', 0.95, (18, 23))]
        for model_start, expected, start in ((0, 'L', 23), (1, 'X', 24)):
            with self.subTest(model_start=model_start):
                constant = Hit('CH1', 24, 28, 50, 1e-20, 'P01857_CH1', 0.95, (24, 28), (model_start, 10))
                result, = annotate(chains, [[*upstream, constant]])
                domains = result['chains'][0]['domains']
                self.assertEqual([d['type'] for d in domains], ['VH', 'CH1', 'H', 'L', 'VL', expected, 'CH1'])
                self.assertEqual((domains[-2]['start'], domains[-2]['end']), (start, 24))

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

    def test_envelope_supported_n_terminal_residue_joins_the_first_variable_domain(self):
        for start, envelope, joins in ((1, (0, 5), True), (2, (0, 6), True), (1, (1, 5), False), (3, (0, 7), False)):
            with self.subTest(start=start, envelope=envelope):
                chain = read_chains('>light\nAACDEFGHI', 'fasta')
                hit = Hit('VL', start, start + 4, 50, 1e-20, 'variable', 0.95, envelope)
                result, = annotate(chain, [[hit]])
                first = result['chains'][0]['domains'][0]
                self.assertEqual((first['type'], first['start']) == ('VL', 1), joins)
                if not joins:
                    self.assertEqual(first['type'], 'X')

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
                    extension = dict(start=len(aligned) + 1, end=len(sequence), confidence='tentative')
                    self.assertEqual(domains[0]['terminal_extension'], extension)
                    self.assertIn(f'ASEQ(1)={sequence};', molecule['abml'])
                    self.assertTrue(any('tentative CH3 terminal extension' in note for note in molecule['pending']))
                else:
                    self.assertNotIn('terminal_extension', domains[0])
                    self.assertIn(f'ASEQ(1)={aligned};', molecule['abml'])

    def test_ch3_eu_tail_uses_verified_anchor_for_terminal_and_fused_domains(self) -> None:
        profile = 'P01857_CH3'
        reference = ('QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
                     'GNVFSCSVMHEALHNHYTQKSLSLSP')
        hit = Hit('CH3', 0, len(reference), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
        payload = 'ACDEFGHIKLMNPQRSTVWY' * 5
        for suffix, fused, expected, changes in (
            ('GK', False, [445, 446, 447], []),
            ('G', False, [443, 444, 445, 446], ['K447del']),
            ('GR', False, [445, 446, 447], ['K447R']),
            ('GK', True, [445, 446, 447], []),
            ('G', True, [443, 444, 445, 446], ['K447del']),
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
                end_sites = eu['residues'][-len(expected):]
                self.assertEqual([site['eu'] for site in end_sites], expected)
                self.assertEqual(end_sites[-1]['domain_position'], region['end'])
                self.assertEqual(eu['unnumbered'], 0)
                if 'GGGGS' in suffix:
                    linker = result['chains'][0]['domains'][1]
                    self.assertEqual(linker['type'], 'L')
                    self.assertEqual(sequence[linker['start'] - 1:linker['end']], 'GGGGSGGGGSG')
                self.assertEqual([change['name'] for change in eu['deletions'] + eu['substitutions']], changes)
                deleted = 'K447del' in changes
                self.assertEqual('K447del' in eu['presets'], deleted)
                self.assertEqual('CH3*(1)[MOD:OTHER, NOTE:K447del; @MultiAb:flag]' in result['abml'], deleted)

    def test_ch3_tail_without_numbered_eu_445_does_not_report_deletion(self) -> None:
        profile = 'P01857_CH3'
        reference = ('QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQ'
                     'GNVFSCSVMHEALHNHYTQKSLSLSP')
        aligned = len(reference) - 1
        hit = Hit('CH3', 0, aligned, 100, 1e-30, profile, 1, model_span=(0, aligned))
        result, = annotate(read_chains(f'>heavy\n{reference}G', 'fasta'), [[hit]], {profile: reference})
        eu = result['domain_annotations'][0]['eu']
        self.assertEqual(eu['residues'][-1]['eu'], 444)
        self.assertEqual(eu['unnumbered'], 2)
        self.assertEqual(eu['deletions'], [])
        self.assertNotIn('K447del', result['abml'])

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
                records = dict(line.removesuffix(';').split('=') for line in result['abml'].splitlines()[1:])
                combined = records[f"ASEQ({left['id']})"]
                self.assertEqual(combined, query[:98] + query[234:250])
                self.assertEqual(combined[:98] + records[f"ASEQ({insertion['id']})"] + combined[98:]
                                 + ''.join(records[f"ASEQ({d['id']})"] for d in domains[3:]), query)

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
            self.assertIn(f'ASEQ(1)={outer};', result['abml'])


if __name__ == '__main__':
    unittest.main()
