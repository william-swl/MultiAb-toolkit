"""Infer residue-level bonds from local sites; retain noncovalent pairs independently."""
from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterator
from typing import Any, NamedTuple

from .crossmab import UpperHinge
from .eu_numbering import cysteine_chain_positions

Region = dict[str, Any]
COMPATIBLE_FC_PAIR = 'compatible_fc_modules'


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
_REVIEW_SUBCLASSES = {'P01859': 'IgG2', 'P01860': 'IgG3'}
_CL_TAIL = {'P01834_CL': ('FNRGEC', 214), 'P0CG04_CL': ('VAPTECS', 214),
            'P0DOY2_CL': ('VAPTECS', 214), 'P0DOY3_CL': ('VAPTECS', 214), 'A0M8Q6_CL': ('VAPAECS', 214)}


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
    return {'domainId': site.domain, 'position': offset + 1, 'sequence': sequence, 'chain': site.chain, 'chainPosition': site.position}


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
    eu = cl.get('eu')
    observed = sequence[cl['end'] - len(tail):cl['end']]
    if len(observed) != len(tail) or sum(a != b for a, b in zip(observed, tail)) > 1 or observed[tail.index('C')] != 'C':
        if offset == 1 and eu and eu.get('coordinate_system') == 'Kabat':
            return _eu_site(name, cl, eu, position)
        return None
    local_site = Site(name, cl['id'], cl['end'] - offset)
    return local_site if not eu or _eu_site(name, cl, eu, position) == local_site else None


def _fab_ch1_site(name: str, ch1: Region, after: Region, upper: UpperHinge | None, accession: str,
                  hinges: dict[int, Region]) -> Site | None:
    if upper and upper.eu == 220 and upper.sequence[4] == 'C':
        return Site(name, ch1['id'], ch1['end'] + 5)
    if accession == 'P01861':
        return _eu_site(name, ch1, ch1.get('eu', {}), 131)
    if accession == 'P01857' and after.get('type') == 'H' and after['start'] == ch1['end'] + 1:
        eu = hinges.get(after['id'], {})
        if _CANONICAL_ACCESSION.get(eu.get('reference'), eu.get('reference')) == accession:
            return _eu_site(name, after, eu, 220)
    return None


def _limited_fab(name: str, accession: str, alternate: str, shared: bool, pending: list[str]) -> bool:
    if accession in _REVIEW_SUBCLASSES:
        pending.append(f'{name}: {_REVIEW_SUBCLASSES[accession]} outside engineering scope.')
        return True
    if alternate in _REVIEW_SUBCLASSES:
        detail = ' CL record is shared by multiple arms.' if shared else ''
        pending.append(f'{name}: ambiguous CH1 ({_REVIEW_SUBCLASSES[alternate]}) requires review.{detail}')
        return True
    return False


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
        eu = ch1.get('eu', {})
        accession = eu.get('reference') or ch1.get('profile', '').partition('_')[0]
        accession = _CANONICAL_ACCESSION.get(accession, accession)
        alternate = (eu.get('alternate_reference') or '').partition('_')[0]
        if _limited_fab(name, accession, alternate, len(partners[cl_id]) > 1, pending):
            continue
        ch1_site = _fab_ch1_site(name, ch1, after, upper, accession, hinges)
        if len(partners[cl_id]) > 1:
            if ch1_site and cl_site:
                pending.append(f'{name} / {cl_name}: Fab disulfide candidate at C{ch1_site.position} / '
                               f'C{cl_site.position} requires review; the CL record is shared by multiple arms.')
            else:
                pending.append(f'{name} / {cl_name}: shared CL Fab disulfide requires review; local cysteine evidence is incomplete.')
        elif ch1_site and cl_site:
            predicted = name == cl_name or upper is not None or previous.get('type') == 'VL' or (
                previous.get('type') == 'L' and any(d['type'] == 'VL' and d['end'] + 1 == previous['start']
                                                   for d in chains[name]['domains']))
            result.append(Candidate(ch1_site, cl_site, 'predicted' if predicted else 'canonical',
                                    f'Paired Fab modules · {accession} EU / mature {cl["profile"]} terminus'))
        elif accession in {'P01857', 'P01861'}:
            pending.append(f'{name} / {cl_name}: Fab disulfide requires review; local cysteine evidence is incomplete.')
    return result


