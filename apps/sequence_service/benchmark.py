"""Score a locally supplied, independently labelled CSV. No sequences are fetched."""

import argparse
import csv
import hashlib
import json
import subprocess
from dataclasses import asdict
from pathlib import Path

from .eu_numbering import alignment_positions
from .recognize import (
    IGHG_HINGES,
    KINDS,
    MAX_CHAINS,
    ProfileScanner,
    fc_chain_names,
    finalize_annotations,
    normalize_chain,
)


def read_truth(source):
    reader = csv.reader(source, strict=True)
    headers = next(reader, [])
    names = [header.strip().lower() for header in headers]
    required = ('id', 'chain', 'sequence', 'domains')
    if len(set(names)) != len(names) or not set(required) <= set(names):
        raise ValueError('Truth CSV requires unambiguous ID, Chain, Sequence and Domains columns.')
    indices = [names.index(name) for name in required]
    chains, expected = [], {}
    for cells in reader:
        if not cells:
            continue
        line = reader.line_num
        if len(cells) != len(headers):
            raise ValueError(f'CSV line {line}: wrong number of columns.')
        identifier, name, sequence, domains = (cells[index] for index in indices)
        try:
            chain = normalize_chain(identifier, name, sequence)
        except ValueError as error:
            raise ValueError(f'CSV line {line}: {error}') from error
        key = (chain.molecule, chain.name)
        if key in expected:
            raise ValueError(f'CSV line {line}: duplicate molecule and chain.')
        types = domains.upper().split()
        if not types or not set(types) <= KINDS:
            raise ValueError(f'CSV line {line}: Domains must contain valid AbML domain types.')
        chains.append(chain)
        expected[key] = ' '.join(types)
    if not chains:
        raise ValueError('Truth CSV contains no chains.')
    return chains, expected


def score(expected, predicted, details=False):
    actual = {(molecule['id'], chain['name']): ' '.join(domain['type'] for domain in chain['domains'])
              for molecule in predicted for chain in molecule['chains']}
    if not expected or set(expected) != set(actual):
        raise ValueError('Truth and prediction must cover the same non-empty set of chains.')
    ids = {identifier for identifier, _ in expected}
    mismatches = [key for key, domains in expected.items() if domains != actual[key]]
    wrong_molecules = {identifier for identifier, _ in mismatches}
    chain_count, molecule_count = len(expected) - len(mismatches), len(ids) - len(wrong_molecules)
    result = {
        'chains': len(expected),
        'exact_domain_order_chains': chain_count,
        'chain_accuracy': chain_count / len(expected),
        'molecules': len(ids),
        'exact_domain_order_molecules': molecule_count,
        'molecule_accuracy': molecule_count / len(ids),
    }
    if details:
        result['mismatches'] = [{'id': key[0], 'chain': key[1], 'expected': expected[key], 'predicted': actual[key]} for key in mismatches]
    return result


