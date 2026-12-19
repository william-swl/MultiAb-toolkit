import csv
import re
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock, patch

from . import recognize
from .domain_annotations import aseq_sha256
from .recognize import Chain, Hit, annotate, read_chains

# Profile boundaries captured for the public sequence fixture.
SCANS = (
    (('VH', 0, 129, 'human_H'), ('CL', 129, 236, 'P01834_CL'), ('CH2', 247, 357, 'P01857_CH2'), ('CH3', 357, 463, 'P01857_CH3')),
    (('VH', 0, 123, 'human_H'), ('CH1', 123, 221, 'P01857_CH1'), ('CH2', 237, 347, 'P01857_CH2'), ('CH3', 347, 453, 'P01857_CH3')),
    (('VL', 0, 109, 'human_L'), ('CH1', 110, 208, 'P01857_CH1')),
    (('VL', 0, 107, 'human_K'), ('CL', 107, 214, 'P01834_CL')),
)


def reference_request(*, altered: bool = False) -> tuple[list[Chain], list[list[Hit]]]:
    path = Path(__file__).parent / 'acceptance' / 'patent-holdout-truth.csv'
    with path.open(newline='', encoding='utf8') as file:
        rows = [row for row in csv.DictReader(file) if row['ID'] == 'faricimab']
    inputs = {int(row['SEQ ID NO']): row['Sequence'] for row in rows}
    if altered:
        inputs[3] = 'A' + inputs[3][1:]
    order = (4, 3, 2, 1)
    fasta = '\n'.join(f'>reference-{index}\n{inputs[index]}' for index in order)
    scans = [[Hit(kind, start, end, 50, 1e-20, profile, .95) for kind, start, end, profile in SCANS[index - 1]]
             for index in order]
    return read_chains(fasta, 'fasta'), scans


def bond_sites(result: dict) -> dict[frozenset[tuple[str, int]], str]:
    return {frozenset((bond[side]['chain'], bond[side]['chainPosition']) for side in ('left', 'right')): bond['evidence']
            for bond in result.get('structure_annotations', {}).get('disulfides', ())}