def _fc_modules(chain: Region) -> tuple[Region, Region, Region] | None:
    modules = [(h, ch2, ch3) for h, ch2, ch3 in zip(chain['domains'], chain['domains'][1:], chain['domains'][2:])
               if (h['type'], ch2['type'], ch3['type']) == ('H', 'CH2', 'CH3')
               and ch2['confidence'] == ch3['confidence'] == 'high' and h['end'] + 1 == ch2['start']]
    return modules[0] if len(modules) == 1 else None


def _fab2_arm_accession(vh: Region, ch1: Region, hinge: Region, eu: Region) -> str | None:
    profile = ch1.get('profile', '').partition('_')[0]
    reference = eu.get('reference', '')
    accession = _CANONICAL_ACCESSION.get(reference, reference)
    if (accession in _HINGE_EU and _CANONICAL_ACCESSION.get(profile, profile) == accession
            and vh['confidence'] == ch1['confidence'] == 'high'
            and ch1['end'] + 1 == hinge['start']):
        return accession
    return None


HIS_TAGS = frozenset(prefix + 'H' * n for prefix in ('', 'GS', 'LE') for n in range(6, 11))


def _fab2_core(domains: list[Region], sequence: str) -> list[Region]:
    if not domains or domains[-1]['end'] != len(sequence):
        return []
    if domains[0].get('candidate', {}).get('evidence') == 'signal_peptide':
        domains = domains[1:]
    if domains and domains[-1]['type'] == 'X' and sequence[domains[-1]['start']-1:] in HIS_TAGS:
        domains = domains[:-1]
    return domains


def _fab2_hinge_candidates(chains: dict[str, Region], sequences: dict[str, str], partners: dict[int, list[int]],
                           hinges: dict[int, Region], pending: list[str]) -> list[Candidate]:
    if len(chains) != 4 or any(d['type'] in {'CH2', 'CH3'} for c in chains.values() for d in c['domains']):
        return []
    arms = []
    light_ids = set()
    for name, chain in chains.items():
        domains = _fab2_core(chain['domains'], sequences[name])
        shape = tuple(d['type'] for d in domains)
        if shape == ('VL', 'CL') and all(d['confidence'] == 'high' for d in domains):
            light_ids.add(domains[-1]['id'])
        if shape != ('VH', 'CH1', 'H'):
            continue
        vh, ch1, hinge = domains
        eu = hinges.get(hinge['id'], {})
        if accession := _fab2_arm_accession(vh, ch1, hinge, eu):
            arms.append((name, ch1['id'], hinge, eu, accession))
    if len(arms) != 2 or len(light_ids) != 2:
        if any(d['type'] == 'H' for c in chains.values() for d in c['domains']):
            pending.append("F(ab')₂ hinge connectivity requires review. Check terminal segments and Fab topology.")
        return []
    return _paired_hinge_sites(arms, light_ids, partners, pending)


def _paired_hinge_sites(arms: list[tuple[str, int, Region, Region, str]], light_ids: set[int],
                        partners: dict[int, list[int]], pending: list[str]) -> list[Candidate]:
    (first, ch1a, left, left_eu, accession), (second, ch1b, right, right_eu, other) = arms
    # Mixed subclasses may already prevent unambiguous Fab pairing.
    if accession != other:
        pending.append(f"{first} / {second}: mixed-subclass F(ab')₂ requires review ({accession} / {other}).")
        return []
    assigned = [*partners.get(ch1a, ()), *partners.get(ch1b, ())]
    if len(assigned) != 2 or set(assigned) != light_ids or any(len(partners[light]) != 1 for light in light_ids):
        pending.append("F(ab')₂ Fab pairing requires review.")
        return []
    sites = [(_eu_site(first, left, left_eu, position), _eu_site(second, right, right_eu, position), position)
             for position in _HINGE_EU[accession]]
    if any(a is None or b is None for a, b, _ in sites):
        if any(a and b for a, b, _ in sites):
            pending.append(f"{first} / {second}: F(ab')₂ hinge disulfides require both EU C226 and C229.")
        return []
    return [Candidate(a, b, 'predicted', f"Paired F(ab')₂ hinges · {accession} EU C{position}")
            for a, b, position in sites if a and b]


