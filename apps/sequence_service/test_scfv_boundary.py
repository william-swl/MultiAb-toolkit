"""Regression tests for the isolated C-terminal kappa junction."""
import unittest

from .recognize import Hit, annotate, read_chains
from .scfv_boundary import is_terminal_kappa_linker


class TerminalKappaLinkerTests(unittest.TestCase):
    def test_terminal_linker_recognizes_igkj3_igkj5_and_dsfv_cys(self) -> None:
        vh, linker = 'ACDEFGHIKLMN', 'GGGGS' * 3
        start = len(vh + linker)
        for fr4 in ('FGPGTKVDIK', 'FGQGTRLEIK', 'FGCGTKVEIK'):
            end = start + len(fr4)
            hits = [Hit('VH', 0, len(vh), 80, 1e-30, 'human_H', .99),
                    Hit('VL', start, end, 80, 1e-30, 'human_K', .99)]
            result, = annotate(read_chains(f'>test\n{vh}{linker}{fr4}R', 'fasta'), [hits])
            self.assertEqual([d['type'] for d in result['chains'][0]['domains']], ['VH', 'L', 'VL', 'L'])

    def test_scanner_output_preserves_an_explicit_terminal_linker(self) -> None:
        vh, tether, vl = 'ACDEFGHIKLMN', 'GGGGSGGGGSGGGGS', 'LQYDEFPLTFGAGTKLELK'
        end = len(vh + tether + vl)
        vl_start = len(vh + tether)
        for tail, paired, profile, expected in (
            ('R', True, 'human_K', 'L'), ('RG', True, 'human_K', 'X'),
            ('A', True, 'human_K', 'X'), ('R', False, 'human_K', 'X'),
            ('R', True, 'human_L', 'X'),
        ):
            with self.subTest(tail=tail, paired=paired, profile=profile):
                sequence = vh + tether + vl + tail
                hits = [Hit('VH', 0, len(vh), 80, 1e-30, 'human_H', .95)] if paired else []
                hits.append(Hit('VL', vl_start, end, 80, 1e-30, profile, .95))
                result, = annotate(read_chains(f'>sample\n{sequence}', 'fasta'), [hits])
                domains = result['chains'][0]['domains']
                self.assertEqual((domains[-1]['type'], domains[-1]['start'], domains[-1]['end']),
                                 (expected, end + 1, len(sequence)))
                self.assertNotIn('ASEQ(', result['abml'])
                self.assertEqual(result['domain_sequences'][str(domains[-1]['id'])], tail)

    def test_rejects_missing_fr4_witness_and_ambiguous_scfv(self) -> None:
        vl = {'type': 'VL', 'profile': 'human_K', 'confidence': 'high', 'id': 3, 'start': 1, 'end': 10}
        sequence = 'FGAGTKLELKR'
        for tail in ('R', 'RT', 'RTVA'):
            self.assertTrue(is_terminal_kappa_linker(sequence[:-1] + tail, 10, [vl], [(1, 3)]))
        self.assertFalse(is_terminal_kappa_linker('FGAGTKLELAR', 10, [vl], [(1, 3)]))
        self.assertFalse(is_terminal_kappa_linker(sequence, 10, [vl], [(1, 3), (1, 4)]))
        self.assertFalse(is_terminal_kappa_linker(sequence, 10, [vl], [(1, 3), (2, 3)]))


class InternalLinkerTests(unittest.TestCase):
    def test_linker_and_flanks_are_preserved(self) -> None:
        simple = [(kind, gap) for kind in ('VH', 'VL') for gap in ('GGS'*3, 'GGS'*5, 'GS'*6, 'GGSG', 'GGGGSGGSGGGGS')]
        for left, gap in [*simple, ('VL', 'RGSTSGSGKPGSGEGSTKG'), ('VH', 'EGKSSGSGSESKST'),
                          ('VL', 'ASGGGGSGGGGSGGGGS'), ('VH', 'ASTKGSTSGSGKSSEGKG'),
                          ('VL', 'RTVAKESGSVSSEQLAQFRSLD'), ('VH', 'AP' * 7), ('VH', 'EAAAK' * 3)]:
            with self.subTest(gap=gap):
                right = 'VH' if left == 'VL' else 'VL'
                end = 12 + len(gap)
                seq = 'ACDEFGHIKLMN' + gap + 'ACDEFGHIKLMN'
                hits = [Hit(k, i, i + 12, 80, 1e-30, 'human_H' if k == 'VH' else 'human_K', .99)
                        for k, i in [(left, 0), (right, end)]]
                result, = annotate(read_chains('>chain\n' + seq, 'fasta'), [hits])
                domains = result['chains'][0]['domains']
                self.assertEqual([d['type'] for d in domains], [left, 'L', right])
                self.assertEqual(seq[domains[1]['start'] - 1:domains[1]['end']], gap)
                self.assertEqual('(1:3)' in result['abml'], len(gap) >= 12)

class JunctionEvidenceTests(unittest.TestCase):
    def test_prefix_and_polar_gap(self) -> None:
        from .scfv_boundary import scfv_linker
        self.assertTrue(scfv_linker('RTVGGGGS', 'VL'))
        self.assertTrue(scfv_linker('GNRHSNRH', 'VH'))
        self.assertFalse(scfv_linker('GNRHWWLL', 'VH'))

    def test_unoccupied_hinge(self) -> None:
        from .disulfides import cysteine_findings
        record = dict(domain_id=1, domain_type='H', eu=dict(residues=[
            dict(domain_position=1, eu=226, reference='C')]))
        self.assertEqual(list(cysteine_findings({1:'C'}, [record], [])), [(1,1,'UNPAIRED-FREE-CYS')])