def score_annotations(labels, chains, expected, predicted):
    by_id = {molecule['id']: molecule for molecule in predicted}
    lengths = {(chain.molecule, chain.name): len(chain.sequence) for chain in chains}
    boundary_count = skipped = exact = absolute_start = absolute_end = 0
    relationship_scores = {}
    relationship_fields = {'fab_pairs', 'fc_pairs', 'common_light_pairs', 'split_groups'}

    def count_matches(field, truth, candidates):
        counts = relationship_scores.setdefault(field, {'molecules': 0, 'expected': 0, 'candidates': 0, 'matched': 0})
        counts['molecules'] += 1
        counts['expected'] += len(truth)
        counts['candidates'] += len(candidates)
        counts['matched'] += len(truth & candidates)
    if not isinstance(labels, dict) or not labels or not labels.keys() <= by_id.keys():
        raise ValueError('Annotation truth must map known molecule IDs to annotations.')
    for identifier, label in labels.items():
        if not isinstance(label, dict) or not label or not label.keys() <= relationship_fields | {'boundaries', 'eu_positions', 'eu_changes'}:
            raise ValueError(f'{identifier}: unknown annotation truth field.')
        molecule = by_id[identifier]
        domains = {chain['name']: chain['domains'] for chain in molecule['chains']}
        boundaries = label.get('boundaries', {})
        if not isinstance(boundaries, dict) or not boundaries.keys() <= domains.keys():
            raise ValueError(f'{identifier}: boundaries must map known chains to intervals.')
        for name, intervals in boundaries.items():
            key = (identifier, name)
            types = expected[key].split()
            if not isinstance(intervals, list) or len(intervals) != len(types) or all(value is None for value in intervals):
                raise ValueError(f'{identifier} / {name}: provide one interval or null per truth domain.')
            actual = domains[name]
            matched_order = [region['type'] for region in actual] == types
            previous_end = 0
            for index, interval in enumerate(intervals):
                if interval is None:
                    continue
                if not (isinstance(interval, list) and len(interval) == 2
                        and all(type(value) is int for value in interval)
                        and previous_end < interval[0] <= interval[1] <= lengths[key]):
                    raise ValueError(f'{identifier} / {name}: invalid boundary interval.')
                previous_end = interval[1]
                if not matched_order:
                    skipped += 1
                    continue
                left = abs(actual[index]['start'] - interval[0])
                right = abs(actual[index]['end'] - interval[1])
                boundary_count += 1
                exact += left == right == 0
                absolute_start += left
                absolute_end += right
        for field in ('fab_pairs', 'fc_pairs', 'common_light_pairs'):
            if field not in label:
                continue
            pairs = label[field]
            if not isinstance(pairs, list) or any(
                not isinstance(pair, list) or len(pair) != 2 or not all(isinstance(name, str) and name in domains for name in pair)
                or pair[0] == pair[1] for pair in pairs
            ):
                raise ValueError(f'{identifier}: {field} must list pairs of distinct known chains.')
            truth_pairs = {tuple(sorted(pair) if field == 'fc_pairs' else pair) for pair in pairs}
            if len(truth_pairs) != len(pairs):
                raise ValueError(f'{identifier}: duplicate {field} truth.')
            if field == 'fc_pairs':
                candidates = {tuple(sorted(fc_chain_names(pair))) for pair in molecule.get('fc_pair_candidates', [])}
            elif field == 'common_light_pairs':
                candidates = {(heavy, pair['light']) for pair in molecule.get('common_light_pair_candidates', [])
                              for heavy in pair['heavy']}
            else:
                candidates = {(pair['heavy'], pair['light']) for pair in molecule.get('fab_pair_candidates', [])}
            count_matches(field, truth_pairs, candidates)
        if 'eu_positions' in label:
            positions = label['eu_positions']
            if not isinstance(positions, dict) or not positions or not positions.keys() <= domains.keys():
                raise ValueError(f'{identifier}: eu_positions must map known chains to coordinate pairs.')
            truth, observed = set(), set()
            for name, sites in positions.items():
                if not isinstance(sites, list) or any(
                    not isinstance(site, list) or len(site) != 2 or any(type(value) is not int for value in site)
                    or not 1 <= site[0] <= lengths[identifier, name] or not 1 <= site[1] <= 1000 for site in sites
                ) or len({site[0] for site in sites}) != len(sites):
                    raise ValueError(f'{identifier} / {name}: invalid EU coordinates.')
                truth.update((name, chain_position, eu) for chain_position, eu in sites)
                queried = {site[0] for site in sites}
                observed.update((name, site['chain_position'], site['eu']) for region in domains[name]
                                for site in region.get('eu', {}).get('residues', []) if site['chain_position'] in queried)
            count_matches('eu_positions', truth, observed)
        if 'eu_changes' in label:
            changes = label['eu_changes']
            if not isinstance(changes, dict) or not changes or not changes.keys() <= domains.keys():
                raise ValueError(f'{identifier}: eu_changes must map known chains to lists of changes.')
            truth, observed = set(), set()
            for name, sites in changes.items():
                if not isinstance(sites, list) or any(not isinstance(site, str) or not site for site in sites) or len(set(sites)) != len(sites):
                    raise ValueError(f'{identifier} / {name}: invalid EU changes.')
                truth.update((name, site) for site in sites)
                observed.update((name, change['name']) for region in domains[name] for field in ('substitutions', 'deletions')
                                for change in region.get('eu', {}).get(field, []))
            count_matches('eu_changes', truth, observed)
        if 'split_groups' in label:
            splits = label['split_groups']
            if not isinstance(splits, dict) or not splits or not splits.keys() <= domains.keys():
                raise ValueError(f'{identifier}: split_groups must map known chains to fragment pairs.')
            truth_groups, predicted_groups = set(), set()
            for name, groups in splits.items():
                key = (identifier, name)
                if not isinstance(groups, list) or any(
                    not isinstance(group, list) or len(group) != 2 or any(
                        not isinstance(interval, list) or len(interval) != 2
                        or any(type(value) is not int for value in interval) for interval in group
                    ) or not 1 <= group[0][0] <= group[0][1] < group[1][0] <= group[1][1] <= lengths[key]
                    for group in groups
                ):
                    raise ValueError(f'{identifier} / {name}: invalid split fragment intervals.')
                truth_groups.update((name, tuple(map(tuple, group))) for group in groups)
                by_domain = {}
                for region in domains[name]:
                    if 'split' in region:
                        by_domain.setdefault(region['id'], []).append((region['start'], region['end']))
                predicted_groups.update((name, tuple(group)) for group in by_domain.values())
            if len(truth_groups) != sum(map(len, splits.values())):
                raise ValueError(f'{identifier}: duplicate split truth.')
            count_matches('split_groups', truth_groups, predicted_groups)
    result = {}
    if boundary_count or skipped:
        result['boundaries'] = {
            'scored': boundary_count,
            'skipped_domain_order': skipped,
            'exact': exact,
            'mean_absolute_start_error': absolute_start / boundary_count
            if boundary_count
            else None,
            'mean_absolute_end_error': absolute_end / boundary_count
            if boundary_count
            else None,
        }
    return {**result, **relationship_scores}


