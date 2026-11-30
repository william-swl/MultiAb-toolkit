import csv
import re
import unittest
from pathlib import Path

from .recognize import Chain, Hit, annotate, read_chains

# Profile boundaries present before applying curated evidence.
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


class CrossMabReferenceTests(unittest.TestCase):
    def test_reference_annotation_preserves_every_residue_in_reordered_chains(self) -> None:
        chains, scans = reference_request()
        result, = annotate(chains, scans)
        annotations = result['structure_annotations']
        self.assertEqual(annotations['version'], 1)
        self.assertEqual(len(annotations['arms']), 2)
        crossed = next(arm for arm in annotations['arms'] if arm['longName'] == 'reference-1')
        self.assertEqual((crossed['shortName'], crossed['upper'], crossed['eu']), ('reference-3', 'EPKSC', 220))
        short = next(chain for chain in result['chains'] if chain['name'] == crossed['shortName'])
        self.assertEqual([(item['type'], item['start'], item['end']) for item in short['domains']], [('VL', 1, 110), ('CH1', 111, 208)])
        self.assertEqual([(part['start'], part['end']) for part in short['fragments']], [(209, 213)])
        self.assertEqual(chains[1].sequence[212], 'C')
        self.assertEqual(chains[3].sequence[235], 'C')
        sequences = dict(re.findall(r'ASEQ\((\d+)\)=([A-Z]+);', result['abml']))
        chains_text = result['abml'].splitlines()[0].split('|')
        for sequence, text, chain in zip(chains, chains_text, result['chains']):
            self.assertEqual(''.join(sequences[index] for index in re.findall(r'\((\d+)', text)), sequence.sequence)
            regions = sorted(chain['domains'] + chain.get('fragments', []), key=lambda region: region['start'])
            self.assertEqual(list(range(1, len(sequence.sequence) + 1)),
                             [position for region in regions for position in range(region['start'], region['end'] + 1)])

    def test_same_hinge_motif_without_reference_evidence_remains_tentative(self) -> None:
        chains, scans = reference_request(altered=True)
        result, = annotate(chains, scans)
        self.assertEqual([arm['longName'] for arm in result['structure_annotations']['arms']], ['reference-2'])
        self.assertTrue(any('residue-level disulfide are unconfirmed' in message for message in result['pending']))
        self.assertNotIn('fragments', result['chains'][1])


if __name__ == '__main__':
    unittest.main()
