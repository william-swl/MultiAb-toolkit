"""Infer residue-level bonds from local sites; retain noncovalent pairs independently."""
from __future__ import annotations

from collections import Counter
from typing import Any, NamedTuple

from .crossmab import UpperHinge

Region = dict[str, Any]


class Site(NamedTuple):
    chain: str
    domain: int
    position: int


class Candidate(NamedTuple):
    first: Site
    second: Site
    evidence: str
    source: str


# EU sites and mature CL termini. REM uses the same IgG1 interchain sites.
_HINGE_EU = {'P01857': (226, 229), 'P01861': (226, 229)}
_CL_TAIL = {'P01834_CL': ('FNRGEC', 214), 'P0CG04_CL': ('VAPTECS', 215),
            'P0DOY2_CL': ('VAPTECS', 215)}


def _endpoint(site: Site, chains: dict[str, Region], inputs: dict[str, str], final: dict[int, str]) -> Region | None:
    if not 1 <= site.position <= len(inputs[site.chain]) or inputs[site.chain][site.position - 1] != 'C':
        return None
    chain = chains[site.chain]
    owners = [domain['id'] for domain in chain['domains'] if domain['start'] <= site.position <= domain['end']]
    owners.extend(fragment['domain'] for fragment in chain.get('fragments', ())
                  if fragment['start'] <= site.position <= fragment['end'])
    if owners != [site.domain]:
        return None
    domain, = (d for d in chain['domains'] if d['id'] == site.domain)
    if 'split' in domain:
        return None
    sequence = final[site.domain]
    offset = site.position - domain['start']
    if not 0 <= offset < len(sequence) or sequence[offset] != 'C':
        return None
    if sequence != inputs[site.chain][domain['start'] - 1:domain['start'] - 1 + len(sequence)]:
        return None
    return dict(domainId=site.domain, position=offset + 1, sequence=sequence, chain=site.chain, chainPosition=site.position)


def _eu_site(name: str, domain: Region, eu: Region, position: int) -> Site | None:
    if eu.get('alternate_reference'):
        return None
    hits = [site['chain_position'] for site in eu.get('residues', ())
            if site['eu'] == position and site['observed'] == 'C']
    return Site(name, domain['id'], hits[0]) if len(hits) == 1 else None


def _mature_cl(name: str, cl: Region, sequence: str) -> Site | None:
    reference = _CL_TAIL.get(cl.get('profile'))
    if not reference or cl['confidence'] != 'high':
        return None
    tail, position = reference
    offset = len(tail) - tail.index('C') - 1
    observed = sequence[cl['end'] - len(tail):cl['end']]
    if len(observed) != len(tail) or sum(a != b for a, b in zip(observed, tail)) > 1 or observed[tail.index('C')] != 'C':
        return None
    local_site = Site(name, cl['id'], cl['end'] - offset)
    eu = cl.get('eu')
    return local_site if not eu or _eu_site(name, cl, eu, position) == local_site else None


def _fab_candidates(chains: dict[str, Region], sequences: dict[str, str], partners: dict[int, list[int]],
                    upper_hinges: dict[int, UpperHinge], hinges: dict[int, Region], pending: list[str]) -> list[Candidate]:
    domains = {d['id']: (name, d, ds[i-1] if i else {}, ds[i+1] if i + 1 < len(ds) else {})
               for name, chain in chains.items() for ds in [chain['domains']]
               for i, d in enumerate(ds) if 'split' not in d}
    result = []
    for domain_id, (name, ch1, previous, after) in domains.items():
        peers = partners.get(domain_id, ())
        if ch1['type'] != 'CH1' or ch1['confidence'] != 'high' or len(peers) != 1:
            continue
        cl_id = peers[0]
        cl_name, cl, _, _ = domains[cl_id]
        if cl['type'] != 'CL' or len(partners[cl_id]) != 1 or name == cl_name:
            continue
        cl_site = _mature_cl(cl_name, cl, sequences[cl_name])
        upper = upper_hinges.get(domain_id)
        ch1_site = None
        accession = ch1.get('profile', '').partition('_')[0]
        if upper and upper.eu == 220 and upper.sequence.endswith('C'):
            ch1_site = Site(name, domain_id, ch1['end'] + len(upper.sequence))
        elif accession == 'P01861':
            ch1_site = _eu_site(name, ch1, ch1.get('eu', {}), 131)
        elif accession == 'P01857' and after.get('type') == 'H' and after['start'] == ch1['end'] + 1:
            eu = hinges.get(after['id'], {})
            if eu.get('reference') == accession:
                ch1_site = _eu_site(name, after, eu, 220)
        if ch1_site and cl_site:
            crossed = upper is not None or previous.get('type') == 'VL' or (
                previous.get('type') == 'L' and any(d['type'] == 'VL' and d['end'] + 1 == previous['start']
                                                   for d in chains[name]['domains']))
            result.append(Candidate(ch1_site, cl_site, 'predicted' if crossed else 'canonical',
                                    f'Paired Fab modules · {accession} EU / mature {cl["profile"]} terminus'))
        elif accession in {'P01857', 'P01861'}:
            pending.append(f'{name} / {cl_name}: Fab disulfide requires review; local cysteine evidence is incomplete.')
    return result


