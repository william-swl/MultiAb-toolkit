import hashlib
import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from .eu_numbering import PRESET_RULES, alignment_evidence, alignment_positions, eu_positions, read_eu_references
from .recognize import Chain, Hit, annotate


class EuNumberingTests(unittest.TestCase):
    def test_numbering_handles_subclass_boundaries_and_ighg2_gap(self):
        self.assertEqual(eu_positions('P01857', 'CH1', 98)[-1], 215)
        self.assertEqual(eu_positions('P01859', 'CH2', 110)[:5], [231, 232, 234, 235, 236])
        self.assertEqual(eu_positions('P01859', 'CH2', 110)[-1], 341)
        self.assertEqual(eu_positions('P01861', 'CH2', 109)[-1], 340)
        self.assertEqual(eu_positions('P01861', 'CH3', 105), list(range(341, 446)))

    def test_alignment_keeps_only_unambiguous_query_positions(self):
        self.assertEqual(alignment_positions('ACDE', 'ACFDE'), [0, 1, None, 2, 3])
        self.assertEqual(alignment_positions('ACDE', 'ACE'), [0, 1, 3])
        self.assertEqual(alignment_positions('CAAD', 'CAD'), [0, None, 3])

    def test_eu_deletions_require_internal_unambiguous_alignment(self):
        self.assertEqual(alignment_evidence('ACDEF', 'ACEF'), ([0, 1, 3, 4], [2]))
        self.assertEqual(alignment_evidence('ACDDEF', 'ACDEF'), ([0, 1, None, 4, 5], []))
        self.assertEqual(alignment_evidence('ACDEF', 'CDEF'), ([1, 2, 3, 4], []))

    def test_numbering_starts_at_hmm_slice_and_ignores_nondiagnostic_residues(self):
        reference = 'ACDEFGHIKLMNPQRSTVWY' * 5
        fragment = reference[3:-2]
        sequence = 'HH' + fragment[:30] + 'J' + fragment[31:] + 'HH'
        hit = Hit('CH2', 2, len(sequence) - 2, 100, 1e-30, 'P01857_CH2', 0.95, model_span=(3, len(reference) - 2))
        result, = annotate([Chain('m', 'test', sequence)], [[hit]], {hit.profile: reference})
        eu = result['chains'][0]['domains'][1]['eu']
        self.assertEqual(eu['residues'][0], {'chain_position': 3, 'eu': 235})
        self.assertEqual(eu['residues'][-1]['chain_position'], len(sequence) - 2)
        self.assertEqual(eu['substitutions'], [])
        self.assertEqual(eu['presets'], [])

    def test_all_supported_presets_require_complete_reference_relative_signatures(self):
        for kind, rules in PRESET_RULES.items():
            positions = eu_positions('P01857', kind, 110 if kind == 'CH2' else 104)
            for identifier, flag, term, signature in rules:
                with self.subTest(preset=identifier):
                    reference = list(('ACDEFGHIKLMNPQRSTVWY' * 6)[:len(positions)])
                    for name in signature:
                        reference[positions.index(int(name[1:-1]))] = name[0]
                    query = reference.copy()
                    for name in signature:
                        query[positions.index(int(name[1:-1]))] = name[-1]
                    profile = f'P01857_{kind}'
                    hit = Hit(kind, 0, len(query), 100, 1e-30, profile, 1, model_span=(0, len(reference)))
                    refs = {profile: ''.join(reference)}
                    result, = annotate([Chain('m', 'test', ''.join(query))], [[hit]], refs)
                    eu = result['chains'][0]['domains'][0]['eu']
                    self.assertEqual(eu['presets'], [identifier])
                    self.assertEqual({item['name'] for item in eu['substitutions']}, set(signature))
                    self.assertTrue(result['abml'].startswith(f'{kind}{flag}(1)['))
                    self.assertIn(f'NOTE:{identifier}; @MultiAb:flag', result['abml'])
                    if term:
                        self.assertIn(f'MOD:{term}', result['abml'])
                    weak, = annotate([Chain('m', 'test', ''.join(query))], [[replace(hit, evalue=1e-5)]], refs)
                    self.assertNotIn('eu', weak['chains'][0]['domains'][0])
                    query[positions.index(int(signature[-1][1:-1]))] = signature[-1][0]
                    partial, = annotate([Chain('m', 'test', ''.join(query))], [[hit]], refs)
                    self.assertNotIn(identifier, partial['chains'][0]['domains'][0]['eu']['presets'])

    def test_ambiguous_subclass_allows_only_consensus_kih_preset(self):
        positions = eu_positions('P01857', 'CH3', 104)
        reference = list(('ACDEFGHIKLMNPQRSTVWY' * 6)[:104])
        for position, residue in [(366, 'T'), (435, 'H'), (436, 'Y')]:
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
        other[positions.index(366)] = 'W'
        result, = annotate([Chain('m', 'test', ''.join(other))], [[hit, competing]], sources)
        eu = result['chains'][0]['domains'][0]['eu']
        self.assertEqual(eu['alternate_reference'], competing.profile)
        self.assertEqual(eu['presets'], ['KIH-knob'])
        self.assertIn('CH3>(1)', result['abml'])
        self.assertIn('EU reference ambiguous', ' '.join(result['pending']))

    def test_igg4_hinge_substitution_uses_eu_numbering(self):
        constant = ('ACDEFGHIKLMNPQRSTVWY' * 6)[:109]
        sequence = 'ACDEESKYGPPCPPCPA' + constant
        model = 'P01861_CH2'
        hits = [Hit('CH1', 0, 4, 50, 1e-20, 'left', 1),
                Hit('CH2', 17, len(sequence), 50, 1e-20, model, 1, model_span=(0, 109))]
        result, = annotate([Chain('m', 'test', sequence)], [hits], {model: constant})
        hinge = result['chains'][0]['domains'][1]
        self.assertEqual(hinge['type'], 'H')
        self.assertEqual([item['name'] for item in hinge['eu']['substitutions']], ['S228P'])
        self.assertEqual(hinge['eu']['presets'], ['S228P'])
        self.assertIn('[MOD:STABILIZATION, NOTE:S228P;', result['abml'])
        self.assertEqual(hinge['eu']['substitutions'][0]['chain_position'], 14)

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
                self.assertEqual(eu['residues'][0], dict(chain_position=chain_start, eu=eu_start))
                self.assertEqual(eu['residues'][-1], dict(chain_position=boundary, eu=231))
                self.assertEqual(eu['unnumbered'], unnumbered)
                self.assertEqual(eu['substitutions'], [])

    def test_reference_file_must_match_hmm_and_profile_types(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / 'mock.hmm'
            database.write_bytes(b'test model')
            path = database.with_suffix('.json')
            refs = {'P01857_CH1': 'A' * 98}
            path.write_text(json.dumps(dict(hmm_sha256=hashlib.sha256(database.read_bytes()).hexdigest(), references=refs)))
            self.assertEqual(read_eu_references(path, database, {'P01857_CH1': 'CH1'}), refs)
            with self.assertRaisesRegex(ValueError, 'Invalid EU reference profile'):
                read_eu_references(path, database, {'P01857_CH1': 'CH2'})
            database.write_bytes(b'wrong model')
            with self.assertRaisesRegex(ValueError, 'does not match'):
                read_eu_references(path, database, {'P01857_CH1': 'CH1'})