def _unique_ch3(chain: Region) -> Region:
    domains = [d for d in chain['domains'] if d['type'] == 'CH3' and d['confidence'] == 'high']
    return domains[0] if len(domains) == 1 else {}


def _fc_hinge_candidates(first: str, second: str, left: tuple[Region, Region, Region],
                         right: tuple[Region, Region, Region], hinges: dict[int, Region],
                         pending: list[str]) -> list[Candidate]:
    h1, ch2a, _ = left
    h2, ch2b, _ = right
    a, b = hinges.get(h1['id'], {}), hinges.get(h2['id'], {})
    references = [eu.get('reference', h.get('_hinge_accession', '')) for eu, h in ((a, h1), (b, h2))]
    profiles = [domain.get('profile', '').partition('_')[0] for domain in (ch2a, ch2b)]
    accessions = [_CANONICAL_ACCESSION.get(ref, ref) for ref in (*references, *profiles)]
    known_subclasses = _HINGE_EU.keys() | _REVIEW_SUBCLASSES.keys()
    known_profiles = all(ref in known_subclasses for ref in accessions)
    mixed = known_profiles and len(set(accessions)) > 1
    if mixed:
        pending.append(f'{first} / {second}: mixed-subclass Fc requires review (hinge/CH2: '
                       f'{references[0]}/{profiles[0]} and {references[1]}/{profiles[1]}).')
    review_subclasses = sorted({_REVIEW_SUBCLASSES[ref] for ref in references if ref in _REVIEW_SUBCLASSES})
    if review_subclasses:
        pending.append(f'{first} / {second}: {" / ".join(review_subclasses)} Fc hinge disulfides require review.')
        return []
    accession = accessions[0]
    positions = _HINGE_EU.get(accession, ())
    if not known_profiles or not positions or accessions[1] != accession:
        if any(references):
            pending.append(f'{first} / {second}: Fc hinge disulfides require review; compatible hinge references were not resolved.')
        return []
    sites = [(_eu_site(first, h1, a, position), _eu_site(second, h2, b, position), position) for position in positions]
    complete = all(left and right for left, right, _ in sites)
    result = []
    for x, y, position in sites:
        if x and y and (not mixed or complete):
            result.append(Candidate(x, y, 'predicted' if mixed else 'canonical',
                                    f'Paired Fc hinge modules · {accession} EU C{position}'))
        elif not x or not y:
            pending.append(f'{first} / {second}: Fc hinge EU {position} disulfide requires review.')
    return result


CHARGE_ROLE = re.compile(r'^(DDKK|ARTS3)-(pos|neg)(?:-[DEKR])?$')
CHARGE_DESIGN_NAMES = {'DDKK': 'DD-KK', 'ARTS3': 'ART-S3'}


def charge_role_family(role: str | None) -> tuple[str, str] | None:
    """Split a CH3 charge role into family and sign, dropping its background suffix."""
    match = CHARGE_ROLE.match(role or '')
    return (match[1], match[2]) if match else None


def fc_pairing_role(eu: Region, *, allow_unpaired_artig: bool = False) -> str | None:
    role = eu.get('pairing_role')
    if role or eu.get('alternate_reference'):
        return role
    changes = {sub['name'] for sub in eu.get('substitutions', ())}
    # EU356 is D in the IgG1 G1m1 allotype and E in nG1m1 / IgG4; EU409 is K in IgG1 and R in IgG4.
    positive = next((residue for residue in 'DE' if f'{residue}356K' in changes), None)
    negative = next((residue for residue in 'KR' if f'{residue}409D' in changes), None)
    roles = []
    if positive and 'D399K' in changes:
        roles.append(f'DDKK-pos-{positive}')
    if negative and 'K392D' in changes:
        roles.append(f'DDKK-neg-{negative}')
    if allow_unpaired_artig and positive and 'D399K' not in changes:
        roles.append(f'ARTS3-pos-{positive}')
    if allow_unpaired_artig and 'K439E' in changes:
        roles.append('ARTS3-neg')
    return roles[0] if len(roles) == 1 else None