def _fc_modules(chain: Region) -> tuple[Region, Region, Region] | None:
    modules = [(h, ch2, ch3) for h, ch2, ch3 in zip(chain['domains'], chain['domains'][1:], chain['domains'][2:])
               if (h['type'], ch2['type'], ch3['type']) == ('H', 'CH2', 'CH3')
               and ch2['confidence'] == ch3['confidence'] == 'high' and h['end'] + 1 == ch2['start']]
    return modules[0] if len(modules) == 1 else None


def _unique_ch3(chain: Region) -> Region:
    domains = [d for d in chain['domains'] if d['type'] == 'CH3' and d['confidence'] == 'high']
    return domains[0] if len(domains) == 1 else {}


def _fc_hinge_candidates(first: str, second: str, left: tuple[Region, Region, Region],
                         right: tuple[Region, Region, Region], hinges: dict[int, Region],
                         pending: list[str]) -> list[Candidate]:
    h1, ch2a, _ = left
    h2, ch2b, _ = right
    a, b = hinges.get(h1['id'], {}), hinges.get(h2['id'], {})
    accession = a.get('reference')
    if accession != b.get('reference') or ch2a.get('profile') != ch2b.get('profile') or ch2a.get('profile') != f'{accession}_CH2':
        return []
    result = []
    for position in _HINGE_EU.get(accession, ()):
        x, y = _eu_site(first, h1, a, position), _eu_site(second, h2, b, position)
        if x and y:
            result.append(Candidate(x, y, 'canonical', f'Paired Fc hinge modules · {accession} EU Cys{position}'))
        else:
            pending.append(f'{first} / {second}: Fc hinge EU {position} disulfide requires review.')
    return result


def _fc_candidates(chains: dict[str, Region], pairs: list[Region], hinges: dict[int, Region],
                   pending: list[str]) -> list[Candidate]:
    fc = {name: module for name, chain in chains.items() if (module := _fc_modules(chain))}
    ch3 = {name: domain for name, chain in chains.items() if (domain := _unique_ch3(chain))}
    paired = [(pair['knob'], pair['hole']) if 'knob' in pair else tuple(pair['chains']) for pair in pairs]
    # Two recognizable Fc modules can support a hinge pair even without engineered roles.
    if (not paired and len(fc) == 2 and fc.keys() == ch3.keys()
            and all(not domain.get('eu', {}).get('pairing_role') for domain in ch3.values())
            and sum(d['type'] == 'CH3' for c in chains.values() for d in c['domains']) == 2):
        paired.append(tuple(fc))
    result = []
    for first, second in paired:
        if first in fc and second in fc:
            result.extend(_fc_hinge_candidates(first, second, fc[first], fc[second], hinges, pending))
        left, right = ch3.get(first, {}), ch3.get(second, {})
        a, b = left.get('eu', {}), right.get('eu', {})
        if (a.get('pairing_role'), b.get('pairing_role')) != ('KIH-knob', 'KIH-hole'):
            continue
        x, y = _eu_site(first, left, a, 354), _eu_site(second, right, b, 349)
        if x and y:
            result.append(Candidate(x, y, 'predicted', 'Complementary KiH CH3 roles · EU S354C / Y349C'))
        elif x or y:
            pending.append(f'{first} / {second}: KiH CH3 disulfide requires review; EU Cys354 and Cys349 not both resolved.')
    return result


def resolve_disulfides(sequences: dict[str, str], chains: dict[str, Region], final: dict[int, str],
                       partners: dict[int, list[int]], fc_pairs: list[Region], upper_hinges: dict[int, UpperHinge],
                       local_hinges: dict[int, Region], pending: list[str]) -> list[Region]:
    candidates = _fab_candidates(chains, sequences, partners, upper_hinges, local_hinges, pending)
    candidates += _fc_candidates(chains, fc_pairs, local_hinges, pending)
    # Count physical sites, not (site, domain) tuples, and refuse all competitors rather than taking the first.
    occupied = Counter((site.chain, site.position) for pair in candidates for site in pair[:2])
    result = []
    for first, second, evidence, source in candidates:
        a, b = _endpoint(first, chains, sequences, final), _endpoint(second, chains, sequences, final)
        if (not a or not b or first.chain == second.chain or occupied[first.chain, first.position] != 1
                or occupied[second.chain, second.position] != 1):
            pending.append(f'Disulfide endpoints require review: {first.chain} Cys{first.position} / {second.chain} Cys{second.position}.')
            continue
        # AbML uses shared partner references for drawing, but the original variable and constant
        # pairings are computed separately; a residue bond does not establish a Fab pairing.
        for left, right in ((first.domain, second.domain), (second.domain, first.domain)):
            linked = partners.setdefault(left, [])
            if right not in linked:
                linked.append(right)
        result.append(dict(left=a, right=b, evidence=evidence, source=source))
    return result