def scan_in_batches(scanner, chains, batch_size, *, trace=None):
    if not 1 <= batch_size <= MAX_CHAINS:
        raise ValueError(f'Batch size must be 1–{MAX_CHAINS}.')
    hits = []
    for start in range(0, len(chains), batch_size):
        batch = chains[start:start + batch_size]
        result = scanner.scan(batch)
        if len(result) != len(batch):
            raise ValueError('Scanner returned a different number of results than chains in the batch.')
        hits.extend(result)
    return finalize_annotations(chains, hits, getattr(scanner, 'eu_references', None), trace=trace)


def constant_junction_projection(sequence, domains, references):
    """Project model reference junctions independently of their HMM coordinates."""
    projected = []
    for left, right in zip(domains, domains[1:]):
        kinds = left['type'], right['type']
        if kinds not in {('H', 'CH2'), ('CH2', 'CH3')}:
            continue
        accession = right['profile'].partition('_')[0]
        hinge = next((reference for name, reference, _ in IGHG_HINGES if name == accession), None)
        left_ref = hinge if left['type'] == 'H' else references.get(f'{accession}_CH2')
        right_ref = references.get(right['profile'])
        if not left_ref or not right_ref:
            continue
        start, end = left['start'], right['end']
        query = sequence[start - 1:end]
        reference = left_ref + right_ref
        if abs(len(query) - len(reference)) > 16:
            continue
        mapping = alignment_positions(reference, query)
        boundary = next((index for index in range(1, len(mapping))
                         if mapping[index - 1:index + 1] == [len(left_ref) - 1, len(left_ref)]), None)
        projected.append({
            'left': kinds[0],
            'right': kinds[1],
            'reference': accession,
            'left_id': left['id'],
            'right_id': right['id'],
            'observed_right_start': right['start'],
            'reference_convention': 'HMM model intervals',
            'projected_right_start': start + boundary if boundary is not None else None,
        })
    return projected


