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
        # Paired +1 labels in the pinned ANARCI output. Audit the discrepancy separately.
        shifted = {('Dupilumab', 6), ('Dupilumab', 13), ('Bimekizumab', 6), ('Bimekizumab', 13),
                   ('Glofitamab', 16), ('Glofitamab', 18)}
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
                    if (name, domain) in shifted:
                        shifted.remove((name, domain))
                        labels = (24, 105)
                        self.assertEqual(kind, 'VL')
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
        self.assertFalse(shifted)

    def test_third_kabat_pair_needs_both_uninserted_sites(self) -> None:
        from .disulfides import fv_engineered_disulfides
        chains = [{'name': name, 'domains': [{'type': kind, 'id': i, 'start': 1, 'end': 1}]}
                  for i, (name, kind) in enumerate([('h', 'VH'), ('l', 'VL')], 1)]
        for insertion, expected in [('', 1), ('A', 0)]:
            records = [{'domain_id': i, 'variable_numbering': [{'scheme': 'Kabat', 'residues': [
                {'position': position, 'domain_position': 1, 'observed': 'C', 'insertion': insertion}]}]}
                       for i, position in enumerate([100, 50], 1)]
            bonds = fv_engineered_disulfides(chains, {'h': 'C', 'l': 'C'}, {1: 'C', 2: 'C'},
                                               {1: [2], 2: [1]}, records, [])
            self.assertEqual(len(bonds), expected)