NONCOVALENT_ROLES = (('ZW1-A', 'ZW1-B', 'ZW1'), ('EW-RVT-A', 'EW-RVT-B', 'EW-RVT'))


def fc_pair_design(roles: list[str | None]) -> str | None:
    """Name the heterodimer design of two CH3 roles. Charge designs pair by family and sign,
    never by background suffix: an nG1m1 IgG1 pairs DDKK-pos-E with DDKK-neg-K."""
    for first, second, family in NONCOVALENT_ROLES:
        if set(roles) == {first, second}:
            return family
    if frozenset(roles) == frozenset(('KIH-knob', 'KIH-hole')):
        return 'KiH'
    families = [charge_role_family(role) for role in roles]
    if len(families) != 2 or any(family is None for family in families):
        return None
    names = {family[0] for family in families if family}
    signs = {family[1] for family in families if family}
    return CHARGE_DESIGN_NAMES[names.pop()] if len(names) == 1 and signs == {'pos', 'neg'} else None


def _resolved_non_cysteine(eu: Region, position: int) -> bool:
    sites = [site['observed'] for site in eu.get('residues', ()) if site['eu'] == position]
    return not eu.get('alternate_reference') and len(sites) == 1 and sites[0] in 'ADEFGHIKLMNPQRSTVWY'


def _fc_candidates(chains: dict[str, Region], pairs: list[Region], hinges: dict[int, Region],
                   pending: list[str]) -> list[Candidate]:
    fc = {name: module for name, chain in chains.items() if (module := _fc_modules(chain))}
    ch3 = {name: domain for name, chain in chains.items() if (domain := _unique_ch3(chain))}
    result = []
    for pair in pairs:
        first, second = pair['chains'] if 'chains' in pair else (pair['knob'], pair['hole'])
        if first in fc and second in fc:
            result.extend(_fc_hinge_candidates(first, second, fc[first], fc[second], hinges, pending))
        elif first in fc or second in fc:
            pending.append(f'{first} / {second}: Fc hinge disulfides require review; one hinge could not be resolved.')
        left, right = ch3.get(first, {}), ch3.get(second, {})
        a, b = left.get('eu', {}), right.get('eu', {})
        design = fc_pair_design([fc_pairing_role(eu, allow_unpaired_artig=True) for eu in (a, b)])
        sites = [(_eu_site(first, left, a, p), _eu_site(second, right, b, q), p, q)
                 for p, q in ((354, 349), (349, 354))]
        resolved = [(x, y, p, q) for x, y, p, q in sites if x and y]
        if len(resolved) == 1:
            x, y, p, q = resolved[0]
            if not (_resolved_non_cysteine(a, q) and _resolved_non_cysteine(b, p)):
                pending.append(f'{first} / {second}: CH3 disulfide requires review; EU C354 and C349 not uniquely resolved.')
                continue
            source = f'Complementary {design} CH3 roles' if design else 'Paired CH3 domains with complementary cysteines'
            result.append(Candidate(x, y, 'predicted', f'{source} · EU C{p} / C{q}'))
        elif (any(x or y for x, y, _, _ in sites) or any(
            eu.get('alternate_reference') and any(cysteine_chain_positions(eu, position) for position in (349, 354))
            for eu in (a, b)
        )):
            pending.append(f'{first} / {second}: {design or "Candidate"} CH3 disulfide requires review; EU C354 and C349 not uniquely resolved.')
    return result


