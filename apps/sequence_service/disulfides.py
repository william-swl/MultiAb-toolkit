"""Resolve interchain bonds against final ASEQs, independently of noncovalent pairing."""
from __future__ import annotations

from collections import Counter, defaultdict
from hashlib import sha256
from typing import Any, NamedTuple

Region = dict[str, Any]
Site = tuple[str, str, int]
ReferenceBond = tuple[Site, Site]

FARICIMAB = (
    'ba1e9db8bc9a51495f65a3d7370ae7402e8f03a177f7aa8f81736485ceade74a',
    'c677851d063181e81c434540e4850c453c5d7adee338fff8262aee500f6a88ab',
    'e19cf09b4a1e3ee33bf0d47c5cdd579d4303a8a6864b685462f955fabb0d153a',
    '357effe3fb142c267cfeadabb12ce43dfe44c790bc20b65ba16eba0da0570c3e',
)
GLOFITAMAB = (
    'b030fd2a6f6a90ee20f6e1a3fe3a21f40a54401d9fe2afb8b17c71fd28f98f6f',
    '036dc8033adaacd3d108f7ec640381ee6b4ad19cdc2142627a9b85269bc9922b',
    '2d75775aee4d3c816fab48b0697c6047479b79cd3418cf93fd40c9ab266e00d3',
    '2d75775aee4d3c816fab48b0697c6047479b79cd3418cf93fd40c9ab266e00d3',
    'a53764aae5e8c7f7f15d5df75387f753088fdfcef8945e2f09aa1c883cbf4116',
)
# Entries refer to one-based positions on the mature chains. Repeated digests
# denote equivalent physical copies; their names only break ties between copies.
REFERENCES = (
    (FARICIMAB, (
        ((0, 'CH1', 226), (1, 'CL', 214)), ((3, 'CH1', 213), (2, 'CL', 236)),
        ((0, 'H', 232), (2, 'H', 242)), ((0, 'H', 235), (2, 'H', 245)),
        ((0, 'CH3', 360), (2, 'CH3', 365)),
    ), 'Faricimab · WHO INN List 80 p. 455; PMDA Vabysmo review p. 4; EMA Vabysmo assessment pp. 13, 17'),
    (GLOFITAMAB, (
        ((0, 'H', 222), (2, 'CL', 219)), ((1, 'H', 222), (3, 'CL', 219)),
        ((0, 'H', 447), (4, 'CL', 232)), ((0, 'H', 453), (1, 'H', 228)),
        ((0, 'H', 456), (1, 'H', 231)), ((0, 'CH3', 581), (1, 'CH3', 351)),
    ), 'Glofitamab · WHO INN List 83 pp. 39–42 (domains, sequences and disulfides)'),
)


class CanonicalIgG(NamedTuple):
    subclass: str
    fab_domain: str
    fab_eu: int
    hinge_eu: tuple[int, ...]


# Heavy-chain positions use EU numbering. Light-chain sites are offsets from
# the end of a recognized mature CL (κ ends in Cys, λ ends in Cys–Ser).
CANONICAL_IGG = {
    'P01857': CanonicalIgG('IgG1', 'H', 220, (226, 229)),
    'Y14737': CanonicalIgG('IgG1 REM', 'H', 220, (226, 229)),
    'P01861': CanonicalIgG('IgG4', 'CH1', 131, (226, 229)),
}
CANONICAL_CL = {'P01834_CL': 0, 'P0CG04_CL': 1, 'P0DOY2_CL': 1}


def link_domains(partners: dict[int, list[int]], first: int, second: int) -> None:
    for left, right in ((first, second), (second, first)):
        linked = partners.setdefault(left, [])
        if right not in linked:
            linked.append(right)


def _endpoint(site: Site, regions: dict[str, Region], final: dict[int, str]) -> Region | None:
    chain, kind, position = site
    matches = []
    for domain in regions[chain]['domains']:
        if domain['type'] != kind or 'split' in domain:
            continue
        sequence = final.get(domain['id'], '')
        offset = position - domain['start']
        if 0 <= offset < len(sequence) and sequence[offset] == 'C':
            matches.append(dict(domainId=domain['id'], position=offset + 1, sequence=sequence,
                                chain=chain, chainPosition=position))
    return matches[0] if len(matches) == 1 else None


def _reference_request(sequences: dict[str, str]) -> tuple[tuple[ReferenceBond, ...], str] | None:
    copies = defaultdict(list)
    for name, sequence in sequences.items():
        copies[sha256(sequence.encode('ascii')).hexdigest()].append(name)
    counts = Counter({digest: len(names) for digest, names in copies.items()})
    for digests, bonds, source in REFERENCES:
        if counts == Counter(digests):
            ordered = {digest: iter(sorted(names)) for digest, names in copies.items()}
            names = [next(ordered[digest]) for digest in digests]
            return tuple(((names[left[0]], *left[1:]), (names[right[0]], *right[1:])) for left, right in bonds), source
    return None