def diagnostic_details(chains, expected, annotations, predicted, trace, references):
    """Expose benchmark evidence without changing the service response or default scores."""
    sequences = {(chain.molecule, chain.name): chain.sequence for chain in chains}
    details = []
    for molecule in predicted:
        identifier = molecule['id']
        truth = annotations.get(identifier, {})
        chain_details = []
        for chain in molecule['chains']:
            name, observed = chain['name'], chain['domains']
            key = identifier, name
            hit_details = trace[key]
            chain_details.append({
                'name': name, 'expected_order': expected[key],
                'truth_boundaries': truth.get('boundaries', {}).get(name),
                'raw_hits': [asdict(hit) for hit in hit_details['hits']],
                'selected_hits': [asdict(hit) for hit in hit_details['selected']],
                'final_domains': observed,
                'reference_junctions': constant_junction_projection(sequences[key], observed, references),
            })
        relationships = {}
        for field in ('fab_pairs', 'fc_pairs', 'common_light_pairs'):
            if field not in truth:
                continue
            candidates = molecule[field.replace('_pairs', '_pair_candidates')]
            if field == 'fc_pairs':
                observed = {tuple(sorted(fc_chain_names(pair))) for pair in candidates}
                expected_edges = {tuple(sorted(pair)) for pair in truth[field]}
            elif field == 'common_light_pairs':
                observed = {(heavy, pair['light']) for pair in candidates for heavy in pair['heavy']}
                expected_edges = {tuple(pair) for pair in truth[field]}
            else:
                observed = {(pair['heavy'], pair['light']) for pair in candidates}
                expected_edges = {tuple(pair) for pair in truth[field]}
            relationships[field] = {
                'expected': sorted(expected_edges),
                'observed': sorted(observed),
                'missing': sorted(expected_edges - observed),
                'extra': sorted(observed - expected_edges),
            }
        details.append({
            'id': identifier,
            'chains': chain_details,
            'relationships': relationships,
            'partners': trace[identifier]['partners'],
            'pending': molecule['pending'],
        })
    return {'hit_coordinates': 'zero-based half-open', 'domain_coordinates': 'one-based inclusive', 'molecules': details}


def sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('truth_csv', type=Path, help='UTF-8 CSV with ID,Chain,Sequence,Domains (space-separated type tokens)')
    parser.add_argument('--batch-size', type=int, default=64, help='Chains per HMMER scan (default: 64)')
    parser.add_argument('--details', action='store_true', help='Include IDs and domain-type differences for mismatched chains')
    parser.add_argument('--annotations', type=Path, help='Optional JSON truth for domain boundaries, pairings, split groups and EU annotations')
    parser.add_argument('--diagnostics', action='store_true', help='Include raw hits, final intervals, pairing differences and domain IDs')
    args = parser.parse_args()
    try:
        with args.truth_csv.open(encoding='utf-8-sig', newline='') as source:
            chains, expected = read_truth(source)
        scanner = ProfileScanner.from_environment()
        trace = {} if args.diagnostics else None
        predicted = scan_in_batches(scanner, chains, args.batch_size, trace=trace)
        result = score(expected, predicted, args.details)
        result['provenance'] = {
            'truth_sha256': sha256(args.truth_csv),
            'hmm_sha256': sha256(scanner.database),
            'profile_map_sha256': hashlib.sha256(
                json.dumps(scanner.profiles, sort_keys=True).encode()
            ).hexdigest(),
        }
        if scanner.eu_reference_path:
            result['provenance']['eu_reference_sha256'] = sha256(scanner.eu_reference_path)
        annotations = {}
        if args.annotations:
            annotation_bytes = args.annotations.read_bytes()
            annotations = json.loads(annotation_bytes)
            result['annotation_scores'] = score_annotations(annotations, chains, expected, predicted)
            result['provenance']['annotation_truth_sha256'] = hashlib.sha256(annotation_bytes).hexdigest()
        if trace is not None:
            result['diagnostics'] = diagnostic_details(chains, expected, annotations, predicted, trace, scanner.eu_references)
    except (OSError, ValueError, csv.Error, subprocess.SubprocessError) as error:
        parser.exit(1, f'Benchmark failed: {error}\n')
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