def resolve_disulfides(sequences: dict[str, str], chains: dict[str, Region], final: dict[int, str],
                       partners: dict[int, list[int]], fc_pairs: list[Region], upper_hinges: dict[int, UpperHinge],
                       local_hinges: dict[int, Region], pending: list[str]) -> list[Region]:
    candidates = _fab_candidates(chains, sequences, partners, upper_hinges, local_hinges, pending)
    candidates += _fab2_hinge_candidates(chains, sequences, partners, local_hinges, pending)
    candidates += _fc_candidates(chains, fc_pairs, local_hinges, pending)
    # Count physical sites, not (site, domain) tuples, and refuse all competitors rather than taking the first.
    occupied = Counter((site.chain, site.position) for pair in candidates for site in pair[:2])
    result = []
    for first, second, evidence, source in candidates:
        a, b = _endpoint(first, chains, sequences, final), _endpoint(second, chains, sequences, final)
        if (not a or not b or first.domain == second.domain or occupied[first.chain, first.position] != 1
                or occupied[second.chain, second.position] != 1):
            pending.append(f'Disulfide endpoints require review: {first.chain} C{first.position} / {second.chain} C{second.position}.')
            continue
        # AbML uses shared partner references for drawing, but the original variable and constant
        # pairings are computed separately; a residue bond does not establish a Fab pairing.
        for left, right in ((first.domain, second.domain), (second.domain, first.domain)):
            linked = partners.setdefault(left, [])
            if right not in linked:
                linked.append(right)
        result.append({'left': a, 'right': b, 'evidence': evidence, 'source': source})
    return result


def scfab_domain_pairs(domains: list[Region]) -> list[tuple[int, int, int, int]]:
    pairs = []
    for index in range(len(domains) - 4):
        first, constant = domains[index:index + 2]
        linker_index = index + 2
        gap = domains[linker_index]
        if (constant['type'] == 'CH1' and gap.get('_hinge_accession') in ('P01857', 'Y14737')
                and 5 <= gap['end'] - gap['start'] + 1 <= 6):
            linker_index += 1
        if linker_index + 2 >= len(domains):
            continue
        linker, second, other_constant = domains[linker_index:linker_index + 3]
        shape = tuple(domain['type'] for domain in (first, constant, linker, second, other_constant))
        if (shape not in (('VH', 'CH1', 'L', 'VL', 'CL'), ('VL', 'CL', 'L', 'VH', 'CH1'))
                or linker['end'] - linker['start'] + 1 < 24
                or any('split' in domain or domain['confidence'] != 'high' for domain in (first, constant, second, other_constant))):
            continue
        heavy, light = ((first, constant), (second, other_constant)) if shape[0] == 'VH' else ((second, other_constant), (first, constant))
        pairs.append((heavy[0]['id'], light[0]['id'], heavy[1]['id'], light[1]['id']))
    return pairs


def _fv_endpoint(name: str, domain: Region, position: int, numbering: dict[int, Region],
                 occupied: set[tuple[str, int]], regions: dict[str, Region],
                 sequences: dict[str, str], final: dict[int, str]) -> Region | None:
    domain_id = domain['id']
    matches = [residue for residue in numbering.get(domain_id, {}).get('residues', ())
               if residue['position'] == position and not residue['insertion']]
    if len(matches) != 1 or matches[0]['observed'] != 'C':
        return None
    chain_position = domain['start'] + matches[0]['domain_position'] - 1
    if (name, chain_position) in occupied:
        return None
    return _endpoint(Site(name, domain_id, chain_position), regions, sequences, final)


