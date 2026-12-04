"""Infer residue-level bonds from local sites; retain noncovalent pairs independently."""
from __future__ import annotations

from collections import Counter
from typing import Any, NamedTuple

from .crossmab import UpperHinge
from .eu_numbering import cysteine_chain_positions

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
_CANONICAL_ACCESSION = {'Y14737': 'P01857'}
_HINGE_EU = {'P01857': (226, 229), 'P01861': (226, 229)}
_CL_TAIL = {'P01834_CL': ('FNRGEC', 214), 'P0CG04_CL': ('VAPTECS', 214),
            'P0DOY2_CL': ('VAPTECS', 214)}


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
    hits = cysteine_chain_positions(eu, position)
    if eu.get('alternate_reference') and domain.get('_consensus_cysteines', {}).get(position) not in hits:
        return None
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


def _fab_ch1_site(name: str, ch1: Region, after: Region, upper: UpperHinge | None, accession: str,
                  hinges: dict[int, Region]) -> Site | None:
    if upper and upper.eu == 220 and upper.sequence[4] == 'C':
        return Site(name, ch1['id'], ch1['end'] + 5)
    if accession == 'P01861' or 131 in ch1.get('_consensus_cysteines', {}):
        return _eu_site(name, ch1, ch1.get('eu', {}), 131)
    if accession == 'P01857' and after.get('type') == 'H' and after['start'] == ch1['end'] + 1:
        eu = hinges.get(after['id'], {})
        if _CANONICAL_ACCESSION.get(eu.get('reference'), eu.get('reference')) == accession:
            return _eu_site(name, after, eu, 220)
    return None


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
        if cl_id not in domains:
            continue
        cl_name, cl, _, _ = domains[cl_id]
        if cl['type'] != 'CL':
            continue
        cl_site = _mature_cl(cl_name, cl, sequences[cl_name])
        upper = upper_hinges.get(domain_id)
        accession = ch1.get('profile', '').partition('_')[0]
        accession = _CANONICAL_ACCESSION.get(accession, accession)
        ch1_site = _fab_ch1_site(name, ch1, after, upper, accession, hinges)
        if len(partners[cl_id]) > 1:
            if ch1_site and cl_site:
                pending.append(f'{name} / {cl_name}: Fab disulfide candidate at Cys{ch1_site.position} / '
                               f'Cys{cl_site.position} requires review; the CL record is shared by multiple arms.')
            else:
                pending.append(f'{name} / {cl_name}: shared CL Fab disulfide requires review; local cysteine evidence is incomplete.')
        elif ch1_site and cl_site:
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
    references = [eu.get('reference', '') for eu in (a, b)]
    profiles = [domain.get('profile', '').partition('_')[0] for domain in (ch2a, ch2b)]
    accession = _CANONICAL_ACCESSION.get(references[0], references[0])
    if not accession or any(_CANONICAL_ACCESSION.get(ref, ref) != accession for ref in (*references, *profiles)):
        return []
    result = []
    for position in _HINGE_EU.get(accession, ()):
        x, y = _eu_site(first, h1, a, position), _eu_site(second, h2, b, position)
        if x and y:
            result.append(Candidate(x, y, 'canonical', f'Paired Fc hinge modules · {accession} EU Cys{position}'))
        else:
            pending.append(f'{first} / {second}: Fc hinge EU {position} disulfide requires review.')
    return result


def fc_pairing_role(eu: Region, *, allow_unpaired_artig: bool = False) -> str | None:
    role = eu.get('pairing_role')
    if role or eu.get('alternate_reference'):
        return role
    changes = {sub['name'] for sub in eu.get('substitutions', ())}
    positive = bool(changes & {'D356K', 'E356K'})
    roles = [name for name, matched in (
        ('DDKK-pos', positive and 'D399K' in changes),
        ('DDKK-neg', 'K392D' in changes and bool(changes & {'K409D', 'R409D'})),
        ('ARTIG-pos', allow_unpaired_artig and positive and 'D399K' not in changes),
        ('ARTIG-neg', allow_unpaired_artig and 'K439E' in changes),
    ) if matched]
    return roles[0] if len(roles) == 1 else None