class CrossMabReferenceTests(unittest.TestCase):
    def assert_residue_coverage(self, chains: list[Chain], result: dict) -> None:
        self.assertNotIn('ASEQ(', result['abml'])
        sequences = result['domain_sequences']
        chains_text = result['abml'].split('|')
        for sequence, text, chain in zip(chains, chains_text, result['chains']):
            self.assertEqual(''.join(sequences[index] for index in re.findall(r'\((\d+)', text)), sequence.sequence)
            regions = sorted(chain['domains'] + chain.get('fragments', []), key=lambda region: region['start'])
            self.assertEqual(list(range(1, len(sequence.sequence) + 1)),
                             [position for region in regions for position in range(region['start'], region['end'] + 1)])
        for bond in result.get('structure_annotations', {}).get('disulfides', ()):
            for side in ('left', 'right'):
                end = bond[side]
                self.assertEqual(end['sequence'], sequences[str(end['domainId'])])
                self.assertEqual(end['sequence'][end['position'] - 1], 'C')
                self.assertEqual(next(c.sequence for c in chains if c.name == end['chain'])[end['chainPosition'] - 1], 'C')

    # docs/antibody-engineering-qa.md#fc-配对和工程编辑
    def test_local_evidence_preserves_each_residue_and_supported_bonds(self) -> None:
        chains, scans = reference_request()
        result, = annotate(chains, scans)
        annotations = result['structure_annotations']
        self.assertEqual(annotations['version'], 1)
        crossed, = annotations['arms']
        self.assertEqual((crossed['longName'], crossed['shortName'], crossed['upper'], crossed['eu'], crossed['bond']),
                         ('reference-1', 'reference-3', 'EPKSC', 220, 'unknown'))
        short = next(chain for chain in result['chains'] if chain['name'] == crossed['shortName'])
        self.assertEqual([(item['type'], item['start'], item['end']) for item in short['domains']],
                         [('VL', 1, 108), ('L', 109, 110), ('CH1', 111, 208)])
        self.assertEqual([(part['start'], part['end']) for part in short['fragments']], [(209, 213)])
        self.assertIn({'placement': 'linker', 'operation': 'insert', 'reference': '', 'observed': 'SS'},
                                  [record.get('observedJunction') for record in result['domain_metadata'].values()])
        self.assertEqual(bond_sites(result), {
            frozenset((('reference-3', 213), ('reference-1', 236))): 'predicted',
            frozenset((('reference-2', 226), ('reference-4', 214))): 'canonical',
            frozenset((('reference-2', 232), ('reference-1', 242))): 'canonical',
            frozenset((('reference-2', 235), ('reference-1', 245))): 'canonical',
        })  # No CH3 EU reference mapping was submitted.
        tails = [domain['id'] for chain in result['chains'] for domain in chain['domains'] if domain['type'] == 'CH3']
        for first, second in (tails, tails[::-1]):
            self.assertIn(f'CH3({first}:{second})', result['abml'])
            self.assertNotIn(f'CH3({first}:{second})' + '{', result['abml'])
        self.assert_residue_coverage(chains, result)

    def test_remote_substitution_renaming_and_order_do_not_change_local_evidence(self) -> None:
        chains, scans = reference_request(altered=True)
        renamed = [replace(chain, name=f'specimen-{chain.name[-1]}') for chain in reversed(chains)]
        result, = annotate(renamed, scans[::-1])
        arm, = result['structure_annotations']['arms']
        self.assertEqual((arm['longName'], arm['shortName'], arm['upper']), ('specimen-1', 'specimen-3', 'EPKSC'))
        self.assertEqual(bond_sites(result)[frozenset((('specimen-1', 236), ('specimen-3', 213)))], 'predicted')
        self.assert_residue_coverage(renamed, result)

    def test_standalone_crossed_light_chain_ends_at_lambda_fr4(self) -> None:
        chains, scans = reference_request()
        short = chains[1]
        # HMMER aligns VL through residue 108 and includes the first linker S in its envelope.
        vl = replace(scans[1][0], end=108, envelope=(0, 109), model_span=(0, 127))
        ch1 = replace(scans[1][1], envelope=(110, 208), model_span=(0, 98))
        ch1_sequence = short.sequence[ch1.start:ch1.end]
        result, = annotate([short], [[vl, ch1]], {ch1.profile: ch1_sequence})
        domains = result['chains'][0]['domains']
        self.assertEqual([(d['type'], d['start'], d['end']) for d in domains],
                         [('VL', 1, 108), ('L', 109, 110), ('CH1', 111, 208), ('X', 209, 213)])
        self.assertEqual(result['domain_sequences'][str(domains[1]['id'])], 'SS')
        self.assertEqual(domains[2]['junction_observation']['variable_flank'], 'FGGGTKLTVL')
        self.assertEqual([(site['eu'], site['chain_position']) for site in domains[2]['eu']['residues']],
                         list(zip(range(118, 216), range(111, 209))))
        self.assertEqual(result['fab_pair_candidates'], [])
        self.assertNotIn('structure_annotations', result)
        self.assertEqual(bond_sites(result), {})
        self.assert_residue_coverage([short], result)

    def test_ch1_fragment_without_vl_leaves_both_leading_serines_unassigned(self) -> None:
        chains, scans = reference_request()
        ch1 = scans[1][1]
        offset = ch1.start - 2
        fragment = replace(chains[1], sequence=chains[1].sequence[offset:])
        fragment_hit = replace(ch1, start=2, end=ch1.end - offset, model_span=(0, 98))
        result, = annotate([fragment], [[fragment_hit]])
        first, ch1_domain, *_ = result['chains'][0]['domains']
        self.assertEqual((first['type'], first['start'], first['end']), ('X', 1, 2))
        self.assertEqual(result['domain_sequences'][str(first['id'])], 'SS')
        self.assertNotIn('junction_observation', ch1_domain)
        self.assert_residue_coverage([fragment], result)

    def test_competing_crossed_modules_keep_local_linkers_and_leave_pairing_unconfirmed(self) -> None:
        chains, scans = reference_request()
        chains.append(replace(chains[1], name='competitor'))
        scans.append(scans[1])
        result, = annotate(chains, scans)
        self.assertFalse(result['structure_annotations']['arms'])
        self.assertFalse(any(pair['evidence'] == 'crossed_fab_modules' for pair in result['fab_pair_candidates']))
        self.assertNotIn(frozenset((('reference-3', 213), ('reference-1', 236))), bond_sites(result))
        self.assertTrue(any('multiple complementary module assignments' in issue for issue in result['pending']))
        for chain in (result['chains'][1], result['chains'][-1]):
            self.assertNotIn('fragments', chain)
            self.assertEqual(chain['domains'][-1].get('candidate', {}).get('type'), 'H')
            self.assertEqual([domain['type'] for domain in chain['domains']], ['VL', 'L', 'CH1', 'X'])
            self.assertEqual(chain['domains'][2]['junction_observation']['position'], 109)
        self.assert_residue_coverage(chains, result)

    def test_missing_cysteine_does_not_invalidate_supported_boundary_or_other_bonds(self) -> None:
        chains, scans = reference_request()
        chains[1] = replace(chains[1], sequence=chains[1].sequence[:-1] + 'A')
        result, = annotate(chains, scans)
        arm, = result['structure_annotations']['arms']
        self.assertEqual((arm['upper'], arm['bond']), ('EPKSA', 'unknown'))
        self.assertEqual(len(bond_sites(result)), 3)
        self.assertTrue(any('Fab disulfide requires review' in issue for issue in result['pending']))
        self.assert_residue_coverage(chains, result)

    def test_replacement_seam_eu_mapping_starts_at_retained_reference_site(self) -> None:
        chains, scans = reference_request()
        sequence = chains[1].sequence
        ch1_reference = sequence[110:208]
        chains[1] = replace(chains[1], sequence=sequence[:110] + sequence[111:])
        # The CH1 hit absorbed the second linker S as its first aligned residue.
        scans[1][1] = replace(scans[1][1], start=109, end=207, model_span=(0, len(ch1_reference)))
        result, = annotate(chains, scans, {'P01857_CH1': ch1_reference})
        vl, linker, ch1 = result['chains'][1]['domains']
        self.assertEqual((vl['end'], linker['start'], linker['end'], ch1['start'], ch1['end']), (108, 109, 110, 111, 207))
        self.assertEqual(ch1['junction_observation']['reference_position'], 118)
        eu = next(d['eu'] for d in result['domain_annotations'] if d['domain_id'] == ch1['id'])
        first, last = eu['residues'][0], eu['residues'][-1]
        self.assertEqual((first['eu'], first['domain_position'], first['chain_position']), (119, 1, 111))
        self.assertEqual((last['chain_position'], last['eu'], last['observed']), (212, 220, 'C'))
        self.assertEqual(eu['unnumbered'], 0)
        self.assertEqual(eu['aseq_sha256'], aseq_sha256(ch1_reference[1:] + 'EPKSC'))
        self.assert_residue_coverage(chains, result)

    def test_rem_charge_seam_with_six_residue_upper_hinge_keeps_cys220(self) -> None:
        chains, scans = reference_request()
        short, long = chains[1], chains[3]
        ch1_reference = short.sequence[110:208]
        self.assertTrue(ch1_reference.endswith('KKV'))
        chains[1] = replace(short, sequence=short.sequence[:205] + 'ERVEPKSCD')
        chains[3] = replace(long, sequence=long.sequence[:236] + long.sequence[237:])
        scans[1][1] = replace(scans[1][1], model_span=(0, len(ch1_reference)))
        scans[3][2:] = [replace(hit, start=hit.start - 1, end=hit.end - 1) for hit in scans[3][2:]]
        result, = annotate(chains, scans, {'P01857_CH1': ch1_reference})
        arm, = result['structure_annotations']['arms']
        self.assertEqual((arm['upper'], arm['eu']), ('EPKSCD', 220))
        self.assertEqual(bond_sites(result)[frozenset((('reference-3', 213), ('reference-1', 236)))], 'predicted')
        eu = next(record['eu'] for record in result['domain_annotations'] if record['domain_id'] == arm['ch1'])
        self.assertEqual([site['name'] for site in eu['substitutions']], ['K213E', 'K214R'])
        self.assertEqual([(site['eu'], site['observed']) for site in eu['residues'][-2:]], [(220, 'C'), (221, 'D')])
        self.assertEqual(eu['unnumbered'], 0)
        self.assert_residue_coverage(chains, result)

    def test_igg1_rem_ch1_profile_uses_the_igg1_upper_hinge_reference(self) -> None:
        chains, scans = reference_request()
        short, long = chains[1], chains[3]
        ch1_reference = short.sequence[110:208]
        chains[1] = replace(short, sequence=short.sequence[:205] + 'ERVEPKSCD')
        chains[3] = replace(long, sequence=long.sequence[:236] + long.sequence[237:])
        scans[1][1] = replace(scans[1][1], model_span=(0, len(ch1_reference)))
        scans[3][2:] = [replace(hit, start=hit.start - 1, end=hit.end - 1) for hit in scans[3][2:]]
        scans[1][1] = replace(scans[1][1], profile='Y14737_CH1')
        result, = annotate(chains, scans, {'Y14737_CH1': ch1_reference})
        arm, = result['structure_annotations']['arms']
        self.assertEqual((arm['upper'], arm['eu']), ('EPKSCD', 220))

    def test_whole_fab_swap_requires_complementary_hinge_boundaries(self) -> None:
        chains, scans = reference_request()
        short, long = chains[1], chains[3]
        ch1_reference = short.sequence[110:208]
        vl, vh = short.sequence[:109], long.sequence[:129]
        chains[3] = replace(long, sequence=vl + long.sequence[129:])
        scans[3] = [scans[1][0], *(replace(hit, start=hit.start - 20, end=hit.end - 20) for hit in scans[3][1:])]
        scans[1] = [Hit('VH', 0, len(vh), 50, 1e-20, 'human_H', .95),
                    replace(scans[1][1], start=len(vh), end=len(vh) + len(ch1_reference))]
        for tail, expected in (('DRVEPKSC', True), ('DRAEPKSC', False), ('DAVEPKSC', False)):
            with self.subTest(tail=tail):
                chains[1] = replace(short, sequence=vh + ch1_reference[:-3] + tail)
                result, = annotate(chains, scans, {'P01857_CH1': ch1_reference})
                arms = result['structure_annotations']['arms']
                if expected:
                    arm, = arms
                    self.assertEqual((arm['longName'], arm['shortName'], arm['upper']),
                                     (long.name, short.name, 'EPKSC'))
                    self.assertCountEqual([(pair['heavy'], pair['light'], pair['evidence'])
                                           for pair in result['fab_pair_candidates']],
                                          [(long.name, short.name, 'crossed_fab_swap_modules'),
                                           ('reference-2', 'reference-4', 'conventional_fab_modules')])
                    endpoint = frozenset(((short.name, len(chains[1].sequence)), (long.name, 216)))
                    self.assertEqual(bond_sites(result)[endpoint], 'predicted')
                else:
                    self.assertEqual(arms, [])
                    self.assertEqual(result['fab_pair_candidates'], [])
                self.assert_residue_coverage(chains, result)

    def test_igg4_transfer_never_assigns_a_c220_endpoint(self) -> None:
        from .crossmab import terminal_upper_hinge
        tail = 'KPSNTKVDKRV'
        hit = Hit('CH1', 0, len(tail), 50, 1e-20, 'P01861_CH1', .95, model_span=(0, len(tail)))
        for prefix in ('ESKYG', 'ESKYGP'):
            witness = ('P01861', 'ESKYGPPCPSCPA', len(prefix), 0)
            upper = terminal_upper_hinge(tail + prefix, hit, len(tail), witness, {hit.profile: tail})
            self.assertIsNotNone(upper)
            self.assertEqual((upper.sequence, upper.eu), (prefix, None))

    def test_non_igg1_seam_requires_matching_complete_local_reference(self) -> None:
        from .recognize import _intact_crossed_seam
        from types import SimpleNamespace
        for accession in ('P01859', 'P01860', 'P01861'):
            reference = 'KPSNTKVDKRV'
            hit = Hit('CH1', 0, 11, 50, 1e-20, accession + '_CH1', .95, model_span=(0, 11))
            short = (SimpleNamespace(sequence=reference), [hit], [(0, 11)])
            refs = {hit.profile: reference}
            self.assertTrue(_intact_crossed_seam((accession, '', 0, 0), short, 0, refs))
            self.assertFalse(_intact_crossed_seam(('P01857', '', 0, 0), short, 0, refs))
            self.assertFalse(_intact_crossed_seam((accession, '', 5, 0), short, 0, refs))

    def test_igg4_whole_fab_swap_requires_an_intact_hinge_and_terminal_ch1(self) -> None:
        chains, scans = reference_request()
        short, long = chains[1], chains[3]
        vl, vh = short.sequence[:109], long.sequence[:129]
        ch1 = ('ASTKGPSVFPLAPCSRSTSESTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLG'
               'TKTYTCNVDHKPSNTKVDKRV')
        cl = long.sequence[129:236]
        hinge = 'ESKYGPPCPSCPA'
        ch2 = long.sequence[247:357]
        ch3 = long.sequence[357:]
        scans[1] = [Hit('VH', 0, len(vh), 50, 1e-20, 'human_H', .95),
                    Hit('CH1', len(vh), len(vh + ch1), 50, 1e-20, 'P01861_CH1', .95, model_span=(0, len(ch1)))]
        for long_hinge, short_tail, expected in ((hinge, '', True), (hinge[5:], '', False), (hinge, 'AAAA', False),
                                                 (hinge[5:], hinge[:5], True), (hinge[6:], hinge[:6], True)):
            with self.subTest(hinge=long_hinge, terminal_tail=short_tail):
                chains[1] = replace(short, sequence=vh + ch1 + short_tail)
                chains[3] = replace(long, sequence=vl + cl + long_hinge + ch2 + ch3)
                ch2_start = len(vl + cl + long_hinge)
                ch3_start = ch2_start + len(ch2)
                scans[3] = [
                    Hit('VL', 0, len(vl), 50, 1e-20, 'human_L', .95),
                    Hit('CL', len(vl), len(vl + cl), 50, 1e-20, 'P01834_CL', .95),
                    Hit('CH2', ch2_start, ch3_start, 50, 1e-20, 'P01861_CH2', .95),
                    Hit('CH3', ch3_start, len(chains[3].sequence), 50, 1e-20, 'P01861_CH3', .95),
                ]
                result, = annotate(chains, scans, {'P01861_CH1': ch1})
                swaps = [pair for pair in result['fab_pair_candidates'] if pair['evidence'] == 'crossed_fab_swap_modules']
                self.assertEqual(len(swaps), int(expected))
                arms = result.get('structure_annotations', {}).get('arms', [])
                self.assertEqual([arm['upper'] for arm in arms], [short_tail] if short_tail and expected else [])
                if expected:
                    self.assertEqual((swaps[0]['heavy'], swaps[0]['light']), (long.name, short.name))
                    endpoint = frozenset(((short.name, len(vh) + 14), (long.name, len(vl + cl))))
                    self.assertIn(endpoint, bond_sites(result))
                self.assert_residue_coverage(chains, result)

    def test_unrecognized_tail_stays_unassigned(self) -> None:
        chains, scans = reference_request()
        chains[1] = replace(chains[1], sequence=chains[1].sequence[:-5] + 'AAAAA')
        result, = annotate(chains, scans)
        self.assertEqual([d['type'] for d in result['chains'][1]['domains']], ['VL', 'L', 'CH1', 'X'])
        self.assertNotIn('fragments', result['chains'][1])
        self.assertFalse(result['structure_annotations']['arms'])
        self.assert_residue_coverage(chains, result)