def fv_engineered_disulfides(chains: list[Region], sequences: dict[str, str], final: dict[int, str],
                             partners: dict[int, list[int]], annotations: list[Region], existing: list[Region],
                             pending: list[str] | None = None) -> list[Region]:
    """Predict bonds at exact Kabat sites in uniquely paired VH/VL domains."""
    numbering = {record['domain_id']: mapping for record in annotations
                 for mapping in record.get('variable_numbering', ()) if mapping['scheme'] == 'Kabat'}
    occupied = {(site['chain'], site['chainPosition']) for bond in existing for site in (bond['left'], bond['right'])}
    regions = {chain['name']: chain for chain in chains}
    domains = {domain['id']: (name, domain) for name, chain in regions.items()
               for domain in chain['domains'] if 'split' not in domain}

    notices = pending if pending is not None else []
    result = []
    for vh_id, (vh_name, vh) in domains.items():
        peers = partners.get(vh_id, ())
        if vh['type'] != 'VH' or len(peers) != 1 or peers[0] not in domains:
            continue
        vl_id = peers[0]
        vl_name, vl = domains[vl_id]
        if vl['type'] != 'VL':
            continue
        topology = 'intrachain' if vh_name == vl_name else 'interchain'
        for heavy_position, light_position in ((44, 100), (105, 43), (100, 50)):
            left = _fv_endpoint(vh_name, vh, heavy_position, numbering, occupied, regions, sequences, final)
            right = _fv_endpoint(vl_name, vl, light_position, numbering, occupied, regions, sequences, final)
            if not left or not right:
                continue
            if partners.get(vl_id) != [vh_id]:
                notices.append(f'{vh_name} / {vl_name}: shared VL dsFv cysteines require review.')
                continue
            if heavy_position == 100:
                notices.append(f'{vh_name} / {vl_name}: Kabat VH100C / VL50C is a CDR-adjacent candidate only.')
                continue
            result.append({
                'left': left,
                'right': right,
                'evidence': 'predicted',
                'source': f'Paired {topology} Fv · Kabat VH{heavy_position}C / VL{light_position}C',
            })
            occupied.update((site['chain'], site['chainPosition']) for site in (left, right))
    return result


def _hinge_risk(domain: int, eu: dict) -> Iterator[tuple[int, int, str]]:
    if eu.get('reference') in {'P01861', 'P01861-1'}:
        for site in eu['residues']:
            if site['eu'] == 228 and site['observed'] == 'S':
                yield domain, site['domain_position'], 'IGG4-FAE-RISK'


def cysteine_findings(sequences: dict[int, str], records: list[dict], bonds: list[dict]) -> Iterator[tuple[int, int, str]]:
    """Account for resolved endpoints and conserved sites in physical domain coordinates."""
    occupied = {(site['domainId'], site['position']) for bond in bonds for site in (bond['left'], bond['right'])}
    constants = {'CH1': {144, 200}, 'CH2': {261, 321}, 'CH3': {367, 425}, 'CL': {134, 194}}
    by_id = {record['domain_id']: record for record in records}
    for domain, sequence in sequences.items():
        record = by_id.get(domain, {})
        kind = record.get('domain_type')
        eu = record.get('eu') or {}
        if eu.get('alternate_reference') or 'X' in sequence:
            continue
        if kind == 'H':
            yield from _hinge_risk(domain, eu)
        conserved = {site['domain_position'] for site in eu.get('residues', ())
                     if site['eu'] in constants.get(kind, ()) and not site.get('insertion')}
        conserved.update(site['domain_position'] for m in record.get('variable_numbering', ()) if m['scheme'] == 'IMGT'
                         for site in m['residues'] if site['position'] in (23, 104) and not site['insertion'])
        if (kind in constants or kind in {'VH', 'VL', 'VHH'}) and len(conserved) != 2:
            continue
        if kind == 'VHH':
            extra = [i for i, aa in enumerate(sequence, 1) if aa == 'C' and i not in conserved and (domain, i) not in occupied]
            positions = {r['domain_position']: r['position'] for m in record['variable_numbering']
                         if m['scheme'] == 'IMGT' for r in m['residues']}
            if len(extra) == 2 and 27 <= positions.get(extra[0], 0) <= 55 and 105 <= positions.get(extra[1], 0) <= 117:
                yield domain, extra[0], 'VHH-INTRADOMAIN-CANDIDATE'
                occupied.update((domain, i) for i in extra)
        for pos, residue in enumerate(sequence, 1):
            if pos in conserved and residue != 'C':
                yield domain, pos, 'MISSING-INTRACHAIN-CYS'
            elif pos not in conserved and residue == 'C' and (domain, pos) not in occupied:
                yield domain, pos, 'UNPAIRED-FREE-CYS'