def _eu_site(name: str, domain: Region, position: int) -> Site | None:
    eu = domain.get('eu', {})
    if eu.get('alternate_reference'):
        return None
    hits = [site['chain_position'] for site in eu.get('residues', ())
            if site['eu'] == position and site['observed'] == 'C']
    return (name, domain['type'], hits[0]) if len(hits) == 1 else None


def _igg_chains(regions: dict[str, Region]) -> tuple[list[str], list[str]]:
    heavy, light = [], []
    for name, region in regions.items():
        domains = region['domains']
        shape = tuple(site['type'] for site in domains)
        if shape[:5] == ('VH', 'CH1', 'H', 'CH2', 'CH3') and all(
            site['confidence'] == 'high' for site in (*domains[:2], *domains[3:5])
        ):
            heavy.append(name)
        elif shape in {('VL', 'CL'), ('VL', 'CL', 'X')} and all(
            site['confidence'] == 'high' for site in domains[:2]
        ):
            light.append(name)
    return heavy, light


def _symmetric_igg(sequences: dict[str, str], regions: dict[str, Region],
                   pending: list[str]) -> tuple[tuple[ReferenceBond, ...], str] | None:
    heavy, light = _igg_chains(regions)
    if len(sequences) != 4 or len(heavy) != 2 or len(light) != 2:
        return None
    if any(sequences[a] != sequences[b] for a, b in (heavy, light)):
        return None
    first, second = sorted(heavy)
    first_hinge = regions[first]['domains'][2]
    reference = first_hinge.get('eu', {}).get('reference')
    canonical = CANONICAL_IGG.get(reference)
    if canonical is None:
        return None
    bonds = []
    for position in canonical.hinge_eu:
        a = _eu_site(first, first_hinge, position)
        b = _eu_site(second, regions[second]['domains'][2], position)
        if a and b:
            bonds.append((a, b))
    for long, short in zip((first, second), sorted(light)):
        fab = _canonical_fab(long, short, sequences[short], regions, canonical)
        if fab:
            bonds.append(fab)
    if len(bonds) < len(canonical.hinge_eu) + len(heavy):
        pending.append('Canonical IgG disulfides require review: one or more expected cysteine pairs could not be resolved.')
    return tuple(bonds), f'Canonical {canonical.subclass} interchain disulfide table · {reference} EU / mature CL'


def _canonical_fab(long: str, short: str, sequence: str, regions: dict[str, Region],
                   canonical: CanonicalIgG) -> ReferenceBond | None:
    ch1, hinge = regions[long]['domains'][1:3]
    cl = regions[short]['domains'][1]
    tail_offset = CANONICAL_CL.get(cl.get('profile'))
    if tail_offset is None or cl['end'] != len(sequence):
        return None
    light_position = cl['end'] - tail_offset
    fab_site = _eu_site(long, hinge if canonical.fab_domain == 'H' else ch1, canonical.fab_eu)
    if fab_site and sequence[light_position - 1] == 'C':
        return fab_site, (short, 'CL', light_position)
    return None


def _link_fab_variables(
    left: Site, right: Site, regions: dict[str, Region], partners: dict[int, list[int]],
) -> tuple[int, int] | None:
    variables = []
    for chain, _, position in (left, right):
        preceding = [domain for domain in regions[chain]['domains'] if domain['start'] <= position
                     and (domain['type'] in {'VH', 'VL'}) and domain['confidence'] == 'high']
        if not preceding:
            return None
        variables.append(preceding[-1])
    if {site['type'] for site in variables} != {'VH', 'VL'}:
        return None
    vh, vl = sorted(variables, key=lambda site: site['type'])
    link_domains(partners, vh['id'], vl['id'])
    return vh['id'], vl['id']


def resolve_disulfides(
    sequences: dict[str, str], regions: dict[str, Region], final: dict[int, str],
    partners: dict[int, list[int]], variable_pairs: list[tuple[int, int]], pending: list[str],
) -> list[Region]:
    curated = _reference_request(sequences)
    candidates = curated or _symmetric_igg(sequences, regions, pending)
    if not candidates:
        return []
    bonds, source = candidates
    evidence = 'annotated' if curated else 'canonical'
    results = []
    occupied = set()
    for first, second in bonds:
        left, right = _endpoint(first, regions, final), _endpoint(second, regions, final)
        if not left or not right or first[0] == second[0] or first in occupied or second in occupied:
            pending.append(f'Disulfide endpoints require review: {first[0]} Cys{first[2]} / {second[0]} Cys{second[2]}.')
            continue
        occupied.update((first, second))
        link_domains(partners, left['domainId'], right['domainId'])
        if 'CL' in (first[1], second[1]):
            pair = _link_fab_variables(first, second, regions, partners)
            if pair and pair not in variable_pairs:
                variable_pairs.append(pair)
        results.append(dict(left=left, right=right, evidence=evidence, source=source))
    return results
