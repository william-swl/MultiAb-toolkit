import unittest

from .disulfides import COMPATIBLE_FC_PAIR, _fc_candidates


class FcEvidenceTests(unittest.TestCase):
    def test_compatible_pair_requires_unique_endpoints(self) -> None:
        for a, b, bonds, warnings in [('SC', 'CY', 1, 0), ('SC', 'SY', 0, 1), ('CC', 'CC', 0, 1),
                                      ('SC', 'CX', 0, 1), ('SY', 'SY', 0, 0)]:
            with self.subTest(a=a, b=b):
                chains = {}
                for i, seq in enumerate((a, b)):
                    residues = [{'eu': pos, 'chain_position': j, 'observed': aa}
                                for j, (pos, aa) in enumerate(zip((349, 354), seq), 1)]
                    chains[str(i)] = {'domains': [{'id': i + 1, 'type': 'CH3', 'confidence': 'high',
                                                   'eu': {'residues': residues}}]}
                pending = []
                result = _fc_candidates(chains, [{'chains': ['0', '1'], 'evidence': COMPATIBLE_FC_PAIR}], {}, pending)
                self.assertEqual(len(result), bonds)
                self.assertEqual(len(pending), warnings)
                if result:
                    self.assertEqual(result[0].evidence, 'predicted')

    def test_gallery_conserved_sites_and_endpoint_ownership(self) -> None:
        import json
        from pathlib import Path

        path = Path(__file__).resolve().parents[2] / 'apps/web/src/gallery-snapshots.json'
        constants = {'CH1': {144, 200}, 'CH2': {261, 321}, 'CH3': {367, 425}, 'CL': {134, 194}}
        for name, project in json.loads(path.read_text()).items():
            sequences = {s['id']: s['value'] for s in project['sequences']}
            occupied = set()
            for bond in (project['annotations'] or {}).get('disulfides', []):
                for end in ('left', 'right'):
                    site = bond[end]
                    key = (site['domainId'], site['position'])
                    self.assertNotIn(key, occupied, (name, site['chain'], key))
                    self.assertEqual(sequences[key[0]][key[1] - 1], 'C', (name, site['chain'], key))
                    occupied.add(key)
            for record in project['domainAnnotations']:
                domain = record['domain_id']
                kind = record['domain_type']
                if kind in constants:
                    conserved = [r['domain_position'] for r in record['eu']['residues'] if r['eu'] in constants[kind]]
                elif kind in {'VH', 'VL', 'VHH'}:
                    labels = (23, 104)
                    conserved = [r['domain_position'] for m in record['variable_numbering'] if m['scheme'] == 'IMGT'
                                 for r in m['residues'] if r['position'] in labels and not r['insertion']]
                else:
                    continue
                self.assertEqual(len(conserved), 2, (name, domain, kind))
                for pos in conserved:
                    self.assertNotIn((domain, pos), occupied, (name, domain, pos))
                    self.assertEqual(sequences[domain][pos - 1], 'C', (name, domain, pos))
                    occupied.add((domain, pos))
            self.assertEqual([(d, i) for d, seq in sequences.items() for i, aa in enumerate(seq, 1)
                              if aa == 'C' and (d, i) not in occupied], [], name)


    def test_third_kabat_pair_needs_both_uninserted_sites(self) -> None:
        from .disulfides import fv_engineered_disulfides
        chains = [{'name': name, 'domains': [{'type': kind, 'id': i, 'start': 1, 'end': 1}]}
                  for i, (name, kind) in enumerate([('h', 'VH'), ('l', 'VL')], 1)]
        for insertion, expected in [('', 1), ('A', 0)]:
            records = [{'domain_id': i, 'variable_numbering': [{'scheme': 'Kabat', 'residues': [
                {'position': position, 'domain_position': 1, 'observed': 'C', 'insertion': insertion}]}]}
                       for i, position in enumerate([100, 50], 1)]
            pending = []
            bonds = fv_engineered_disulfides(chains, {'h': 'C', 'l': 'C'}, {1: 'C', 2: 'C'},
                                               {1: [2], 2: [1]}, records, [], pending)
            self.assertEqual(bonds, [])
            self.assertEqual(len(pending), expected)

    def test_vhh_candidate_requires_two_extra_unoccupied_sites(self) -> None:
        from .disulfides import cysteine_findings
        record = {'domain_id': 1, 'domain_type': 'VHH', 'variable_numbering': [{'scheme': 'IMGT', 'residues': [
            {'domain_position': i, 'position': p, 'insertion': ''} for i, p in enumerate([23, 42, 104, 111], 1)]}]}
        self.assertEqual(list(cysteine_findings({1: 'CCCC'}, [record], [])), [(1, 2, 'VHH-INTRADOMAIN-CANDIDATE')])
        self.assertEqual(list(cysteine_findings({1: 'CCCA'}, [record], [])), [(1, 2, 'UNPAIRED-FREE-CYS')])

    def test_unmapped_and_conserved_sites(self) -> None:
        from .disulfides import cysteine_findings
        records = [{'domain_id': 1, 'domain_type': 'CH2', 'eu': {'residues': [
            {'eu': 261, 'domain_position': 1}, {'eu': 321, 'domain_position': 2}]}}]
        self.assertEqual(list(cysteine_findings({1: 'AC', 2: 'GCG'}, records, [])),
                         [(1, 1, 'MISSING-INTRACHAIN-CYS'), (2, 2, 'UNPAIRED-FREE-CYS')])

    def test_igg4_risk_requires_numbered_serine(self) -> None:
        from .disulfides import cysteine_findings
        for residue in ('S', 'P'):
            record = {'domain_id': 1, 'domain_type': 'H', 'eu': {'reference': 'P01861', 'residues': [
                {'domain_position': 1, 'observed': residue, 'eu': 228, 'reference': 'S'}]}}
            self.assertEqual(list(cysteine_findings({1: residue}, [record], [])),
                             [(1, 1, 'IGG4-FAE-RISK')] if residue == 'S' else [])