class IntrachainDisulfideTests(unittest.TestCase):
    def test_ds_scfv_annotation_round_trip_uses_exact_kabat_sites(self) -> None:
        heavy, light = 'A' * 43 + 'C' + 'A' * 66, 'A' * 99 + 'C' + 'A' * 10
        linker = 'GGGGS' * 3
        chains = read_chains(f'>chain\n{heavy}{linker}{light}', 'fasta')
        scanner = Mock(eu_references={})
        scanner.scan.return_value = [[Hit('VH', 0, len(heavy), 50, 1e-20, 'human_H', .95),
                                      Hit('VL', len(heavy + linker), len(chains[0].sequence), 50, 1e-20, 'human_K', .95)]]

        def maps(queries: list[tuple[str, str]], insertion: str) -> list[dict]:
            return [{
                'variable_numbering': [
                    {
                        'scheme': 'Kabat',
                        'residues': [
                            {
                                'domain_position': position,
                                'position': position,
                                'insertion': insertion if kind == 'VL' else '',
                                'observed': sequence[position - 1],
                            }
                        ],
                    }
                ]
            }
                    for kind, sequence in queries for position in [44 if kind == 'VH' else 100]]

        for insertion in ('', 'A'):
            with patch.object(recognize, 'number_variable_domains', side_effect=lambda queries, insertion=insertion: maps(queries, insertion)):
                molecule, = recognize.annotate_chains(chains, scanner)
            domains = molecule['chains'][0]['domains']
            self.assertEqual([domain['type'] for domain in domains], ['VH', 'L', 'VL'])
            if insertion:
                self.assertNotIn('structure_annotations', molecule)
                self.assertNotIn('{1}', molecule['abml'])
            else:
                bond, = molecule['structure_annotations']['disulfides']
                self.assertEqual((bond['left']['chain'], bond['right']['chain']), ('chain', 'chain'))
                self.assertEqual((bond['left']['position'], bond['right']['position']), (44, 100))
                self.assertEqual((bond['left']['chainPosition'], bond['right']['chainPosition']), (44, 225))
                self.assertEqual(bond['evidence'], 'predicted')
                self.assertEqual(molecule['abml'].splitlines()[0].count('{1}'), 2)


if __name__ == '__main__':
    unittest.main()