def _fc_candidates(chains: dict[str, Region], pairs: list[Region], hinges: dict[int, Region],
                   pending: list[str], sequences: dict[str, str]) -> list[Candidate]:
    fc = {name: module for name, chain in chains.items() if (module := _fc_modules(chain))}
    ch3 = {name: domain for name, chain in chains.items() if (domain := _unique_ch3(chain))}
    paired = [(pair['knob'], pair['hole']) if 'knob' in pair else tuple(pair['chains']) for pair in pairs]
    # Identical physical Fc modules also occur in symmetric controls with engineered sites.
    fc_sequences = {sequences[name][hinge['start'] - 1:tail['end']] for name, (hinge, _, tail) in fc.items()}
    if (not paired and len(fc) == 2 and fc.keys() == ch3.keys()
            and (len(fc_sequences) == 1 or all(not fc_pairing_role(domain.get('eu', {})) for domain in ch3.values()))
            and sum(d['type'] == 'CH3' for c in chains.values() for d in c['domains']) == 2):
        paired.append(tuple(fc))
    result = []
    for first, second in paired:
        if first in fc and second in fc:
            result.extend(_fc_hinge_candidates(first, second, fc[first], fc[second], hinges, pending))
        left, right = ch3.get(first, {}), ch3.get(second, {})
        a, b = left.get('eu', {}), right.get('eu', {})
        roles = fc_pairing_role(a, allow_unpaired_artig=True), fc_pairing_role(b, allow_unpaired_artig=True)
        if roles not in {('KIH-knob', 'KIH-hole'), ('DDKK-pos', 'DDKK-neg'), ('ARTIG-pos', 'ARTIG-neg')}:
            continue
        designs = ('KiH' if roles[0] == 'KIH-knob' else 'DD-KK' if roles[0] == 'DDKK-pos' else 'ART-Ig')
        sites = [(_eu_site(first, left, a, p), _eu_site(second, right, b, q), p, q)
                 for p, q in ((354, 349), (349, 354))]
        resolved = [(x, y, p, q) for x, y, p, q in sites if x and y]
        if len(resolved) == 1:
            x, y, p, q = resolved[0]
            result.append(Candidate(x, y, 'predicted', f'Complementary {designs} CH3 roles · EU Cys{p} / Cys{q}'))
        elif any(x or y for x, y, _, _ in sites):
            pending.append(f'{first} / {second}: {designs} CH3 disulfide requires review; EU Cys354 and Cys349 not uniquely resolved.')
    return result


def resolve_disulfides(sequences: dict[str, str], chains: dict[str, Region], final: dict[int, str],
                       partners: dict[int, list[int]], fc_pairs: list[Region], upper_hinges: dict[int, UpperHinge],
                       local_hinges: dict[int, Region], pending: list[str]) -> list[Region]:
    candidates = _fab_candidates(chains, sequences, partners, upper_hinges, local_hinges, pending)
    candidates += _fc_candidates(chains, fc_pairs, local_hinges, pending, sequences)
    # Count physical sites, not (site, domain) tuples, and refuse all competitors rather than taking the first.
    occupied = Counter((site.chain, site.position) for pair in candidates for site in pair[:2])
    result = []
    for first, second, evidence, source in candidates:
        a, b = _endpoint(first, chains, sequences, final), _endpoint(second, chains, sequences, final)
        if (not a or not b or first.domain == second.domain or occupied[first.chain, first.position] != 1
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


def scfab_domain_pairs(domains: list[Region]) -> list[tuple[int, int, int, int]]:
    pairs = []
    for first, constant, linker, second, other_constant in zip(domains, domains[1:], domains[2:], domains[3:], domains[4:]):
        shape = tuple(domain['type'] for domain in (first, constant, linker, second, other_constant))
        if (shape not in (('VH', 'CH1', 'L', 'VL', 'CL'), ('VL', 'CL', 'L', 'VH', 'CH1'))
                or linker['end'] - linker['start'] + 1 < 30
                or any('split' in domain or domain['confidence'] != 'high' for domain in (first, constant, second, other_constant))):
            continue
        heavy, light = ((first, constant), (second, other_constant)) if shape[0] == 'VH' else ((second, other_constant), (first, constant))
        pairs.append((heavy[0]['id'], light[0]['id'], heavy[1]['id'], light[1]['id']))
    return pairs


def intrachain_fv_disulfides(chains: list[Region], sequences: dict[str, str], final: dict[int, str],
                           partners: dict[int, list[int]], annotations: list[Region], existing: list[Region]) -> list[Region]:
    """Predict engineered same-chain VH/VL bonds only for paired, exactly numbered sites."""
    numbering = {record['domain_id']: mapping for record in annotations
                 for mapping in record.get('variable_numbering', ()) if mapping['scheme'] == 'Kabat'}
    occupied = {(site['domainId'], site['position']) for bond in existing for site in (bond['left'], bond['right'])}
    regions = {chain['name']: chain for chain in chains}
    result = []
    for name, chain in regions.items():
        domains = {domain['id']: domain for domain in chain['domains'] if 'split' not in domain}
        for vh_id, vh in domains.items():
            peers = partners.get(vh_id, ())
            if vh['type'] != 'VH' or len(peers) != 1:
                continue
            vl_id = peers[0]
            vl = domains.get(vl_id, {})
            if vl.get('type') != 'VL' or partners.get(vl_id) != [vh_id]:
                continue
            sites = []
            for domain, position in ((vh, 44), (vl, 100)):
                domain_id = domain['id']
                matches = [residue['domain_position'] for residue in numbering.get(domain_id, {}).get('residues', ())
                           if residue['position'] == position and not residue['insertion'] and residue['observed'] == 'C']
                if len(matches) == 1 and (domain_id, matches[0]) not in occupied:
                    site = Site(name, domain_id, domain['start'] + matches[0] - 1)
                    sites.append(_endpoint(site, regions, sequences, final))
            if len(sites) == 2 and all(sites):
                result.append(dict(left=sites[0], right=sites[1], evidence='predicted',
                                   source='Paired intrachain Fv · Kabat VH44C / VL100C'))
    return result
