"""Reference-relative numbering of existing human antibody constant domains."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import replace
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .recognize import Hit, ReferenceSplitPart

# Module boundaries follow the HMM library, so IgG4 CH3 begins one position
# earlier than the CH3 module used for the other subclasses.
EU_MODULES = {
    'P01857': (232, 342),
    'P01859': (231, 342),
    'P01860': (232, 342),
    'P01861': (232, 341),
    # Optional explicit REM profile. This never substitutes for an IgG1 HMM hit.
    'Y14737': (232, 342),
}
# IMGT Hu_IGKCnber / Hu_IGLCnber. Eu's light chain is kappa. The lambda
# table uses Kabat instead, and its first coordinate is 107A.
LAMBDA_CL_ACCESSIONS = frozenset({'P0CG04', 'P0DOY2', 'P0DOY3', 'A0M8Q6'})
CL_POSITIONS = {
    'P01834': tuple(range(108, 215)),
    **dict.fromkeys(LAMBDA_CL_ACCESSIONS, (*range(107, 169), *range(170, 201), *range(203, 216))),
}
# Mature UniProt CL modules and their pinned SHA-256 digests.
CL_REFERENCES = {
    'P01834_CL': (
        ('RTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQD'
         'SKDSTYSLSSTLTLSKADYEKHKVYACEVTHQGLSSPVTKSFNRGEC'),
        'd591c34db571eedb43a8703ef3c4eec2b68b12c0a614bbc8f8a8e7d42febb272',
    ),
    'P0CG04_CL': (
        ('GQPKANPTVTLFPPSSEELQANKATLVCLISDFYPGAVTVAWKADGSPVKAGVETTKPSK'
         'QSNNKYAASSYLSLTPEQWKSHRSYSCQVTHEGSTVEKTVAPTECS'),
        'bd20a21a242db2b85bd3d1e9eb7985db8c6763865253e5695380047d04279dca',
    ),
    'P0DOY2_CL': (
        ('GQPKAAPSVTLFPPSSEELQANKATLVCLISDFYPGAVTVAWKADSSPVKAGVETTTPSK'
         'QSNNKYAASSYLSLTPEQWKSHRSYSCQVTHEGSTVEKTVAPTECS'),
        'c8527780068ed3a3d76646e2b203350b3d44f755e1cc7838b676533db72bcc88',
    ),
    'P0DOY3_CL': (
        ('GQPKAAPSVTLFPPSSEELQANKATLVCLISDFYPGAVTVAWKADSSPVKAGVETTTPSK'
         'QSNNKYAASSYLSLTPEQWKSHKSYSCQVTHEGSTVEKTVAPTECS'),
        '0d50632346799b4c292bd08dd280e716cc170ffa9134dfe45804c2bd56fdd822',
    ),
    'A0M8Q6_CL': (
        ('GQPKAAPSVTLFPPSSEELQANKATLVCLVSDFNPGAVTVAWKADGSPVKVGVETTKPSK'
         'QSNNKYAASSYLSLTPEQWKSHRSYSCRVTHEGSTVEKTVAPAECS'),
        '6e113c8a829ab540f7135d17c9fdafbd360eee0124daf9fceb3a6e174009452d',
    ),
}
AMINO_ACIDS = frozenset('ACDEFGHIKLMNPQRSTVWY')

# IDs and display metadata correspond to the editor's ABML_PRESETS.
IGG1_FC = frozenset({'P01857', 'Y14737'})
IGG4_FC = frozenset({'P01861'})
NEW_FC_PAIR_ROLES = frozenset({'ZW1-A', 'ZW1-B', 'EW-RVT-A', 'EW-RVT-B'})
COMPOSITE_FC_PRESETS = ('IHH-AAA', 'QL', 'LPLIL')
NEW_CH2_RULES = (
    ('FES', '*', 'NOFCGR', ('L234F', 'L235E', 'P331S')),
    ('FEA', '*', 'NOFCGR', ('L234F', 'L235E', 'D265A')),
    ('DAPA', '*', 'NOFCGR', ('D265A', 'P329A')),
    ('LALAPA', '*', 'NOFCGR', ('L234A', 'L235A', 'P329A')),
    ('L235E-P329G', '*', 'NOFCGR', ('L235E', 'P329G')),
    ('FALA-P329G', '*', 'NOFCGR', ('F234A', 'L235A', 'P329G')),
    ('LALAGA', '*', 'NOFCGR', ('L234A', 'L235A', 'G237A')),
    ('AEASS', '*', 'NOFCGR', ('L234A', 'L235E', 'G237A', 'A330S', 'P331S')),
    ('D265A', '*', 'NOFCGR', ('D265A',)),
    ('DE', '*', 'ENHANCEFCGR', ('S239D', 'I332E')),
    ('DLE', '*', 'ENHANCEFCGR', ('S239D', 'A330L', 'I332E')),
    ('GAALIE', '*', 'ENHANCEFCGR', ('G236A', 'A330L', 'I332E')),
    ('GASDALIE', '*', 'ENHANCEFCGR', ('G236A', 'S239D', 'A330L', 'I332E')),
    ('SELF', '*', 'ENHANCEFCGR2B', ('S267E', 'L328F')),
    ('LPLIL-CH2', '*', 'ENHANCEFCGR', ('F243L', 'R292P', 'Y300L', 'V305I')),
    ('QL-CH2', '*', 'ENHANCEFCRN', ('T250Q',)),
)
NEW_CH3_RULES = (
    ('HEXABODY-E430G', '*', 'ENHANCECDC', ('E430G',)),
    ('HEXABODY-E345R', '*', 'ENHANCECDC', ('E345R',)),
    ('LPLIL-CH3', '*', 'ENHANCEFCGR', ('P396L',)),
    ('IgG4-R409K', '*', 'STABILIZATION', ('R409K',)),
    ('GKdel', '*', 'OTHER', ('G446del', 'K447del')),
    ('QL-CH3', '*', 'ENHANCEFCRN', ('M428L',)),
    ('N434A', '*', 'ENHANCEFCRN', ('N434A',)),
    ('ZW1-A', '*', 'OTHER', ('T350V', 'L351Y', 'F405A', 'Y407V')),
    ('ZW1-B', '*', 'OTHER', ('T350V', 'T366L', 'K392L', 'T394W')),
    ('EW-RVT-A', '*', 'OTHER', ('K360E', 'K409W')),
    ('EW-RVT-B', '*', 'OTHER', ('Q347R', 'D399V', 'F405T')),
)
IGG4_ONLY_PRESETS = frozenset({'L235E', 'L235E-P329G', 'FALA-P329G', 'IgG4-R409K'})
IGG1_ONLY_PRESETS = frozenset(identifier for identifier, *_ in (*NEW_CH2_RULES, *NEW_CH3_RULES)
                             if identifier not in IGG4_ONLY_PRESETS | {'D265A', 'GKdel', 'QL-CH2', 'QL-CH3', 'N434A'})

PRESET_RULES = {
    'CH2': (
        ('YTE', '*', 'ENHANCEFCRN', ('M252Y', 'S254T', 'T256E')),
        ('LALAPG', '*', 'NOFCGR', ('L234A', 'L235A', 'P329G')),
        ('LALA', '*', 'NOFCGR', ('L234A', 'L235A')),
        ('P329G', '*', 'NOFCGR', ('P329G',)),
        ('FALA', '*', 'NOFCGR', ('F234A', 'L235A')),
        ('L235E', '*', 'NOFCGR', ('L235E',)),
        ('N297A', '!', None, ('N297A',)),
        ('N297G', '!', None, ('N297G',)),
        ('N297Q', '!', None, ('N297Q',)),
        ('IHH-AAA-CH2', '*', 'REDUCEFCRN', ('I253A', 'H310A')),
        *NEW_CH2_RULES,
    ),
    'CH3': (
        ('LS', '*', 'ENHANCEFCRN', ('M428L', 'N434S')),
        ('RF', '*', 'NOPROTEINA', ('H435R', 'Y436F')),
        ('KIH-knob', '>', None, ('T366W',)),
        ('KIH-hole', '@', None, ('T366S', 'L368A', 'Y407V')),
        ('KIH-S354C', '*', 'DISULFIDE', ('S354C',)),
        ('KIH-Y349C', '*', 'DISULFIDE', ('Y349C',)),
        ('cFAE-F405L', '*', 'OTHER', ('F405L',)),
        ('cFAE-K409R', '*', 'OTHER', ('K409R',)),
        ('cFAE-F405L-R409K', '*', 'OTHER', ('F405L', 'R409K')),
        ('IHH-AAA-CH3', '*', 'REDUCEFCRN', ('H435A',)),
        ('K447del', '*', 'OTHER', ('K447del',)),
        # One rule per background residue: EU356 is D in the IgG1 G1m1 allotype and E in
        # nG1m1 / IgG4; EU409 is K in IgG1 and R in IgG4. DD-KK precedes the ART-S3 subset.
        ('DDKK-pos-D', '+', None, ('D356K', 'D399K')),
        ('DDKK-pos-E', '+', None, ('E356K', 'D399K')),
        ('DDKK-neg-K', '_', None, ('K392D', 'K409D')),
        ('DDKK-neg-R', '_', None, ('K392D', 'R409D')),
        ('ARTS3-pos-D', '+', None, ('D356K',)),
        ('ARTS3-pos-E', '+', None, ('E356K',)),
        ('ARTS3-neg', '_', None, ('K439E',)),
        *NEW_CH3_RULES,
    ),
}
# Hinge presets are listed per reference; see _domain_preset_rules.
IGG1_HINGE_PRESET_RULES = (
    ('C220S', '*', 'OTHER', ('C220S',)),
    ('H-upper-del', '*', 'OTHER', ('E216del', 'P217del', 'K218del', 'S219del', 'C220del')),
)
IGG4_HINGE_PRESET_RULES = (('S228P', '*', 'STABILIZATION', ('S228P',)),)
KIH_ROLE_PRESETS = frozenset({'KIH-knob', 'KIH-hole'})
IGG1_LOWER_HINGE_REFERENCE = 'PELLGGPS'
IGG4_CANONICAL_GAP = re.compile(r'(?:PE[ACDEFGHIKLMNPQRSTVWY]{2}|PP[VA]A)(?:GPS|APS|GPD(?=VFLF))')
IGG1_CANONICAL_GAP = re.compile(r'P[EP][ACDEFGHIKLMNPQRSTVWY]{2}[GA](?:PS|[ACDEFGHIKLMNPQRSTVWY]{2}(?=VFLF))')
AMBIGUOUS_CYSTEINE_SITES = {
    ('CH1', frozenset({'P01859_CH1', 'P01861_CH1'})): 131,
}
LAMBDA_PROFILES = frozenset(f'{accession}_CL' for accession in LAMBDA_CL_ACCESSIONS)
CH3_TAIL_ANCHORS = {'P01857': 'P', 'Y14737': 'P', 'P01859': 'P', 'P01860': 'P', 'P01861': 'L'}


def eu_positions(accession: str, kind: str, length: int) -> list[int]:
    if kind == 'CL':
        return list(CL_POSITIONS[accession][:length])
    ch2, ch3 = EU_MODULES[accession]
    first = {'CH1': 118, 'CH2': ch2, 'CH3': ch3}[kind]
    positions = range(first, first + length)
    if accession == 'P01859' and kind == 'CH2':
        # Engineering EU convention: the IgG2 lower hinge lacks G236.
        return [position + (position >= 236) for position in positions]
    return list(positions)


def _cl_consensus(block: bytes) -> bytes:
    # HMMER3/f match rows have 20 emissions, MAP, CONS, RF, MM, and CS.
    rows = re.findall(rb'^[ \t]+(\d+[ \t]+[^\r\n]+)', block, re.MULTILINE)
    residues = []
    for index, row in enumerate(rows, 1):
        fields = row.split()
        if len(fields) != 26 or int(fields[0]) != index or len(fields[22]) != 1:
            return b''
        residues.append(fields[22])
    return b''.join(residues).upper()


def _recover_cl_references(hmm: bytes, missing: set[str]) -> dict[str, str]:
    if not missing:
        return {}
    names = {name.encode('ascii'): name for name in missing}
    consensus = {}
    for block in re.split(rb'^//[ \t]*\r?$', hmm, flags=re.MULTILINE):
        match = re.search(rb'^NAME[ \t]+(\S+)[ \t]*\r?$', block, re.MULTILINE)
        if not match or match[1] not in names:
            continue
        name = names[match[1]]
        consensus[name] = b'' if name in consensus else _cl_consensus(block)
    recovered = {}
    for name, observed in consensus.items():
        sequence, digest = CL_REFERENCES[name]
        if observed == sequence.encode('ascii') and hashlib.sha256(observed).hexdigest() == digest:
            recovered[name] = sequence
    return recovered


def read_eu_references(path: Path, database: Path, profile_types: dict[str, str]) -> dict[str, str]:
    bundle = json.loads(path.read_bytes())
    hmm = database.read_bytes()
    if not isinstance(bundle, dict) or bundle.get('hmm_sha256') != hashlib.sha256(hmm).hexdigest():
        raise ValueError('EU reference file does not match this HMM database.')
    references = bundle.get('references')
    if not isinstance(references, dict) or not references:
        raise ValueError('EU reference file requires a non-empty reference map.')
    for name, sequence in references.items():
        accession, _, kind = name.partition('_')
        supported = accession in CL_POSITIONS if kind == 'CL' else accession in EU_MODULES and kind in {'CH1', 'CH2', 'CH3'}
        if (not supported or profile_types.get(name) != kind or not isinstance(sequence, str)
                or not re.fullmatch('[ACDEFGHIKLMNPQRSTVWY]{90,120}', sequence)
                or kind == 'CL' and len(sequence) != len(CL_POSITIONS[accession])):
            raise ValueError(f'Invalid EU reference profile: {name}.')
    missing = {name for name in CL_REFERENCES if profile_types.get(name) == 'CL' and name not in references}
    references.update(_recover_cl_references(hmm, missing))
    return references


def alignment_evidence(reference: str, query: str) -> tuple[list[int | None], list[int]]:
    mapping, deletions, _ = _alignment(reference, query)
    return mapping, deletions


def _alignment(reference: str, query: str) -> tuple[list[int | None], list[int], list[set[int | None]]]:
    """Find invariant residue mappings and deletions across optimal alignments."""
    if reference == query:
        return list(range(len(query))), [], []
    n, m = len(reference), len(query)
    gap = -4
    scores = [[gap * j for j in range(m + 1)]]
    for i, ref_residue in enumerate(reference, 1):
        previous = scores[-1]
        row = [gap * i]
        for j, query_residue in enumerate(query, 1):
            diagonal = previous[j - 1] + (3 if ref_residue == query_residue else -2)
            row.append(max(diagonal, previous[j] + gap, row[-1] + gap))
        scores.append(row)

    positions = [set() for _ in query]
    matches = set()
    seen = {(n, m)}
    stack = [(n, m)]
    while stack:
        i, j = stack.pop()
        score = scores[i][j]
        predecessors = []
        if i and j and score == scores[i - 1][j - 1] + (3 if reference[i - 1] == query[j - 1] else -2):
            positions[j - 1].add(i - 1)
            matches.add(i - 1)
            predecessors.append((i - 1, j - 1))
        if j and score == scores[i][j - 1] + gap:
            positions[j - 1].add(None)
            predecessors.append((i, j - 1))
        if i and score == scores[i - 1][j] + gap:
            predecessors.append((i - 1, j))
        for predecessor in predecessors:
            if predecessor not in seen:
                seen.add(predecessor)
                stack.append(predecessor)
    mapping = [next(iter(options)) if len(options) == 1 else None for options in positions]
    anchored = [index for index in mapping if index is not None]
    deletions = [index for index in range(anchored[0] + 1, anchored[-1]) if index not in matches] if anchored else []
    return mapping, deletions, positions


def alignment_positions(reference: str, query: str) -> list[int | None]:
    return alignment_evidence(reference, query)[0]


def _context_preference(hit: Hit, previous: Hit | ReferenceSplitPart | None, references: dict[str, str],
                        candidates: list[Hit], context_hits: list[Hit | ReferenceSplitPart] | None) -> Hit | None:
    if not (hit.kind == 'CH3' and previous and previous.kind == 'CH2' and previous.high_confidence
            and previous.profile in references and 0 <= hit.start - previous.end <= 3):
        return None
    compatible = [candidate for candidate in candidates if abs(candidate.start - hit.start) <= 1 and candidate.end == hit.end]
    if compatible and context_hits is not None:
        context_hits.append(previous)
    return next((candidate for candidate in compatible
                 if candidate.profile.partition('_')[0] == previous.profile.partition('_')[0]), None)


def _record_consensus_cysteine(annotation: dict, hit: Hit, candidates: list[Hit], sequence: str,
                               references: dict[str, str], consensus: dict[int, int]) -> None:
    profiles = frozenset(candidate.profile for candidate in [hit, *candidates])
    position = 214 if hit.kind == 'CL' and profiles <= LAMBDA_PROFILES else AMBIGUOUS_CYSTEINE_SITES.get((hit.kind, profiles))
    if position is None:
        return
    sites = cysteine_chain_positions(annotation, position)
    if len(sites) == 1 and all(
        cysteine_chain_positions(map_eu(sequence[c.start:c.end], c, references) or {}, position) == sites for c in candidates
    ):
        consensus[position] = sites[0]


def annotate_eu(sequence: str, hit: Hit, raw_hits: list[Hit], references: dict[str, str],
                previous: Hit | ReferenceSplitPart | None = None, *,
                context_hits: list[Hit | ReferenceSplitPart] | None = None,
                consensus_cysteines: dict[int, int] | None = None) -> dict | None:
    if not hit.high_confidence or hit.model_span is None:
        return None
    candidates = [candidate for candidate in raw_hits if candidate.kind == hit.kind
                  and candidate.profile != hit.profile and candidate.profile in references
                  and candidate.high_confidence and candidate.model_span is not None
                  and hit.score - candidate.score <= 6
                  and 5 * (min(hit.end, candidate.end) - max(hit.start, candidate.start)) >= 4 * (hit.end - hit.start)]
    domain_start = hit.start
    exact = [candidate for candidate in [hit, *candidates]
             if candidate.end == hit.end and abs(candidate.start - hit.start) <= (hit.kind == 'CH3')
             and sequence[candidate.start:candidate.end] == references[candidate.profile][slice(*candidate.model_span)]]
    if len(exact) == 1:
        hit, = exact
        candidates = []
    else:
        # An adjacent CH2 can break a near tie, but does not prove that both
        # domains use the same subclass. Keep the alternate visible.
        preferred = _context_preference(hit, previous, references, candidates, context_hits)
        if preferred:
            candidates = [hit, *(candidate for candidate in candidates if candidate is not preferred)]
            hit = preferred
    alternate = max(candidates, key=lambda candidate: (candidate.score, candidate.profile), default=None)
    if hit.start < domain_start:
        first, last = hit.model_span
        hit = replace(hit, start=domain_start, model_span=(first + domain_start - hit.start, last))
    annotation = map_eu(sequence[hit.start:hit.end], hit, references)
    if annotation is None:
        return None
    annotation['alternate_reference'] = alternate.profile if alternate else None
    if candidates and consensus_cysteines is not None:
        _record_consensus_cysteine(annotation, hit, candidates, sequence, references, consensus_cysteines)
    if hit.kind == 'CH3':
        role = fc_role(annotation)
        if role and all(fc_role(map_eu(sequence[candidate.start:candidate.end], candidate, references)) == role
                        for candidate in candidates):
            annotation['pairing_role'] = role
    return annotation


def cysteine_chain_positions(annotation: dict[str, Any], position: int) -> list[int]:
    return [site['chain_position'] for site in annotation.get('residues', ())
            if site['eu'] == position and site['observed'] == 'C']


def igg4_cfae_sites(annotation: dict[str, Any]) -> tuple[str, ...]:
    if annotation.get('reference') != 'P01861' or annotation.get('alternate_reference'):
        return ()
    sites = []
    for position, reference in ((405, 'F'), (409, 'R')):
        matches = [site for site in annotation.get('residues', ()) if site['eu'] == position]
        if len(matches) != 1 or matches[0]['reference'] != reference:
            return ()
        sites.append(matches[0]['observed'])
    return tuple(sites)


def fc_roles(annotation: dict[str, Any] | None) -> list[str]:
    if not annotation:
        return []
    changes = {substitution['name'] for substitution in annotation.get('substitutions', ())}
    roles = [name for name, _, _, signature in PRESET_RULES['CH3']
             if name in KIH_ROLE_PRESETS and changes.issuperset(signature)]
    accession = annotation.get('reference')
    if accession in IGG1_FC:
        roles.extend(name for name, _, _, signature in NEW_CH3_RULES
                     if name in NEW_FC_PAIR_ROLES and changes.issuperset(signature))
        roles.extend(f'cFAE-{change}' for change in ('F405L', 'K409R') if change in changes)
    elif accession == 'P01861' and igg4_cfae_sites(annotation) == ('L', 'K'):
        roles.append('cFAE-F405L-R409K')
    return roles


def fc_role(annotation: dict[str, Any] | None) -> str | None:
    roles = fc_roles(annotation)
    return roles[0] if len(roles) == 1 else None


def _map_segment(segment: str, query: str, positions: list[int], canonical_gap: bool
                 ) -> tuple[list[int | None], list[int], list[dict]]:
    if canonical_gap:
        # The shortened motif is anchored by P232 and either P238/S239 or the
        # conserved V240–F243 flank. Place its single-residue gap at EU 236.
        suffix, deletions, candidates = _alignment(segment[8:], query[7:])
        mapping = [0, 1, 2, 3, 5, 6, 7, *(i + 8 if i is not None else None for i in suffix)]
        deletion_indices = [4, *(i + 8 for i in deletions)]
    else:
        mapping, deletion_indices, candidates = _alignment(segment, query)
    offset = 8 if canonical_gap else 0
    ambiguities = [
        {'domain_position': i, 'candidates': sorted(positions[k + offset] for k in options if k is not None),
         'possible_insertion': None in options}
        for i, options in enumerate(candidates, 8 if canonical_gap else 1) if len(options) > 1
    ]
    _repeat_display(segment, query, positions, ambiguities)
    return mapping, deletion_indices, ambiguities


def _repeat_display(segment: str, query: str, positions: list[int], events: list[dict]) -> None:
    # Only adjacent, sliding pairs spanning an identical run represent a single repeat loss.
    for i, event in enumerate(events):
        sites = event['candidates']
        if event['possible_insertion'] or len(sites) != 2 or sites[1] != sites[0] + 1:
            continue
        if i + 1 < len(events) and sites[1] in events[i + 1]['candidates']:
            continue
        left = positions.index(sites[0])
        if segment[left] == segment[left + 1]:
            observed = query[event['domain_position'] - 1]
            if observed == segment[left]:
                event['display_deletion'] = sites[1]
            else:
                event['replacement'] = f'{segment[left]}→{observed}'


def map_eu(query: str, hit: Hit, references: dict[str, str]) -> dict[str, Any] | None:
    if hit.model_span is None:
        return None
    reference = references[hit.profile]
    first, last = hit.model_span
    accession = hit.profile.partition('_')[0]
    reference_positions = eu_positions(accession, hit.kind, len(reference))
    if not (0 <= first < last <= len(reference_positions) == len(reference)) or abs(len(query) - (last - first)) > 16:
        return None
    segment = reference[first:last]
    positions = reference_positions[first:last]
    canonical_gap = (hit.kind == 'CH2' and positions[:8] == list(range(232, 240)) and (
        (accession in IGG1_FC and segment.startswith(IGG1_LOWER_HINGE_REFERENCE) and IGG1_CANONICAL_GAP.match(query) is not None)
        or (accession == 'P01861' and segment.startswith('PEFLGGPS') and IGG4_CANONICAL_GAP.match(query) is not None)))
    mapping, deletion_indices, ambiguities = _map_segment(segment, query, positions, canonical_gap)
    identical = sum(index is not None and segment[index] == residue for index, residue in zip(mapping, query))
    if identical / max(len(segment), len(query)) < 0.75:
        return None

    residues = []
    substitutions = []
    for i, (index, observed) in enumerate(zip(mapping, query), hit.start + 1):
        if index is None:
            continue
        position = positions[index]
        expected = segment[index]
        site = {'chain_position': i, 'eu': position, 'reference': expected, 'observed': observed}
        insertion = 'A' if accession in LAMBDA_CL_ACCESSIONS and position == 107 else ''
        if insertion:
            site['insertion'] = insertion
        residues.append(site)
        if observed != expected and observed in AMINO_ACIDS:
            substitutions.append(dict(site, name=f'{expected}{position}{insertion}{observed}'))
    # Only internal deletions are represented, so the leading 107A cannot be one.
    annotation = {
        'scheme': 'EU',
        'reference': accession,
        'reference_sha256': hashlib.sha256(reference.encode('ascii')).hexdigest(),
        'profile': hit.profile,
        **({'ambiguities': ambiguities} if ambiguities else {}),
        'residues': residues,
        'unnumbered': len(query) - len(residues),
        'substitutions': substitutions,
        'deletions': [
            dict(
                eu=positions[i],
                reference=segment[i],
                name=f'{segment[i]}{positions[i]}del',
                **({'canonical_gap': True} if canonical_gap and i == 4 else {}),
            )
            for i in deletion_indices
        ],
        'presets': [],
    }
    if accession in LAMBDA_CL_ACCESSIONS:
        annotation['coordinate_system'] = 'Kabat'
    return annotation


HINGE_POSITIONS = {
    'P01857': tuple(range(216, 232)),
    'P01859': (216, 217, 218, 219, 220, 222, 224, 226, 227, 228, 229, 230),
    'P01861': (216, 217, 218, 219, 220, 224, 225, 226, 227, 228, 229, 230, 231),
}


def annotate_hinge_eu(query: str, start: int, accession: str, reference: str,
                      reference_offset: int, query_offset: int) -> dict[str, Any] | None:
    positions = HINGE_POSITIONS.get(accession)
    if positions is None:
        return None
    if accession in {'P01857', 'P01861'} and len(reference) > len(positions):
        positions = (*positions, *range(232, 232 + len(reference) - len(positions)))
    if accession == 'P01859' and len(reference) == len(positions) + 1 and reference.endswith('A'):
        positions = (*positions, 231)
    # Use the offsets established when the hinge was recognized.
    residues = []
    substitutions = []
    aligned = zip(positions[reference_offset:], reference[reference_offset:], query[query_offset:])
    for i, (position, expected, observed) in enumerate(aligned, start + query_offset):
        residues.append({'chain_position': i, 'eu': position, 'reference': expected, 'observed': observed})
        if expected != observed and observed in AMINO_ACIDS:
            substitutions.append({
                'chain_position': i,
                'eu': position,
                'reference': expected,
                'observed': observed,
                'name': f'{expected}{position}{observed}',
            })
    return {
        'scheme': 'EU',
        'reference': accession,
        'reference_sha256': hashlib.sha256(reference.encode('ascii')).hexdigest(),
        'residues': residues,
        'unnumbered': len(query) - len(residues),
        'substitutions': substitutions,
        # A reference-side trim means those EU positions are absent from this hinge, which is how
        # an upper-hinge deletion is recognized. A query-side offset leaves residues unnumbered.
        'deletions': [{'eu': position, 'reference': expected, 'name': f'{expected}{position}del'}
                      for position, expected in zip(positions[:reference_offset], reference[:reference_offset])],
        'presets': [],
    }


# ENA Y14737, translation over nucleotides 507–1496, relative to the pinned
# UniProt P01857 HMM modules. The model excludes the secreted terminal GK.
REM_MODULES = {
    'CH1': ('6c67e1f0ab9790ee17de7196580d668974cd420ffa4f95fc5708bbe9b6cf8d47', {214: 'R'}),
    'CH2': ('a52fda58feabf878dbc7744f392d2cb77af1f05905592bd29b1a6958f858650a', {}),
    'CH3': ('57e37cc2f37facc86d811fb961fd15421c6ba853f8d0677d3c173687cb5c8305', {356: 'E', 358: 'M'}),
}


def rem_reference_sequence(domain: dict[str, Any], references: dict[str, str]) -> str | None:
    kind = domain['type']
    eu = domain.get('eu', {})
    digest, changes = REM_MODULES[kind]
    profile = f'P01857_{kind}'
    if (eu.get('profile') != profile or eu.get('reference_sha256') != digest
            or domain['confidence'] != 'high'):
        return None
    sequence = references[profile]
    return ''.join(changes.get(position, aa) for position, aa in zip(eu_positions('P01857', kind, len(sequence)), sequence))


def observed_eu(domain: dict[str, Any]) -> dict[int, str]:
    return {site['eu']: site['observed'] for site in domain.get('eu', {}).get('residues', ()) if site['observed'] in AMINO_ACIDS}


def favors_rem(observed: dict[int, str], reference: str, references: dict[str, str]) -> bool:
    candidate = dict(zip(eu_positions('Y14737', 'CH3', len(reference)), reference))
    for profile, sequence in references.items():
        if profile not in {'P01859_CH3', 'P01860_CH3', 'P01861_CH3'}:
            continue
        accession = profile.partition('_')[0]
        alternate = dict(zip(eu_positions(accession, 'CH3', len(sequence)), sequence))
        distinguishing = [site for site in observed.keys() & candidate.keys() & alternate.keys()
                         if candidate[site] != alternate[site]]
        margin = sum((observed[site] == candidate[site]) - (observed[site] == alternate[site]) for site in distinguishing)
        if margin < 2:
            return False
    return True


def use_igg1_reference(domain: dict[str, Any], reference: str, *, rem: bool) -> None:
    eu = domain['eu']
    changes = REM_MODULES.get(domain['type'], ('', {}))[1]
    for site in eu['residues']:
        site['reference'] = changes.get(site['eu'], site['reference'])
    eu['substitutions'] = [dict(site, name=f'{site["reference"]}{site["eu"]}{site["observed"]}')
                           for site in eu['residues'] if site['observed'] in AMINO_ACIDS and site['observed'] != site['reference']]
    for site in eu['deletions']:
        site['reference'] = changes.get(site['eu'], site['reference'])
        site['name'] = f'{site["reference"]}{site["eu"]}del'
    eu.update(reference='Y14737' if rem else 'P01857', reference_version='IGHG1*03' if rem else 'G1m17,nG1m1',
              reference_sha256=hashlib.sha256(reference.encode('ascii')).hexdigest(), alternate_reference=None)
    if domain['type'] == 'CH3':
        eu.pop('pairing_role', None)
        if role := fc_role(eu):
            eu['pairing_role'] = role


def _rem_dependencies(modules: list[tuple[dict, str]], hinge: dict | None, dependencies: dict[int, set[int]] | None) -> None:
    if dependencies is not None:
        participants = {domain['id'] for domain, _ in modules}
        if hinge is not None:
            participants.add(hinge['id'])
        for domain, _ in modules:
            domain_id = domain['id']
            dependencies.setdefault(domain_id, set()).update(participants - {domain_id})


SHARED_IGG1_CH3_VERSION = 'G1m17,nG1m1 / IGHG1*03'


def _check_igg1_ch1(ch1: dict[str, Any] | None, modules: list[tuple[dict, str]], ch3: dict[str, Any],
                   ch3_reference: str, hinge: dict[str, Any] | None, references: dict[str, str],
                   dependencies: dict[int, set[int]] | None) -> bool:
    """Use CH1 214 to resolve the allotype when that domain is present."""
    if ch1 is not None:
        ch1_reference = rem_reference_sequence(ch1, references)
        allele = observed_eu(ch1).get(214)
        if not ch1_reference or allele not in {'K', 'R'}:
            return False
        if allele == 'R':
            modules.append((ch1, ch1_reference))
            return True
    if dependencies is not None:
        related = {domain['id'] for domain, _ in modules if domain is not ch3}
        related.update(domain['id'] for domain in (ch1, hinge) if domain is not None)
        dependencies.setdefault(ch3['id'], set()).update(related)
    use_igg1_reference(ch3, ch3_reference, rem=False)
    if ch1 is None:
        ch3['eu']['reference_version'] = SHARED_IGG1_CH3_VERSION
    return False


def select_rem_references(domains: list[dict[str, Any]], references: dict[str, str], *,
                          dependencies: dict[int, set[int]] | None = None) -> set[int]:
    """Select compatible reference modules within one physical Fc-bearing chain."""
    selected = set()
    for index, (ch2, ch3) in enumerate(zip(domains, domains[1:])):
        if (ch2['type'], ch3['type']) != ('CH2', 'CH3') or ch2['end'] + 1 != ch3['start']:
            continue
        ch2_reference = rem_reference_sequence(ch2, references)
        ch3_reference = rem_reference_sequence(ch3, references)
        if not ch2_reference or not ch3_reference or ch2['eu']['alternate_reference']:
            continue
        observed = observed_eu(ch3)
        ch1_index = index - (2 if index and domains[index - 1]['type'] == 'H' else 1)
        ch1_allele = (observed_eu(domains[ch1_index]).get(214)
                      if ch1_index >= 0 and domains[ch1_index]['type'] == 'CH1' else None)
        no_ch1 = ch1_index < 0 or domains[ch1_index]['type'] != 'CH1'
        rem_356 = (observed.get(356) == 'E' or observed.get(356) == 'K'
                   and (ch1_allele in {'K', 'R'} or no_ch1 and observed.get(445) == 'P' and observed.get(409) == 'K'))
        if (len(observed) < 0.8 * len(ch3_reference)
                or not rem_356 or observed.get(358) != 'M'
                or not favors_rem(observed, ch3_reference, references)):
            continue
        modules = [(ch2, ch2_reference), (ch3, ch3_reference)]
        upstream = index - 1
        hinge = None
        if upstream >= 0 and domains[upstream]['type'] == 'H':
            hinge = domains[upstream]
            if hinge.get('eu', {}).get('reference') == 'P01857':
                # The two IgG1 references share the same complete hinge sequence.
                modules.append((hinge, 'EPKSCDKTHTCPPCPA'))
            upstream -= 1
        ch1 = domains[upstream] if upstream >= 0 and domains[upstream]['type'] == 'CH1' else None
        if not _check_igg1_ch1(ch1, modules, ch3, ch3_reference, hinge, references, dependencies):
            continue
        _rem_dependencies(modules, hinge, dependencies)
        for domain, reference in modules:
            use_igg1_reference(domain, reference, rem=True)
            selected.add(domain['id'])
    return selected


def _numberable_tail(tail: str, terminal: bool, fused: bool) -> bool:
    if tail == 'G' or fused and tail == 'CK':
        return True
    return (len(tail) == 2 and tail[1] in AMINO_ACIDS
            and (tail[0] == 'G' or terminal and tail[1] == 'K' and tail[0] in AMINO_ACIDS))


def _ch3_anchor(eu: dict, domain_seq: str, domain_start: int, anchor: str) -> tuple[dict, int]:
    """Recover EU 445 only after the verified, contiguous EU 440–444 motif."""
    last = eu['residues'][-1]
    offset = last['chain_position'] - domain_start
    if (last['eu'] == 444 and offset >= 4 and domain_seq[offset - 4:offset + 2] == 'SLSLS' + anchor
            and all(site['eu'] == 440 + index and site['observed'] == residue
                    and site['chain_position'] == last['chain_position'] - 4 + index
                    for index, (site, residue) in enumerate(zip(eu['residues'][-5:], 'SLSLS')))):
        last = {'chain_position': last['chain_position'] + 1, 'eu': 445, 'reference': anchor, 'observed': anchor}
        eu['residues'].append(last)
        offset += 1
        eu['unnumbered'] = len(domain_seq) - len(eu['residues'])
    return last, offset


def extend_ch3_tail_eu(eu: dict[str, Any], domain_seq: str, domain_start: int, *,
                       is_chain_terminal: bool, has_fusion_boundary: bool = False) -> None:
    """Number a secretion tail after verified EU 444 or 445 (one-based domain start)."""
    anchor = CH3_TAIL_ANCHORS.get(eu['reference'])
    if not anchor or eu.get('alternate_reference') or not eu['residues']:
        return
    last, offset = _ch3_anchor(eu, domain_seq, domain_start, anchor)
    if (last['eu'] != 445 or last['reference'] != anchor or last['observed'] != anchor
            or not 0 <= offset < len(domain_seq) or domain_seq[offset] != anchor):
        return
    tail = domain_seq[offset + 1:]
    if not tail and (is_chain_terminal or has_fusion_boundary):
        eu['deletions'].extend([{'eu': 446, 'reference': 'G', 'name': 'G446del'},
                                {'eu': 447, 'reference': 'K', 'name': 'K447del'}])
        return
    if is_chain_terminal and tail == 'K':
        eu['residues'].append({'chain_position': last['chain_position'] + 1, 'eu': 447, 'reference': 'K', 'observed': 'K'})
        eu['unnumbered'] = len(domain_seq) - len(eu['residues'])
        eu['tail_ambiguous'] = True
        return
    deleted = tail == 'G'
    if not _numberable_tail(tail, is_chain_terminal, has_fusion_boundary):
        if is_chain_terminal and tail:
            eu['tail_ambiguous'] = True
        return
    for index, (expected, observed) in enumerate(zip('GK', tail), 1):
        position = 445 + index
        site = {'chain_position': last['chain_position'] + index, 'eu': position, 'reference': expected, 'observed': observed}
        eu['residues'].append(site)
        if observed != expected:
            eu['substitutions'].append(dict(site, name=f'{expected}{position}{observed}'))
    if deleted:
        eu['deletions'].append({'eu': 447, 'reference': 'K', 'name': 'K447del'})
    eu['unnumbered'] = len(domain_seq) - len(eu['residues'])


def _matches_signature(eu: dict, signature: tuple[str, ...]) -> bool:
    observed = {change['name'] for change in (*eu['substitutions'], *eu['deletions'])}
    return all(any(option in observed for option in site.split('/')) for site in signature)


def composite_fc_domains(domains: list[dict]) -> dict[int, set[str]]:
    """Complete cross-domain signatures require adjacent CH2 and CH3 on one numbered chain."""
    selected: dict[int, set[str]] = {}
    for ch2, ch3 in zip(domains, domains[1:]):
        if ((ch2['type'], ch3['type']) != ('CH2', 'CH3') or ch2['end'] + 1 != ch3['start']
                or ch2.get('split') or ch3.get('split')):
            continue
        for name in COMPOSITE_FC_PRESETS:
            if all(_composite_half(domain, name) for domain in (ch2, ch3)):
                for domain in (ch2, ch3):
                    selected.setdefault(domain['id'], set()).add(name)
    return selected


def _composite_half(domain: dict, name: str) -> bool:
    eu = domain.get('eu')
    if not eu or eu['reference'] not in (IGG1_FC if name == 'LPLIL' else EU_MODULES) or eu.get('alternate_reference'):
        return False
    kind = domain['type']
    signature = next(sites for identifier, _, _, sites in PRESET_RULES[kind] if identifier == f'{name}-{kind}')
    return _matches_signature(eu, signature)


def _domain_preset_rules(kind: str, eu: dict[str, Any]) -> tuple[tuple[str, str, str | None, tuple[str, ...]], ...]:
    """The hinge is numbered outside the HMM modules, so its rules are chosen by reference."""
    if kind != 'H':
        return PRESET_RULES.get(kind, ())
    if eu['reference'] == 'P01861':
        return IGG4_HINGE_PRESET_RULES
    return IGG1_HINGE_PRESET_RULES if eu['reference'] in {'P01857', 'Y14737'} else ()


def _eligible_preset(identifier: str, eu: dict[str, Any], composites: frozenset[str] | set[str],
                     upper_hinge_on_partner: bool) -> bool:
    if eu['reference'] in {'P01859', 'P01860'}:
        return False
    # Ambiguous references permit only structural roles independently assigned during alignment.
    if identifier in KIH_ROLE_PRESETS or identifier in NEW_FC_PAIR_ROLES or identifier.startswith(('cFAE-', 'ARTS3-')):
        return eu.get('pairing_role') == identifier
    if eu.get('alternate_reference'):
        return False
    if identifier in IGG4_ONLY_PRESETS and eu['reference'] not in IGG4_FC:
        return False
    if identifier in IGG1_ONLY_PRESETS and eu['reference'] not in IGG1_FC:
        return False
    if identifier == 'K447del' and _matches_signature(eu, ('G446del',)):
        return False
    if identifier[:-4] in COMPOSITE_FC_PRESETS and identifier[:-4] not in composites:
        return False
    return identifier != 'H-upper-del' or not upper_hinge_on_partner


def preset_comments(kind: str, eu: dict[str, Any], *, composites: frozenset[str] | set[str] = frozenset(),
                    upper_hinge_on_partner: bool = False) -> tuple[str, str]:
    flags = ''
    groups = []
    presets: dict[str, bool] = {}
    matched = [(identifier, flag, term, frozenset(signature))
               for identifier, flag, term, signature in _domain_preset_rules(kind, eu)
               if _eligible_preset(identifier, eu, composites, upper_hinge_on_partner) and _matches_signature(eu, signature)]
    for identifier, flag, term, signature in matched:
        if identifier != 'QL-CH3' and any(signature < other for _, _, _, other in matched):
            continue
        # Prefer a complete, consistently oriented CH3 charge role.
        if flag in '+_' and (eu['reference'] not in EU_MODULES or '+' in flags or '_' in flags):
            continue
        owns_flag = flag not in flags
        if owns_flag:
            flags += flag
        presets[identifier] = owns_flag
        mod = f'MOD:{term},' if term else ''
        groups.append(f'[{mod}NOTE:{identifier}]')
    eu['presets'] = list(presets)
    eu['_preset_ownership'] = presets
    return ''.join(flag for flag in '>@+_!*' if flag in flags), ''.join(groups)
