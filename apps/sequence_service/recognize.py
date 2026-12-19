"""Conservative annotation of existing immunoglobulin chains using local profiles."""

from __future__ import annotations

import csv
import io
import json
import os
import re
import subprocess
import tempfile
import time
from dataclasses import dataclass, replace
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace
from typing import Any, ClassVar, Literal

from .crossmab import (
    UpperHinge,
    describe_crossed_arm,
    extend_ch1_upper_hinge_eu,
    terminal_upper_hinge,
)
from .disulfides import cysteine_findings
from .disulfides import (
    COMPATIBLE_FC_PAIR,
    NONCOVALENT_ROLES,
    charge_role_family,
    fc_pairing_role,
    fv_engineered_disulfides,
    resolve_disulfides,
    scfab_domain_pairs,
)
from .domain_annotations import (
    EuProvenance,
    bind_variable_annotation,
    import_domain_annotations,
)
from .eu_numbering import (
    AMINO_ACIDS,
    CH3_TAIL_ANCHORS,
    IGG1_CANONICAL_GAP,
    IGG4_CANONICAL_GAP,
    IGG1_LOWER_HINGE_REFERENCE,
    LAMBDA_PROFILES,
    alignment_positions,
    annotate_eu,
    annotate_hinge_eu,
    composite_fc_domains,
    extend_ch3_tail_eu,
    fc_roles,
    igg4_cfae_sites,
    preset_comments,
    read_eu_references,
    select_rem_references,
)
from .scfv_boundary import KAPPA_FR4, is_terminal_kappa_linker, scfv_linker
from .variable_numbering import number_variable_domains

MAX_INPUT = 500_000
MAX_CHAINS = 128
MAX_RESIDUES = 2500
SCAN_SECONDS = 60
KINDS = frozenset(('VH', 'VL', 'VHH', 'CH1', 'CH2', 'CH3', 'CH4', 'CL', 'H', 'L', 'X'))
VARIABLE = frozenset(('VH', 'VL', 'VHH'))
# UniProt intervals between the CH1 and CH2 profiles include the lower hinge.
IGHG_HINGES = (
    ('P01857', 'EPKSCDKTHTCPPCPA', 10),
    ('P01861', 'ESKYGPPCPSCPA', 7),
    ('P01859', 'ERKCCVECPPCP', None),
    ('P01860', 'ELKTPLGDTTHTCPRCPEPKSCDTPPPCPRCPEPKSCDTPPPCPRCPEPKSCDTPPPCPRCPA', None),
)
HINGE_CORE = re.compile('[CSA]P[PS][CSA]P')
IGG3_HINGE_PREFIX = 'ELKTPLGDTTHTCPRCP'
IGG3_HINGE_REPEAT = 'EPKSCDTPPPCPRCP'
IGG3_HINGE_MAX_SUBSTITUTIONS = 2
# 0-4 repeat exons cover the single-exon IGHG3 alleles and the five-exon classic hinge.
IGG3_HINGES = tuple(IGG3_HINGE_PREFIX + IGG3_HINGE_REPEAT * repeats + 'A' for repeats in range(5))
IGG2_HINGE = re.compile(r'ERK[CSA]{2}VECPPCP')
HYDROPHOBIC = frozenset('AILMFWVY')
REPEATED_LINKER = re.compile(r'(?:(?:G{3,5}S)|(?:GKPGS)){2,}|(?:EAAAK)+')
SINGLE_GS_LINKER = re.compile(r'G{3,5}S')
SCFV_LINKERS = frozenset(('GSTSGSGKPGSGEGSTKG', 'GGGGSGGGGSGGGGS'))
DVD_LINKERS = frozenset(('ASTKGP', 'ASTKGPSVFPLAP', 'TVAAP', 'TVAAPSVFIFPP', 'AKTTPKLEEGEFSEAR'))
# IgG1/IgG4 Fc end in SLSLS followed by P or L and the secreted-chain GK tail.
# Recognize the clipped forms too, provided the shared anchor is in the CH3 hit.
CH3_TAIL_ANCHOR = 'SLSLS'
CH3_TAIL = re.compile(CH3_TAIL_ANCHOR + r'[PL](?:G([A-Z])?)?\Z')


@dataclass(frozen=True)
class Chain:
    molecule: str
    name: str
    sequence: str


@dataclass(frozen=True)
class Hit:
    kind: str
    start: int  # zero-based, inclusive
    end: int  # zero-based, exclusive
    score: float
    evalue: float
    profile: str
    coverage: float
    envelope: tuple[int, int] | None = None
    model_span: tuple[int, int] | None = None
    split_only: bool = False

    def __post_init__(self) -> None:
        if self.kind not in KINDS:
            raise ValueError(f'Unsupported hit domain type: {self.kind}.')

    @property
    def high_confidence(self):
        return self.evalue <= 1e-8 and self.coverage >= 0.8


# 5NST entity 2, residues 1–250. The published VH/JH labels bind both
# boundaries to this exact module, independently of the constant region or tag.
MGD21_SPLIT_SOURCE = 'MGD21 · PDB 5NST entity 2; doi:10.7554/eLife.27311.004, Fig. 1 supplement 1B'
MGD21_MODULE_SHA256 = 'e1d29d8b8ee3c57090661a39143d655a8ecb82c8dd2af6fe06642d47a0833bce'


@dataclass(frozen=True)
class ReferenceSplitPart:
    start: int
    end: int
    alignment: Hit | None = None
    kind: ClassVar[str] = 'VH'
    profile: ClassVar[str | None] = None
    high_confidence: ClassVar[bool] = False


def _reference_split_parts(sequence: str, hits: list[Hit]) -> tuple[ReferenceSplitPart, ReferenceSplitPart] | None:
    left_end, right_start, right_end = 98, 234, 250
    if not hits or len(sequence) < right_end:
        return None
    anchor = hits[0]
    if (anchor.kind != 'VH' or not anchor.high_confidence or anchor.start != 0
            or not left_end - 2 <= anchor.end <= left_end + 2
            or len(hits) > 1 and hits[1].start < right_end):
        return None
    if sha256(sequence[:right_end].encode('ascii')).hexdigest() != MGD21_MODULE_SHA256:
        return None
    return ReferenceSplitPart(0, left_end, anchor), ReferenceSplitPart(right_start, right_end)


def _hit_region(hit: Hit | ReferenceSplitPart, domain_id: int, start: int, end: int) -> dict:
    region = {
        'type': hit.kind,
        'id': domain_id,
        'start': start + 1,
        'end': end,
        'confidence': 'high' if hit.high_confidence else 'tentative',
    }
    if isinstance(hit, Hit):
        region.update(profile=hit.profile, evalue=hit.evalue, score=hit.score, coverage=hit.coverage)
    else:
        region['split_reference'] = MGD21_SPLIT_SOURCE
        if hit.alignment:
            region.update(profile=hit.alignment.profile, evalue=hit.alignment.evalue,
                          score=hit.alignment.score, coverage=hit.alignment.coverage,
                          junction_adjustment={
                              'alignment_start': hit.alignment.start + 1,
                              'alignment_end': hit.alignment.end,
                              'confidence': 'tentative',
                          })
    return region


def normalize_chain(molecule, name, text):
    molecule, name = molecule.strip(), name.strip()
    if not molecule or not name or len(molecule) > 200 or len(name) > 200:
        raise ValueError('IDs and chain names must contain 1–200 characters.')
    sequence = ''.join(text.split())
    if not sequence.isascii() or len(sequence) > MAX_RESIDUES or not re.fullmatch('[ACDEFGHIKLMNPQRSTVWYBXZJUO]+', sequence.upper()):
        raise ValueError(f'Invalid amino-acid sequence for {molecule} / {name}.')
    return Chain(molecule, name, sequence.upper())


def read_chains(text, form, molecule_id='Molecule 1'):
    if len(text) > MAX_INPUT:
        raise ValueError('Input exceeds the sequence request limit.')
    records = []
    if form == 'csv':
        try:
            reader = csv.DictReader(io.StringIO(text.lstrip('﻿')), strict=True)
            headers = reader.fieldnames or []
            columns = {key.strip().lower(): key for key in headers}
            if len(columns) != len(headers) or '' in columns:
                raise ValueError('CSV column names must be nonempty and unique.')
            if not {'id', 'chain', 'sequence'} <= columns.keys():
                raise ValueError('CSV requires ID, Chain and Sequence columns.')
            for row in reader:
                if None in row or any(value is None for value in row.values()):
                    raise ValueError(f'CSV row ending at line {reader.line_num} does not match the header width.')
                records.append(tuple(row.get(columns[key]) or '' for key in ('id', 'chain', 'sequence')))
        except csv.Error as error:
            raise ValueError(f'Invalid CSV: {error}') from error
    elif form == 'fasta':
        name = None
        parts = []
        for raw in text.lstrip('﻿').splitlines():
            line = raw.strip()
            if not line:
                continue
            if line.startswith('>'):
                if name is not None:
                    records.append((molecule_id, name, ''.join(parts)))
                name, parts = line[1:].strip(), []
            elif name is None:
                raise ValueError('Start each FASTA record with a > header.')
            else:
                parts.append(line)
        if name is not None:
            records.append((molecule_id, name, ''.join(parts)))
    else:
        raise ValueError('Expected fasta or csv.')
    if not 0 < len(records) <= MAX_CHAINS:
        raise ValueError(f'Provide 1–{MAX_CHAINS} chains per request.')
    chains = []
    seen = set()
    for record in records:
        chain = normalize_chain(*record)
        key = (chain.molecule, chain.name)
        if key in seen:
            raise ValueError('Each molecule needs distinct chain names.')
        seen.add(key)
        chains.append(chain)
    return chains


class UnsupportedProfileDomainError(ValueError):
    """The profile map contains a domain type outside the service vocabulary."""


class ProfileScanner:
    def __init__(self, database: str | Path, profiles: object, executable: str = 'hmmscan',
                 eu_reference_path: str | Path | None = None) -> None:
        self.database = Path(database).resolve()
        if not self.database.is_file() or not isinstance(profiles, dict) or not profiles:
            raise ValueError('Configure a local HMM database and a profile-to-domain JSON map.')
        if any(not isinstance(kind, str) or kind not in KINDS for kind in profiles.values()):
            raise UnsupportedProfileDomainError('Profile map contains unsupported domain types. Rebuild the HMM database and profile map for this version.')
        self.profiles = profiles
        self.executable = executable
        self.eu_references = read_eu_references(Path(eu_reference_path), self.database, profiles) if eu_reference_path else {}
        self.eu_reference_path = Path(eu_reference_path) if eu_reference_path else None

    @classmethod
    def from_environment(cls):
        models = Path(os.environ.get('MULTIAB_MODEL_DIR') or Path(__file__).resolve().parents[2] / 'reference/default')
        database = os.environ.get('MULTIAB_HMM_DATABASE', models / 'reference.hmm')
        mapping = os.environ.get('MULTIAB_HMM_PROFILES', models / 'profiles.json')
        eu_reference = os.environ.get('MULTIAB_EU_REFERENCE', models / 'eu-references.json')
        return cls(database, json.loads(Path(mapping).read_text(encoding='utf8')),
                   os.environ.get('MULTIAB_HMMSCAN', 'hmmscan'), eu_reference)

    def scan(self, chains):
        deadline = time.monotonic() + SCAN_SECONDS
        result = self._scan(chains, deadline)
        flanks, locations = [], []
        for index, (chain, hits) in enumerate(zip(chains, result)):
            whole, _ = select_hits(hits, len(chain.sequence))
            partials = [hit for hit in hits if hit.kind in VARIABLE and 0.25 <= hit.coverage < 0.8 and hit.evalue <= 1e-5]
            anchors = [hit for hit in whole if hit.high_confidence]
            for start, end in zip([0, *(hit.end for hit in anchors)],
                                  [*(hit.start for hit in anchors), len(chain.sequence)]):
                if (end - start >= 20 and any(min(end, hit.end) - max(start, hit.start) >= 20
                                               and (hit.start < start or hit.end > end) for hit in partials)):
                    flanks.append(replace(chain, sequence=chain.sequence[start:end]))
                    locations.append((index, start))
        if flanks:
            for (index, offset), hits in zip(locations, self._scan(flanks, deadline)):
                result[index].extend(replace(hit, start=hit.start + offset, end=hit.end + offset,
                                             envelope=None, split_only=True) for hit in hits
                                     if hit.kind in VARIABLE and hit.coverage < 0.8)
        return result

    def _scan(self, chains, deadline):
        result = [[] for _ in chains]
        with tempfile.TemporaryDirectory(prefix='multiab-hmm-') as folder:
            query = Path(folder) / 'chains.fasta'
            table = Path(folder) / 'hits.tsv'
            query.write_text(''.join(f'>chain{index}\n{chain.sequence}\n' for index, chain in enumerate(chains)), encoding='ascii')
            timeout = deadline - time.monotonic()
            if timeout <= 0:
                raise subprocess.TimeoutExpired(self.executable, SCAN_SECONDS)
            subprocess.run([self.executable, '--cpu', '1', '--domtblout', str(table), str(self.database), str(query)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True, timeout=timeout)
            with table.open(encoding='utf8') as lines:
                for line in lines:
                    if line.startswith('#') or not line.strip():
                        continue
                    parts = line.split(maxsplit=22)
                    profile = parts[0]
                    kind = self.profiles.get(profile)
                    if not kind:
                        continue
                    index = int(parts[3][5:])
                    evalue, score = float(parts[12]), float(parts[13])
                    covered = (int(parts[16]) - int(parts[15]) + 1) / int(parts[2])
                    if (evalue <= 1e-3 and covered >= 0.55
                            or kind in VARIABLE and evalue <= 1e-5 and covered >= 0.25):
                        result[index].append(Hit(kind, int(parts[17]) - 1, int(parts[18]), score, evalue, profile,
                                                 covered, (int(parts[19]) - 1, int(parts[20])),
                                                 (int(parts[15]) - 1, int(parts[16]))))
        return result


def select_hits(hits: list[Hit], length: int, *, review: list[str] | None = None) -> tuple[list[Hit], list[str]]:
    selected = []
    uncertain = []
    for hit in sorted(hits, key=lambda value: (-value.score, value.start, value.end, value.profile)):
        if hit.split_only or hit.coverage < 0.55 or not 0 <= hit.start < hit.end <= length:
            continue
        # In a Fab-like chain, prefer equally supported conventional VH evidence.
        if (
            hit.kind == 'VHH'
            and any(other.kind in {'CH1', 'CL'} and other.high_confidence
                    and 0 <= other.start - hit.end <= 2 for other in hits)
            and any(other.kind == 'VH' and other.high_confidence and other.score >= hit.score - 6
                    and (other.start, other.end) == (hit.start, hit.end) for other in hits)
        ):
            continue
        overlapping = [other for other in selected if hit.start < other.end and other.start < hit.end]
        if not overlapping:
            selected.append(hit)
        else:
            if any(other.kind == hit.kind for other in overlapping):
                continue
            competing = [
                other for other in overlapping
                if other.kind != hit.kind and other.score - hit.score <= 6
                and not (min(hit.end, other.end) - max(hit.start, other.start) <= 2
                         and min(hit.end - hit.start, other.end - other.start) >= 20)
            ]
            if competing:
                message = f'Overlapping possible {hit.kind} assignment at residues {hit.start + 1}–{hit.end}.'
                uncertain.append(message)
                if review is not None and any({hit.kind, other.kind} != {'VH', 'VHH'} or
                                              (hit.start, hit.end) != (other.start, other.end) for other in competing):
                    review.append(message)
    return sorted(selected, key=lambda hit: hit.start), uncertain


def tandem_vhh(hits: list[Hit], raw_hits: list[Hit], sequence: str) -> list[Hit]:
    """Use same-boundary VHH evidence only within a compatible tandem chain."""
    modules = [hit for hit in hits if hit.kind in VARIABLE]
    if len(modules) < 2 or not any(hit.kind == 'VHH' for hit in modules):
        return hits
    if any(hit.kind == 'VL' or not hit.high_confidence for hit in modules):
        return hits
    for left, right in zip(modules, modules[1:]):
        gap = sequence[left.end:right.start]
        if not 3 <= len(gap) <= 40 or not (_is_linker(gap, left, right) or len(gap) <= 8 and set(gap) == {'A'}):
            return hits
    alternatives = {(hit.start, hit.end): hit for hit in sorted(raw_hits, key=lambda hit: hit.score)
                    if hit.kind == 'VHH' and hit.high_confidence and not hit.split_only}
    matches = [alternatives.get((hit.start, hit.end)) for hit in modules]
    if all(candidate is not None and candidate.score >= hit.score - 6 for hit, candidate in zip(modules, matches)):
        revised = dict(zip(modules, matches))
        return [revised.get(hit, hit) for hit in hits]
    return hits


def select_split_parts(raw_hits, selected, length):
    # An intact intervening domain distinguishes an insertion from an ordinary
    # short unaligned loop. Both flanks must align to consecutive model regions.
    partials = [hit for hit in raw_hits if hit.kind in VARIABLE and hit.model_span
                and 0.25 <= hit.coverage < 0.8 and hit.evalue <= 1e-5
                and 0 <= hit.start < hit.end <= length and hit.end - hit.start >= 20
                and not any(hit != whole and hit.start < whole.end and whole.start < hit.end for whole in selected)]
    candidates = {}
    for left in partials:
        if left.model_span[0] > 7:
            continue
        for right in partials:
            if (left.profile != right.profile or left.end >= right.start
                    or not 0 <= right.model_span[0] - left.model_span[1] <= 7
                    or (right.model_span[1] - right.model_span[0]) / right.coverage - right.model_span[1] > 7
                    or left.coverage + right.coverage < 0.85):
                continue
            between = [hit for hit in selected if hit.start < right.start and left.end < hit.end]
            if (not between or any(not hit.high_confidence or hit.kind == left.kind for hit in between)
                    or between[0].start - left.end > 40 or right.start - between[-1].end > 40):
                continue
            key = (left.kind, left.start, left.end, right.start, right.end)
            if key not in candidates or left.score + right.score > sum(hit.score for hit in candidates[key]):
                candidates[key] = (left, right)
    if len(candidates) != 1:
        return None
    return next(iter(candidates.values()))


def junction_bounds(hits, short_fab_linker):
    starts = [hit.start for hit in hits]
    ends = [hit.end for hit in hits]
    for index, (left, right) in enumerate(zip(hits, hits[1:])):
        if short_fab_linker and index == 2:
            continue
        if not (left.kind in {'VH', 'VL'} and right.kind in {'CH1', 'CL'}
                and left.high_confidence and right.high_confidence
                and 1 <= right.start - left.end <= 2):
            continue
        # Extend only where one envelope covers the residue. A disagreement or
        # a residue outside both envelopes remains unassigned.
        left_end = min(left.envelope[1], right.start) if left.envelope else left.end
        right_start = max(right.envelope[0], left.end) if right.envelope else right.start
        if left.end <= left_end <= right_start <= right.start:
            ends[index] = left_end
            starts[index + 1] = right_start
    return list(zip(starts, ends))


# Exact FR4 termini from deposited polymer sequences and independent UniProt
# constant N-termini (not the HMM envelope or the identity of the partner arm).
_FAB_FR4 = {
    ('VH', 'human_H'): {
        'WGQGTLVTVSS': '3WD5/entity 3',
        **dict.fromkeys(('WGRGTLVTVSS', 'WGQGTMVTVSS', 'WGQGTLVSVSS', 'WGQGTTVTVSS', 'WGKGTTVTVSS'), 'Human IGHJ FR4'),
    },
    ('VL', 'human_K'): {**dict.fromkeys(KAPPA_FR4, 'Human IGKJ FR4'), 'FGQGTKVEIK': '3WD5/entity 2'},
    # Human IGLJ4/5 are pseudogenes without functional FR4 entries in ANARCI.
    ('VL', 'human_L'): {
        'FGGGTKLTVL': '1LIL/entity 1',
        **dict.fromkeys(('FGTGTKVTVL', 'FGSGTKVTVL', 'FGGGTQLTVL', 'FGGGTQLTAL'), 'Human IGLJ FR4'),
    },
}


_FAB_PREFIX = {
    **{f'{acc}_CH1': 'ASTKGPSVFPLA' for acc in ('P01857', 'P01859', 'P01860', 'P01861')},
    'P01871_CH1': 'GSASAPTLFPLV', 'P01834_CL': 'RTVAAPSVFIFP',
    'P0CG04_CL': 'GQPKANPTVTLF', 'P0DOY2_CL': 'GQPKAAPSVTLF', 'P0DOY3_CL': 'GQPKAAPSVTLF',
    'A0M8Q6_CL': 'GQPKAAPSVTLF',
}


def kappa_junction_bounds(sequence: str, hits: list[Hit], bounds: list[tuple[int, int]]) -> None:
    """Resolve a competing single-residue envelope at a reference-supported kappa seam."""
    first = hits[0] if hits else None
    if (first and first.profile == 'P01834_CL' and first.high_confidence and first.start == 1
            and first.model_span and first.model_span[0] == 1 and sequence.startswith('GTVAAPSVFIFP')):
        bounds[0] = 0, bounds[0][1]
    for i, (left, right) in enumerate(zip(hits, hits[1:]), 1):
        cut = left.end
        if (left.profile != 'human_K' or left.kind != 'VL' or right.profile != 'P01834_CL' or right.kind != 'CL'
                or not (left.high_confidence and right.high_confidence)
                or right.start != cut + 1 or not right.model_span or right.model_span[0] != 1):
            continue
        if not (left.envelope and left.envelope[1] == right.start and right.envelope and right.envelope[0] == cut):
            continue
        if (sequence[cut - 10:cut] in KAPPA_FR4 and cut - left.start >= 10
                and sequence.startswith(('GTVAAPSVFIFP', _FAB_PREFIX[right.profile]), cut, right.end)):
            bounds[i] = cut, bounds[i][1]


def observed_fab_junctions(sequence: str, hits: list[Hit], bounds: list[tuple[int, int]]) -> dict[int, dict]:
    """Resolve only an S with exact local sequence witnesses on BOTH sides."""
    observations = {}
    for i, (v, c) in enumerate(zip(hits, hits[1:]), 1):
        if (v.kind, c.kind) == ('VL', 'CH1'):
            continue  # Crossed seams use the separate short-linker rule.
        fr4 = _FAB_FR4.get((v.kind, v.profile))
        prefix = _FAB_PREFIX.get(c.profile)
        if (not fr4 or not prefix or not c.profile.endswith('_' + c.kind)
                or not (v.high_confidence and c.high_confidence)):
            continue
        size = len(next(iter(fr4)))
        # Stay within one residue of each raw alignment boundary. Envelopes
        # can include the extra S on either side, or on neither side.
        for cut in range(max(v.start + size, v.end - 1, c.start - 1), min(v.end + 1, c.start) + 1):
            tail = sequence[cut-size:cut]
            if not (source := fr4.get(tail)):
                continue
            for op, ref, observed in [('insert', '-', 'S' + prefix), ('substitute', prefix[0], 'S' + prefix[1:])]:
                if (v.profile == 'human_K' and c.profile == 'P01834_CL' and op == 'substitute'
                        and v.envelope and c.envelope and c.envelope[0] <= cut < v.envelope[1]):
                    continue  # Competing envelopes cannot establish a novel CL N-terminal substitution.
                if not sequence.startswith(observed, cut, c.end):
                    continue
                # When available, the constant alignment must start at the
                # corresponding reference position, not an internal lookalike.
                model_offset = max(0, c.start - cut - (op == 'insert'))
                if c.model_span and c.model_span[0] != model_offset:
                    continue
                bounds[i-1] = bounds[i-1][0], cut
                bounds[i] = cut, bounds[i][1]
                observations[i] = {
                    'operation': op,
                    'position': cut + 1,
                    'reference_residue': None if ref == '-' else ref,
                    'observed_residue': 'S',
                    'variable_reference': source,
                    'variable_flank': tail,
                    'constant_reference': c.profile,
                    'constant_prefix': prefix,
                }
    return observations


def crossed_fab_junction(sequence: str, v: Hit, c: Hit) -> tuple[int, dict[str, Any]] | None:
    fr4 = _FAB_FR4.get((v.kind, v.profile))
    prefix = _FAB_PREFIX.get(c.profile)
    if not (fr4 and prefix and v.high_confidence and c.high_confidence
            and any(c.profile == f'{accession}_CH1' for accession, _, _ in IGHG_HINGES)):
        return None
    if v.model_span and v.model_span[1] < (125 if v.profile == 'human_L' else 126):
        return None  # The FR4 flank must be near the aligned model terminus.
    size = len(next(iter(fr4)))
    candidates = []
    # The VL alignment may include up to two linker residues; CH1 may also
    # align a linker residue or start one residue after its reference prefix.
    for cut in range(max(v.start + size, v.end - 2, c.start - 3), min(v.end + 1, c.start) + 1):
        anchor = sequence[cut - size:cut]
        source = fr4.get(anchor)
        if source is None:
            # Preserve a local one-residue variant only when its nearest reference is unique.
            matches = [tail for tail in fr4 if len(anchor) == size and anchor[-3:] == tail[-3:]
                       and sum(a != b for a, b in zip(anchor, tail)) == 1
                       and alignment_positions(tail, anchor) == list(range(size))]
            if len(matches) != 1:
                continue
            source = fr4[matches[0]]
        for linker_end in (cut + 1, cut + 2):
            linker = sequence[cut:linker_end]
            if c.start > linker_end + 1 or not set(linker) <= {'G', 'S'}:
                continue
            for operation, offset in (('insert', 0), ('substitute', 1)):
                model_offset = offset + max(0, c.start - linker_end)
                model_starts = {0, model_offset} if c.start < linker_end else {model_offset}
                if (not sequence.startswith(prefix[offset:], linker_end, c.end)
                        or c.model_span and c.model_span[0] not in model_starts):
                    continue
                candidates.append((cut, {
                    'operation': operation,
                    'position': cut + 1,
                    'reference_residue': prefix[0] if offset else None,
                    'reference_position': 118 if offset else None,
                    'observed_residue': linker,
                    'variable_reference': source,
                    'variable_flank': anchor,
                    'constant_reference': c.profile,
                    'constant_prefix': prefix,
                }))
    return candidates[0] if len(candidates) == 1 else None


HingeMatch = tuple[str, str, int, int]


def _match_igg_hinge(sequence: str) -> HingeMatch | None:
    if any(len(sequence) == len(hinge) and sum(a != b for a, b in zip(sequence, hinge)) <= IGG3_HINGE_MAX_SUBSTITUTIONS
           for hinge in IGG3_HINGES):
        return 'P01860', sequence, 0, 0
    if IGG2_HINGE.fullmatch(sequence):
        return 'P01859', IGHG_HINGES[2][1], 0, 0
    if sequence == 'EPKSSDKTHTSPPSPA':
        return 'P01857', IGHG_HINGES[0][1], 0, 0
    for accession, reference, core_start in IGHG_HINGES:
        if sequence == reference:
            return accession, reference, 0, 0
        if core_start is None:
            continue
        trim = len(reference) - len(sequence)
        core = core_start - trim
        if 0 <= trim <= core_start and len(sequence) >= 8 and HINGE_CORE.match(sequence, core):
            differences = [index for index, (residue, expected) in enumerate(zip(sequence, reference[trim:]))
                           if residue != expected]
            if len(differences) <= 1 or (len(differences) == 2 and (
                not trim or all(core <= index < core + 5 for index in differences)
            )):
                return accession, reference, trim, 0
    return None


def gap_kind(sequence: str, left: Hit | ReferenceSplitPart | SimpleNamespace | None,
             right: Hit | ReferenceSplitPart | None) -> tuple[str, HingeMatch | None]:
    if left is None or right is None:
        return 'X', None
    if left.kind in {'CH1', 'CL'} | VARIABLE and right.kind == 'CH2' and left.high_confidence and right.high_confidence:
        if (sequence == 'ERKCCVECPPCPA' and left.profile == 'P01859_CH1' and right.profile == 'P01861_CH2'):
            return 'H', ('P01859', sequence, 0, 0)
        if hinge := _match_igg_hinge(sequence):
            return 'H', hinge
        if left.kind == 'CL' and right.profile == 'P01861_CH2' and sequence in {'PCPSCPA', 'PCPPCPA'}:
            return 'H', ('P01861', IGHG_HINGES[1][1], 6, 0)
    if (left.kind == right.kind == 'VHH' and left.high_confidence and right.high_confidence
            and 3 <= len(sequence) <= 8 and not set(sequence) - {'A'}):
        return 'L', None
    if _is_linker(sequence, left, right):
        return 'L', None
    return 'X', None


def _is_standard_linker(sequence: str) -> bool:
    return (REPEATED_LINKER.fullmatch(sequence) is not None or SINGLE_GS_LINKER.fullmatch(sequence) is not None
            or sequence in SCFV_LINKERS | DVD_LINKERS)


def _is_linker(sequence: str, left: Hit | ReferenceSplitPart | SimpleNamespace, right: Hit | ReferenceSplitPart) -> bool:
    eligible = (left.kind in VARIABLE and right.kind in VARIABLE | {'CH2'}
                or left.kind in {'CH1', 'CL', 'CH3'} and right.kind in VARIABLE)
    if {left.kind, right.kind} == {'VH', 'VL'} and left.high_confidence and right.high_confidence:
        return _is_standard_linker(sequence) or scfv_linker(sequence, left.kind)
    if eligible and left.high_confidence and right.high_confidence and _is_standard_linker(sequence):
        return True
    return 4 <= len(sequence) <= 100 and sum(sequence.count(c) for c in 'GS') / len(sequence) >= 0.65


def hinge_prefix_match(sequence):
    """Match a clipped C-terminal Fd hinge fragment against IgG1/IgG4 hinge starts."""
    if not 5 <= len(sequence) <= 24:
        return None
    for accession, reference, core_start in IGHG_HINGES:
        if core_start is not None and len(sequence) > len(reference):
            extension = 'PELLGGPS' if accession == 'P01857' else 'PEFLGGPS'
            tail = sequence[len(reference):]
            if not extension.startswith(tail) and not (len(tail) >= 4 and tail[:4] in {'PEAA', 'PEFE'}
                                                     and extension[4:].startswith(tail[4:])):
                continue
            reference += extension[:len(tail)]
        if core_start is None or sequence[:5] != reference[:5] or len(sequence) > len(reference):
            continue
        if len(sequence) < 7 and (accession != 'P01857' or not reference.startswith(sequence)):
            continue
        difference = sum(residue != expected for residue, expected in zip(sequence, reference))
        if difference <= (1 if len(sequence) < 12 else 2):
            return accession, reference, 0, 0
    return None


def _fusion_hinge_suffix(prefix: str, accession: str, reference: str, core: int) -> int:
    allowed = {core: 'SA', core + 3: 'SA'}
    if accession == 'P01861':
        allowed[core + 2] = 'P'
    else:
        allowed[4] = 'S'
    for offset in range(max(0, len(reference) - len(prefix)), core + 1):
        size = len(reference) - offset
        differences = [(index, residue) for index, residue in enumerate(prefix[-size:], offset)
                       if residue != reference[index]]
        if len(differences) <= 2 and all(index in allowed and residue in allowed[index]
                                         for index, residue in differences):
            return size
    return 0


def fusion_hinge_parts(prefix: str, hits: list[Hit]) -> list[tuple[str, tuple[str, str, int, int] | None, int]]:
    """Recover a reference hinge suffix immediately upstream of an aligned Fc."""
    if len(hits) >= 2:
        ch2, ch3 = hits[:2]
        if (ch2.kind == 'CH2' and ch3.kind == 'CH3' and ch2.end == ch3.start
                and ch2.high_confidence and ch3.high_confidence and ch2.model_span and ch2.model_span[0] == 0):
            matches = {accession: (reference, _fusion_hinge_suffix(prefix, accession, reference, core))
                       for accession, reference, core in IGHG_HINGES if core is not None}
            accession = ch2.profile.partition('_')[0]
            igg2_reference = IGHG_HINGES[2][1]
            if IGG2_HINGE.fullmatch(prefix[-len(igg2_reference):]):
                matches['P01859'] = igg2_reference, len(igg2_reference)
            reference, size = matches.get(accession, ('', 0))
            # A shared short suffix cannot override a longer, conflicting hinge match.
            if size and all(size >= other_size for _, other_size in matches.values()):
                hinge = ('H', (accession, reference, len(reference) - size, 0), size)
                return ([('X', None, len(prefix) - size)] if len(prefix) > size else []) + [hinge]
    return [('X', None, len(prefix))]


def _unprofiled_fusion_linker_length(sequence: str) -> int:
    linker = REPEATED_LINKER.match(sequence)
    return linker.end() if linker and linker.end() >= 10 and len(sequence) - linker.end() >= 20 else 0


def _ch1_hinge_linker(sequence: str, left: Hit | ReferenceSplitPart) -> tuple[int, HingeMatch] | None:
    for accession, ref, core in IGHG_HINGES:
        if core is not None and left.profile == f'{accession}_CH1':
            for size in (5, 6):
                if sequence.startswith(ref[:size]) and _is_standard_linker(sequence[size:]):
                    return size, (accession, ref, 0, 0)
    return None


def gap_parts(sequence, left, right):
    """Split a gap into (kind, hinge reference, length) regions; usually it is one region."""
    kind, reference = gap_kind(sequence, left, right)
    if kind == 'H' or left is None or not left.high_confidence:
        return [(kind, reference, len(sequence))]
    if (right is None and left.kind in VARIABLE | {'CH3'}
            and (linker_length := _unprofiled_fusion_linker_length(sequence))):
        return [('L', None, linker_length), ('X', None, len(sequence) - linker_length)]
    if right is None and left.kind == 'CH1':
        # Keep an unrecognised spacer or extra His in X, outside the tolerant hinge alignment.
        if sequence.endswith('H' * 6):
            for size in range(min(24, len(sequence) - 6), 4, -1):
                found = hinge_prefix_match(sequence[:size])
                if not found:
                    continue
                reference = found[1]
                tail = min(size - 1, reference.rindex('C') + 1)
                if sequence[tail:size] == reference[tail:size]:
                    return [('H', found, size), ('X', None, len(sequence) - size)]
        found = hinge_prefix_match(sequence)
        if found:
            return [('H', found, len(sequence))]
    if right and right.high_confidence:
        if {left.kind, right.kind} == {'VH', 'VL'} and REPEATED_LINKER.fullmatch(sequence):
            return [('L', None, len(sequence))]
        if left.kind == 'CH1' and right.kind in VARIABLE and (hinge := _ch1_hinge_linker(sequence, left)):
            size, witness = hinge
            return [('H', witness, size), ('L', None, len(sequence) - size)]
        if left.profile == 'P01857_CH1' and right.profile == 'P01859_CH2':
            accession, ref, _ = IGHG_HINGES[0]
            if sequence == ref[:-1]:
                return [('H', (accession, ref, 0, 0), len(sequence))]
    if (right and right.high_confidence and left.profile == 'P01859_CH1' and right.profile == 'P01859_CH2'):
        accession, ref, _ = IGHG_HINGES[2]
        if (
            len(sequence) == len(ref) and sequence.startswith(('ERKC', 'ERKS'))
            and sequence[7] == sequence[10] == 'C'
            and sum(residue != expected for residue, expected in zip(sequence, ref)) <= 3
        ):
            return [('H', (accession, ref, 0, 0), len(sequence))]
    if right and right.high_confidence and left.profile == 'P01857_CH1' and right.kind == 'VL':
        accession, ref, _ = IGHG_HINGES[0]
        tether = sequence[6:]
        if sequence.startswith(ref[:6]) and 4 <= len(tether) <= 30 and set(tether) <= {'G', 'S'}:
            return [('H', (accession, ref, 0, 0), 6), ('L', None, len(tether))]
    if right is not None and right.kind == 'CH2' and right.high_confidence and left.kind in {'CH1', 'CL'}:
        # One extra upstream residue can belong to the IgG1 hinge boundary.
        accession, reference_sequence, core_start = IGHG_HINGES[0]
        if len(sequence) == len(reference_sequence) + 1 and sum(
            residue != expected for residue, expected in zip(sequence[1:], reference_sequence)
        ) <= 1 and HINGE_CORE.match(sequence, core_start + 1):
            return [('H', (accession, reference_sequence, 0, 1), len(sequence))]
    if right is not None and right.kind == 'CH2' and right.high_confidence and (left.kind in VARIABLE | {'CH2', 'CH3'}):
        # A Gly/Ser linker can run straight into the hinge. Keep both regions.
        constant_one = SimpleNamespace(kind='CH1', high_confidence=True, profile='')
        for size in range(min(len(sequence) - 4, max(len(ref) for _, ref, _ in IGHG_HINGES)), 9, -1):
            prefix, suffix = sequence[:len(sequence) - size], sequence[len(sequence) - size:]
            found, hinge = gap_kind(suffix, constant_one, right)
            if found == 'H' and sum(prefix.count(c) for c in 'GS') / len(prefix) >= 0.65:
                return [('L', None, len(prefix)), ('H', hinge, size)]
        if right.profile == 'P01859_CH2':
            accession, ref, core = IGHG_HINGES[0]
            for offset in range(core + 1):
                suffix = ref[offset:-1]
                prefix = sequence[:-len(suffix)]
                if len(suffix) >= 9 and sequence.endswith(suffix) and REPEATED_LINKER.fullmatch(prefix):
                    return [('L', None, len(prefix)), ('H', (accession, ref, offset, 0), len(suffix))]
        _, ref, _ = IGHG_HINGES[0]
        if right.profile == 'P01857_CH2' and len(sequence) == len(ref) + 2 and sequence.startswith('AA'):
            found, hinge = gap_kind(sequence[2:], constant_one, right)
            if found == 'H':
                return [('L', None, 2), ('H', hinge, len(ref))]
    return [(kind, reference, len(sequence))]


def complete_ch2_starts(sequence, hits, raw_hits):
    """Use a comparably supported complete hit when it restores a recognizable hinge."""
    starts = {}
    for index, (left, right) in enumerate(zip(hits, hits[1:]), 1):
        if (right.kind != 'CH2' or left.kind not in VARIABLE | {'CH1', 'CL'}
                or not left.high_confidence or not right.high_confidence or not right.model_span
                or not 1 <= right.model_span[0] <= 6):
            continue
        if any(kind == 'H' for kind, _, _ in gap_parts(sequence[left.end:right.start], left, right)):
            continue
        candidates = [hit for hit in raw_hits if hit.kind == 'CH2' and hit.high_confidence
                      and hit.model_span and hit.model_span[0] == 0 and right.score - hit.score <= 6
                      and left.end < hit.start < right.start and right.start - hit.start <= 6
                      and abs(hit.end - right.end) <= 1
                      and any(kind == 'H' for kind, _, _ in gap_parts(sequence[left.end:hit.start], left, hit))]
        if candidates and len({(hit.start, hit.end) for hit in candidates}) == 1:
            starts[index] = max(candidates, key=lambda hit: (hit.score, hit.profile))
    return starts


def has_short_fab_linker(sequence: str, hits: list[Hit], variable_starts: dict[int, int]) -> bool:
    """Recognize a short linker before a complete CH1 in a tethered tandem Fab."""
    if len(hits) < 4 or tuple(hit.kind for hit in hits[:4]) != ('VH', 'CH1', 'VL', 'CH1'):
        return False
    if not all(hit.high_confidence for hit in hits[:4]):
        return False
    first_constant, light, second_constant = hits[1:4]
    if (sequence[light.end:second_constant.start] != 'SS'
            or not second_constant.model_span or second_constant.model_span[0] != 0
            or not second_constant.envelope or second_constant.envelope[0] != second_constant.start):
        return False
    start = variable_starts.get(2, light.start)
    tether = sequence[first_constant.end:start]
    return [kind for kind, _, _ in gap_parts(tether, first_constant, light)] == ['H', 'L']


def engineered_igg4_ch2_start(sequence: str, previous: Hit | ReferenceSplitPart | None,
                              hit: Hit | ReferenceSplitPart | None, position: int, start: int, end: int,
                              raw_hits: list[Hit]) -> tuple[int, tuple[str, str, int, int] | None]:
    if not (previous and hit and previous.profile == 'P01861_CH1' and previous.high_confidence
            and hit.profile == 'P01861_CH2' and hit.high_confidence and hit.model_span
            and 1 <= hit.model_span[0] <= 6):
        return start, None
    accession, reference, core_start = IGHG_HINGES[1]
    truncated = reference[:-1]
    hinge_end = position + len(truncated)
    observed = sequence[position:hinge_end]
    if not (hinge_end < start and HINGE_CORE.match(observed, core_start) and sum(
        residue != expected for residue, expected in zip(observed, truncated)
    ) <= 1):
        return start, None
    # A complete alternate CH2 can cover the lower hinge transition.
    if any(candidate.kind == 'CH2' and candidate.high_confidence and candidate.start == hinge_end
           and candidate.model_span and candidate.model_span[0] == 0
           and hit.score - candidate.score <= 6 and abs(candidate.end - end) <= 1 for candidate in raw_hits):
        return hinge_end, (accession, reference, 0, 0)
    return start, None


def canonical_ch2_start(sequence: str, hit: Hit | ReferenceSplitPart | None, previous_end: int,
                        references: dict[str, str]) -> int | None:
    """Reclaim a clipped CH2 prefix only when the reference and observed anchors agree."""
    if (not isinstance(hit, Hit) or not hit.high_confidence
            or not hit.model_span or not 1 <= hit.model_span[0] <= 7):
        return None
    if hit.profile == 'P01861_CH2':
        prefix, pattern = 'PEFLGGPS', IGG4_CANONICAL_GAP
    elif hit.profile in {'P01857_CH2', 'Y14737_CH2'}:
        prefix, pattern = IGG1_LOWER_HINGE_REFERENCE, IGG1_CANONICAL_GAP
    else:
        return None
    if not references.get(hit.profile, '').startswith(prefix):
        return None
    candidates = [index for index in range(max(previous_end, hit.start - 7), hit.start)
                  if pattern.match(sequence, index)
                  and (index == previous_end or (sequence[index - 1] == 'A'
                       and HINGE_CORE.fullmatch(sequence[max(previous_end, index - 6):index - 1])))]
    return candidates[0] if len(candidates) == 1 else None


def _terminal_ch3(sequence: str, hit: Hit, accession: str, supported: bool) -> bool:
    if supported and sequence.endswith('K'):
        anchor = CH3_TAIL_ANCHOR + CH3_TAIL_ANCHORS[accession]
        if sequence[:-1].endswith(anchor) or (sequence[-2] in AMINO_ACIDS and sequence[:-2].endswith(anchor)):
            return True
    tail = CH3_TAIL.search(sequence, hit.start)
    return bool(tail and tail.start() + len(CH3_TAIL_ANCHOR) <= hit.end
                and (tail[1] in (None, 'K') or (supported and tail[1] in AMINO_ACIDS)))


def ch3_tail_end(sequence: str, hit: Hit, boundary: int, references: dict[str, str]) -> int | None:
    if hit.kind != 'CH3' or not hit.high_confidence:
        return None
    accession = hit.profile.partition('_')[0]
    supported = accession in CH3_TAIL_ANCHORS and hit.profile in references
    if boundary == len(sequence) and 1 <= boundary - hit.end <= 3 and _terminal_ch3(sequence, hit, accession, supported):
        return boundary
    if not supported:
        return None
    # Anchor to the end of the CH3 profile before taking residues from a fusion gap.
    anchor = CH3_TAIL_ANCHOR + CH3_TAIL_ANCHORS[accession]
    if boundary < len(sequence) and hit.end >= boundary - 3 and sequence[:boundary].endswith(anchor + 'CK'):
        return boundary
    anchor += 'G'
    start = sequence.find(anchor, max(hit.start, hit.end - len(anchor)), min(boundary, hit.end + 3))
    if start < 0 or start + len(CH3_TAIL_ANCHOR) > hit.end:
        return None
    end = start + len(anchor)
    linker_start = end - 1
    downstream = sequence[linker_start:boundary]
    linker_length = len(downstream) if boundary < len(sequence) else _unprofiled_fusion_linker_length(downstream)
    if linker_length and re.fullmatch(r'(?:GGGGS)+', downstream[:linker_length]):
        return linker_start
    if sequence[end:boundary].startswith('K'):
        end += 1
    suffix = sequence[end:boundary]
    if end > hit.end and (
        not suffix or REPEATED_LINKER.match(suffix)
        or (boundary < len(sequence) and (
            _is_standard_linker(suffix)
            or (4 <= len(suffix) <= 100 and sum(suffix.count(residue) for residue in 'GS') / len(suffix) >= 0.65)
        ))
    ):
        return end
    return None


def _has_standard_linker_before(sequence: str, left: Hit | ReferenceSplitPart, cut: int,
                                references: dict[str, str]) -> bool:
    gap = sequence[left.end:cut]
    if _is_standard_linker(gap):
        return True
    if left.kind == 'CH1' and left.high_confidence:
        return _ch1_hinge_linker(gap, left) is not None
    if isinstance(left, Hit) and (tail := ch3_tail_end(sequence, left, cut, references)) is not None:
        return _is_standard_linker(sequence[tail:cut])
    return False


def _variable_nterm_starts(sequence: str, hits: list[Hit | ReferenceSplitPart],
                           split: tuple | None, references: dict[str, str]) -> dict[int, int]:
    starts = {}
    for index, hit in enumerate(hits):
        if (not isinstance(hit, Hit) or hit.kind not in VARIABLE or not hit.high_confidence
                or (split and hit in split) or not hit.envelope or not hit.model_span):
            continue
        left = hits[index - 1] if index else None
        earliest = max(left.end if left else 0, hit.envelope[0])
        if not 1 <= hit.start - earliest <= min(3, hit.model_span[0]):
            continue
        if left is not None:
            # The first exact match retains the longest linker, including an already exact gap.
            cut = next((cut for cut in range(hit.start, earliest - 1, -1)
                        if _has_standard_linker_before(sequence, left, cut, references)), None)
            if cut is not None:
                if cut < hit.start:
                    starts[index] = cut
                continue
            if isinstance(left, Hit) and (tail := ch3_tail_end(sequence, left, hit.start, references)) is not None:
                earliest = max(earliest, tail)
        if earliest < hit.start:
            starts[index] = earliest
    return starts


FAB_SHAPES = {('VH', 'CH1'): ('VL', 'CL'), ('VH', 'CL'): ('VL', 'CH1')}
FAB_COMPLEMENTS = FAB_SHAPES | {light: heavy for heavy, light in FAB_SHAPES.items()}
FabModule = tuple[tuple[int, int], bool]
FabCandidate = tuple[str, FabModule]
FabModules = dict[tuple[str, tuple[str, str]], list[FabModule]]


def intrachain_variable_pairs(domains: list[dict], fab_domains: frozenset[int] = frozenset()) -> list[tuple[int, int]]:
    candidates = []
    for left, linker, right in zip(domains, domains[1:], domains[2:]):
        if (linker['type'] == 'L' and linker['end'] - linker['start'] + 1 >= 12
                and {left['type'], right['type']} == {'VH', 'VL'}
                and not fab_domains.intersection((left['id'], right['id']))
                and all(d['confidence'] == 'high' and 'split' not in d for d in (left, right))):
            vh, vl = (left, right) if left['type'] == 'VH' else (right, left)
            candidates.append((vh['id'], vl['id']))
    anchored = {variable['id'] for variable, constant in zip(domains, domains[1:])
                if variable['type'] in {'VH', 'VL'} and constant['type'] in {'CH1', 'CL'}
                and constant['start'] == variable['end'] + 1 and constant['confidence'] == 'high'}
    independent = {domain_id for pair in candidates if not anchored.intersection(pair) for domain_id in pair}
    return [pair for pair in candidates if not (anchored.intersection(pair) and independent.intersection(pair))]


def _resolved_intrachain_variable_pairs(chain: dict, pending: list[str],
                                      fab_domains: frozenset[int] = frozenset(), warnings: list[dict] | None = None) -> list[tuple[int, int]]:
    domains = chain['domains']
    components: list[list[tuple[int, int]]] = []
    for pair in intrachain_variable_pairs(domains, fab_domains):
        if not components or not set(pair).intersection(components[-1][-1]):
            components.append([])
        components[-1].append(pair)
    resolved = []
    for component in components:
        if len(component) % 2 == 0:
            ids = sorted({domain_id for pair in component for domain_id in pair})
            message = f'{chain["name"]}: competing intrachain VH/VL pairings for domains {ids} require review.'
            pending.append(message)
            if warnings is not None:
                warnings.append({'code': 'intrachain_pairing', 'message': message, 'domain_ids': ids})
            continue
        # An even number of alternating domains has a unique partition into
        # adjacent, nonoverlapping pairs that covers every domain in the run.
        resolved.extend(component[::2])
    return resolved


def _complementary_fab_domains(arms: FabModules) -> dict[str, frozenset[int]]:
    chains_by_shape: dict[tuple[str, str], set[str]] = {}
    for (name, shape), matches in arms.items():
        if any(confident for _, confident in matches):
            chains_by_shape.setdefault(shape, set()).add(name)
    anchored: dict[str, set[int]] = {}
    for (name, shape), matches in arms.items():
        if chains_by_shape.get(FAB_COMPLEMENTS[shape], set()) - {name}:
            anchored.setdefault(name, set()).update(variable for (variable, _), confident in matches if confident)
    return {name: frozenset(ids) for name, ids in anchored.items()}


def fab_arms(chains: list[dict]) -> FabModules:
    arms: FabModules = {}
    for chain in chains:
        domains = chain['domains']
        scfab = {domain_id for vh, vl, _, _ in scfab_domain_pairs(domains) for domain_id in (vh, vl)}
        anchors = [region for region in domains if region['type'] not in {'X', 'L'}]
        for variable, constant in zip(anchors, anchors[1:]):
            shape = variable['type'], constant['type']
            if (shape not in FAB_COMPLEMENTS or variable['id'] in scfab or 'split' in variable
                    or not 0 <= constant['start'] - variable['end'] - 1 <= 3):
                continue
            confident = all(region['confidence'] == 'high' for region in (variable, constant))
            arms.setdefault((chain['name'], shape), []).append(((variable['id'], constant['id']), confident))
    anchored = _complementary_fab_domains(arms)
    tethered = {chain['name']: {domain_id for pair in intrachain_variable_pairs(
        chain['domains'], anchored.get(chain['name'], frozenset())) for domain_id in pair} for chain in chains}
    return {key: candidates for key, matches in arms.items()
            if (candidates := [match for match in matches if match[0][0] not in tethered[key[0]]])}


PreparedChain = tuple[Chain, list[Hit], list[Hit | ReferenceSplitPart], list[tuple[int, int]], tuple | None, str, bool]


def _preview_fab_regions(prepared: PreparedChain) -> dict:
    chain, _, hits, bounds, split, _, _ = prepared
    regions = []
    for index, (hit, (start, end)) in enumerate(zip(hits, bounds)):
        if regions and start > regions[-1]['end']:
            gap_start = regions[-1]['end']
            for kind, hinge, size in gap_parts(chain.sequence[gap_start:start], hits[index - 1], hit):
                region = {'type': kind, 'start': gap_start + 1, 'end': gap_start + size}
                if hinge:
                    region['_hinge_accession'] = hinge[0]
                regions.append(region)
                gap_start += size
        region = _hit_region(hit, index, start, end)
        if split and hit in split:
            region['split'] = split.index(hit) + 1
        regions.append(region)
    return {'name': chain.name, 'domains': regions}


FabPreview = tuple[Chain, list[Hit | ReferenceSplitPart], list[tuple[int, int]]]
CrossedModule = tuple[str, int, UpperHinge | None, str | None]


def _crossed_hinge_witness(long: FabPreview, cl_index: int) -> HingeMatch | None:
    chain, hits, bounds = long
    if cl_index + 1 >= len(hits):
        return None
    cl, ch2 = hits[cl_index:cl_index + 2]
    gap = chain.sequence[bounds[cl_index][1]:bounds[cl_index + 1][0]]
    kind, witness = gap_kind(gap, cl, ch2)
    if kind == 'H' and witness and ch2.profile == f'{witness[0]}_CH2':
        return witness
    return None


def _crossed_upper_hinge(witness: HingeMatch | None, short: FabPreview, ch1_index: int,
                         references: dict[str, str]) -> UpperHinge | None:
    chain, hits, bounds = short
    if ch1_index != len(hits) - 1:
        return None
    return terminal_upper_hinge(chain.sequence, hits[ch1_index], bounds[ch1_index][1], witness, references)


def _intact_crossed_seam(witness: HingeMatch | None, short: FabPreview, ch1_index: int,
                         references: dict[str, str]) -> bool:
    if not witness or witness[0] not in {'P01859', 'P01860', 'P01861'} or witness[2:] != (0, 0):
        return False
    chain, hits, bounds = short
    ch1 = hits[ch1_index]
    profile = f'{witness[0]}_CH1'
    reference = references.get(profile)
    end = bounds[ch1_index][1]
    return bool(reference and ch1.profile == profile and end == ch1.end == len(chain.sequence)
                and ch1.model_span and ch1.model_span[1] == len(reference)
                and chain.sequence[end - 11:end] == reference[-11:])


def _crossed_module_pair(prepared: list[PreparedChain], pending: list[str],
                         references: dict[str, str]) -> CrossedModule | None:
    """Locate crossed modules and test whether their hinge boundaries complement one another."""
    previews = [_preview_fab_regions(item) for item in prepared]
    by_name = {chain.name: (chain, hits, bounds) for chain, _, hits, bounds, _, _, _ in prepared}
    arms = fab_arms(previews)
    vh = [(name, module) for (name, shape), candidates in arms.items() if shape == ('VH', 'CL') for module in candidates]
    vl = [(name, module) for (name, shape), candidates in arms.items() if shape == ('VL', 'CH1') for module in candidates]
    if vh and vl:
        if len(vh) != 1 or len(vl) != 1:
            pending.append('Crossed Fab pairing requires review: multiple complementary module assignments remain possible.')
            return None
        cl_name, ((_, cl_index), cl_confident) = vh[0]
        ch1_name, ((_, ch1_index), ch1_confident) = vl[0]
        if cl_name != ch1_name and cl_confident and ch1_confident:
            witness = _crossed_hinge_witness(by_name[cl_name], cl_index)
            upper = _crossed_upper_hinge(witness, by_name[ch1_name], ch1_index, references)
            return ch1_name, ch1_index, upper, None
        return None

    long_arms = [(name, index) for (name, shape), matches in arms.items() if shape == ('VL', 'CL')
                 for (_, index), confident in matches if confident]
    short_arms = [(name, index) for (name, shape), matches in arms.items() if shape == ('VH', 'CH1')
                  and tuple(hit.kind for hit in by_name[name][1]) == ('VH', 'CH1')
                  for (_, index), confident in matches if confident]
    swaps = []
    for cl_name, cl_index in long_arms:
        _, hits, bounds = by_name[cl_name]
        if (tuple(hit.kind for hit in hits) == ('VL', 'CL', 'CH2', 'CH3') and hits[-1].high_confidence
                and bounds[-2][1] == bounds[-1][0]):
            witness = _crossed_hinge_witness(by_name[cl_name], cl_index)
            for ch1_name, ch1_index in short_arms:
                short = by_name[ch1_name]
                upper = _crossed_upper_hinge(witness, short, ch1_index, references)
                if upper or _intact_crossed_seam(witness, short, ch1_index, references):
                    swaps.append((ch1_name, ch1_index, upper, cl_name))
    if len(swaps) > 1:
        pending.append('Crossed Fab pairing requires review: multiple complementary module assignments remain possible.')
    return swaps[0] if len(swaps) == 1 else None


def _crossed_annotations(chains: list[dict], partners: dict[int, list[int]], upper_hinges: dict[int, UpperHinge],
                         records: dict[int, str], pending: list[str]) -> list[dict]:
    by_id = {d['id']: (chain['name'], d, chain['domains'][index + 1:index + 2])
             for chain in chains for index, d in enumerate(chain['domains']) if 'split' not in d}
    arms = []
    for ch1_id, upper in upper_hinges.items():
        ch1_name, ch1, _ = by_id[ch1_id]
        peers = partners.get(ch1_id, ())
        for cl_id in peers if len(peers) == 1 else ():
            cl_name, cl, after = by_id[cl_id]
            if cl['type'] == 'CL' and after and after[0]['type'] == 'H' and after[0]['start'] == cl['end'] + 1:
                arms.append(describe_crossed_arm(ch1_name, cl_name, ch1, cl, after[0], upper, records))
                break
        else:
            pending.append(f'{ch1_name}: upper hinge located but the complementary CL and hinge cannot bind uniquely.')
    return arms


def _equivalent_fab_copies(chains: list[dict], heavy: list[FabCandidate], light: list[FabCandidate],
                           records: dict[int, str]) -> list[dict]:
    """Use display order for independent copies with the same local Fab evidence."""
    candidates = heavy + light
    if (len(heavy) != len(light) or len(heavy) < 2 or len({name for name, _ in candidates}) != len(candidates)
            or not all(confident for _, (_, confident) in candidates)):
        return []
    by_name = {chain['name']: chain['domains'] for chain in chains}

    def signature(candidate: FabCandidate) -> tuple:
        name, ((variable, constant), _) = candidate
        domains = by_name[name]
        index, region = next((index, d) for index, d in enumerate(domains) if d['id'] == constant)
        # DVD-Ig can have different outer arms even when the inner Fab sequences match.
        kind = 'VH' if region['type'] == 'CH1' else 'VL'
        outer = _dvd_outer_domain(domains, kind, variable)
        after = domains[index + 1:index + 2]
        profile = region.get('profile')
        hinge = records[after[0]['id']][:5] if kind == 'VH' and profile != 'P01861_CH1' and after and after[0]['type'] == 'H' else None
        return records[variable], records[constant], records.get(outer), profile, hinge

    if any(len({signature(candidate) for candidate in copies}) != 1 for copies in (heavy, light)):
        return []
    return [{'heavy': long[0], 'light': short[0], 'confidence': 'tentative', 'evidence': 'equivalent_fab_copies'}
            for long, short in zip(heavy, light, strict=True)]


def infer_fab_pairs(chains: list[dict], arms: FabModules, common_light_pairs: list[dict], records: dict[int, str],
                    pending: list[str], warnings: list[dict], swapped: tuple[str, str] | None = None) -> list[dict]:
    fc_chains = {chain['name'] for chain in chains if any(d['type'] == 'CH3' for d in chain['domains'])}
    shared_heavy = {name for pair in common_light_pairs for name in pair['heavy']}
    unassigned_hinge = {chain['name'] for chain in chains if chain['name'] in shared_heavy
                        and any(a['type'] == 'CH1' and b['type'] == 'X' and c['type'] == 'CH2'
                                for a, b, c in zip(chain['domains'], chain['domains'][1:], chain['domains'][2:]))}
    pairs = [{
        'heavy': swapped[0],
        'light': swapped[1],
        'confidence': 'tentative',
        'evidence': 'crossed_fab_swap_modules',
    }] if swapped else []
    def modules(shape: tuple[str, str]) -> list[FabCandidate]:
        return [(name, arm) for (name, pair_shape), matches in arms.items() if pair_shape == shape for arm in matches]

    def unique_pair(heavy: list[FabCandidate], light: list[FabCandidate], *, crossed: bool) -> list[dict]:
        if len(heavy) != 1 or len(light) != 1:
            return []
        (vh_chain, (_, vh_confident)), (vl_chain, (_, vl_confident)) = heavy[0], light[0]
        if vh_chain == vl_chain or not (vh_confident and vl_confident):
            return []
        heavy_name, light_name = (vl_chain, vh_chain) if crossed and vl_chain in fc_chains and vh_chain not in fc_chains else (vh_chain, vl_chain)
        return [{'heavy': heavy_name, 'light': light_name, 'confidence': 'tentative',
                 'evidence': 'crossed_fab_modules' if crossed else 'conventional_fab_modules'}]

    crossed = unique_pair(modules(('VH', 'CL')), modules(('VL', 'CH1')), crossed=True)
    # A domain-level crossover consumes different modules, even on the same tandem chain.
    heavy = [(name, arm) for name, arm in modules(('VH', 'CH1'))
             if name not in unassigned_hinge and (not swapped or name != swapped[1])]
    light = [(name, arm) for name, arm in modules(('VL', 'CL')) if not swapped or name != swapped[0]]
    equivalent = _equivalent_fab_copies(chains, heavy, light, records)
    if not equivalent and not common_light_pairs and heavy and light and (len(heavy) > 1 or len(light) > 1):
        _warn(pending, warnings, 'fab_pairing',
              'Conventional Fab pairing and disulfides require review: competing VH–CH1 and VL–CL modules.')
    return pairs + (equivalent or unique_pair(heavy, light, crossed=False)) + crossed


def _fc_pair_signature(eu: dict) -> str | None:
    role = fc_pairing_role(eu, allow_unpaired_artig=True)
    sites = igg4_cfae_sites(eu)
    if role == 'cFAE-F405L-R409K':
        return role if sites == ('L', 'K') else None
    # WT-at-405/409 is only a candidate role; do not add it to the EU annotation.
    return role or {('F', 'R'): 'IgG4-WT-405-409', ('L', 'R'): 'cFAE-F405L', ('F', 'K'): 'cFAE-R409K'}.get(sites)


def _fc_pairing_module(chain: dict, notes: list[str]) -> tuple[str | None, str] | None:
    name, domains = chain['name'], chain['domains']
    fc = [domain for domain in domains if domain['type'] in {'CH2', 'CH3'}]
    if [d['type'] for d in fc] != ['CH2', 'CH3'] or any(d['confidence'] != 'high' or 'split' in d for d in fc):
        return None
    ch2, ch3 = fc
    eu = ch3.get('eu', {})
    roles = fc_roles(eu)
    if len(roles) > 1:
        notes.append(f'{name}: Multiple CH3 pairing signatures ({", ".join(roles)}) require review.')
        return None
    role = _fc_pair_signature(eu)
    if domains.index(ch3) != domains.index(ch2) + 1 or ch2.get('end', 0) + 1 != ch3.get('start', 1):
        if role:
            notes.append(f'{name}: CH3 signature {role}; CH2 and CH3 are separated. '
                         'Review the intervening segment before assigning Fc pairing or disulfides.')
        return None
    return role, eu.get('reference') or ch3.get('profile', '').partition('_')[0]


def _compatible_fc_pair(modules: list[tuple[str, str | None, str]]) -> dict | None:
    engineered = [(name, role) for name, role, _ in modules if role and role != 'IgG4-WT-405-409']
    # REM E356K alone also matches a provisional ART-S3 role.
    rem_copies = all(charge_role_family(role) == ('ARTS3', 'pos') and reference == 'Y14737'
                     for _, role, reference in modules)
    subclasses = {'IgG1' if ref == 'Y14737' else HEAVY_SUBCLASSES[ref]
                  for _, _, ref in modules if ref in HEAVY_SUBCLASSES}
    if (not engineered or rem_copies) and len(subclasses) <= 1:
        return {'chains': [name for name, _, _ in modules], 'confidence': 'tentative', 'evidence': COMPATIBLE_FC_PAIR}
    return None


def _role_chains(signatures: dict[str, list[str]], key: str) -> list[str]:
    """Charge roles are keyed by family and sign so each chain can use its own background."""
    family_sign = charge_role_family(key)
    if family_sign is None:
        return signatures.get(key, [])
    return [name for role, names in signatures.items()
            if charge_role_family(role) == family_sign for name in names]


def infer_fc_pairs(chains: list[dict], pending: list[str] | None = None) -> list[dict]:
    notes = [] if pending is None else pending
    eligible = [chain for chain in chains if not any(domain['type'] in {'CH4', 'CHS'} for domain in chain['domains'])]
    signatures: dict[str, list[str]] = {}
    modules: list[tuple[str, str | None, str]] = []
    for chain in eligible:
        if module := _fc_pairing_module(chain, notes):
            role, reference = module
            modules.append((chain['name'], role, reference))
            if role and (role not in {'cFAE-F405L', 'cFAE-K409R'} or reference in {'P01857', 'Y14737'}):
                signatures.setdefault(role, []).append(chain['name'])
    pairs = []
    for first, second, design in (
        ('KIH-knob', 'KIH-hole', 'kih'), ('cFAE-F405L', 'cFAE-K409R', 'cfae'),
        ('cFAE-F405L-R409K', 'IgG4-WT-405-409', 'cfae'),
        *((a, b, family.lower().replace('-', '_')) for a, b, family in NONCOVALENT_ROLES),
        ('DDKK-pos', 'DDKK-neg', 'ddkk'), ('ARTS3-pos', 'ARTS3-neg', 'arts3'),
    ):
        left, right = _role_chains(signatures, first), _role_chains(signatures, second)
        if len(left) == len(right) == 1:
            partners = {'knob': left[0], 'hole': right[0]} if design == 'kih' else {'chains': [left[0], right[0]]}
            pairs.append(dict(**partners, confidence='tentative', evidence=f'complementary_{design}_eu_signatures'))
        elif left and right:
            notes.append(f'Competing {design} Fc partners ({", ".join(left)} / {", ".join(right)}) require review.')
    ch3_count = sum(domain['type'] == 'CH3' for chain in eligible for domain in chain['domains'])
    if not pairs and len(modules) == ch3_count == 2 and (pair := _compatible_fc_pair(modules)):
        pairs.append(pair)
    paired = {name for pair in pairs for name in fc_chain_names(pair)}
    for name, role, _ in modules:
        if name not in paired and role and role != 'IgG4-WT-405-409':
            notes.append(f'{name}: Fc pairing role {role} requires a complementary Fc chain.')
    return pairs


def fc_chain_names(pair):
    return pair['chains'] if 'chains' in pair else (pair['knob'], pair['hole'])


def _common_light_shape(domains: list[dict], sequence: str) -> tuple[str, ...]:
    shape = []
    for index, domain in enumerate(domains):
        kind = domain['type']
        if kind == 'X':
            if index == 0 and domain.get('candidate', {}).get('evidence') == 'signal_peptide':
                continue
            if index == len(domains) - 1 and re.fullmatch(r'H{5,10}', sequence[domain['start'] - 1:domain['end']]):
                continue
            if (index > 0 and index + 1 < len(domains) and domains[index - 1]['type'] == 'CH1'
                    and domains[index + 1]['type'] == 'CH2' and domain.get('candidate', {}).get('type') == 'H'):
                kind = 'H'
            else:
                return ()
        if kind not in {'L', 'H'} and (domain['confidence'] != 'high' or 'split' in domain):
            return ()
        shape.append(kind)
    return tuple(shape)


def _is_common_light_heavy(shape: tuple[str, ...]) -> bool:
    if shape.count('CH1') != 1:
        return False
    extensions = {(), ('VHH',), ('VH', 'L', 'VL'), ('VL', 'L', 'VH'), ('CH2', 'CH3')}
    index = shape.index('CH1') - 1
    for module in (('VH', 'CH1', 'H', 'CH2', 'CH3'), ('VH', 'CH1', 'CH2', 'CH3')):
        end = index + len(module)
        if index >= 0 and shape[index:end] == module:
            upstream, downstream = shape[:index], shape[end:]
            if upstream[-1:] == ('L',):
                upstream = upstream[:-1]
            if downstream[:1] == ('L',):
                downstream = downstream[1:]
            return upstream in extensions and downstream in extensions
    return False


def infer_common_light_pairs(chains: list[dict], sequences: dict[str, str], arms: FabModules) -> list[dict]:
    if len(chains) not in {3, 4}:
        return []
    heavy, light = [], []
    for chain in chains:
        name, domains = chain['name'], chain['domains']
        sequence = sequences[name]
        shape = _common_light_shape(domains, sequence)
        heavy_arms = arms.get((name, ('VH', 'CH1')), ())
        light_arms = arms.get((name, ('VL', 'CL')), ())
        if len(heavy_arms) == 1 and heavy_arms[0][1] and _is_common_light_heavy(shape):
            vh_id = heavy_arms[0][0][0]
            vh = next(domain for domain in domains if domain['id'] == vh_id)
            heavy.append((name, sequence[vh['start'] - 1:vh['end']]))
        elif len(light_arms) == 1 and light_arms[0][1] and shape == ('VL', 'CL'):
            light.append(name)
    if len(heavy) != 2 or len(light) != len(chains) - 2 or heavy[0][1] == heavy[1][1]:
        return []
    if len(light) == 1:
        return [{
            'heavy': [name for name, _ in heavy],
            'light': light[0],
            'confidence': 'tentative',
            'evidence': 'two_distinct_igg_arms_single_conventional_light',
        }]
    if sequences[light[0]] == sequences[light[1]]:
        return [{'heavy': [name], 'light': copy, 'confidence': 'tentative', 'evidence': 'sequence_identical_light_copies'}
                for (name, _), copy in zip(heavy, light)]
    return []


def _standalone_fv_pair(chains: list[dict]) -> tuple[int, int] | None:
    domains_by_chain = [[d for d in chain['domains'] if d.get('candidate', {}).get('evidence') != 'signal_peptide'] for chain in chains]
    if len(chains) != 2 or any(len(domains) != 1 for domains in domains_by_chain):
        return None
    domains = {d['type']: d['id'] for physical in domains_by_chain for d in physical
               if d['confidence'] == 'high' and 'split' not in d}
    return (domains['VH'], domains['VL']) if domains.keys() == {'VH', 'VL'} else None


def _dvd_outer_domain(domains: list[dict], kind: str, inner: int) -> int | None:
    if len(domains) >= 3:
        outer, linker, variable = domains[:3]
        if ((outer['type'], linker['type'], variable['type']) == (kind, 'L', kind)
                and variable['id'] == inner and outer['confidence'] == 'high' and 'split' not in outer
                and outer['end'] + 1 == linker['start'] and linker['end'] + 1 == variable['start']):
            return outer['id']
    return None


def _link_partners(partners: dict[int, list[int]], left: int, right: int) -> None:
    partners.setdefault(left, []).append(right)
    partners.setdefault(right, []).append(left)


def _add_intrachain_pairs(chains: list[dict], arms: FabModules, partners: dict[int, list[int]],
                          variable_pairs: list[tuple[int, int]], pending: list[str], warnings: list[dict]) -> None:
    anchored = _complementary_fab_domains(arms)
    for chain in chains:
        for vh, vl, ch1, cl in scfab_domain_pairs(chain['domains']):
            if not any(partners.get(domain) for domain in (vh, vl, ch1, cl)):
                variable_pairs.append((vh, vl))
                _link_partners(partners, vh, vl)
                _link_partners(partners, ch1, cl)
                for linker in chain['domains']:
                    if linker['type'] == 'L' and min(ch1, cl) < linker['id'] < max(ch1, cl):
                        length = linker['end'] - linker['start'] + 1
                        if length < 30:
                            _warn(pending, warnings, 'scfab_short', f"scFab auto-paired. Review short linker ({length} aa).", linker['id'])
        pairs = _resolved_intrachain_variable_pairs(chain, pending, anchored.get(chain['name'], frozenset()), warnings)
        for vh, vl in pairs:
            variable_pairs.append((vh, vl))
            _link_partners(partners, vh, vl)


def _add_dvd_outer_pair(heavy: list[dict], light: list[dict], vh: int, vl: int,
                        partners: dict[int, list[int]], variable_pairs: list[tuple[int, int]]) -> None:
    outer_vh = _dvd_outer_domain(heavy, 'VH', vh)
    outer_vl = _dvd_outer_domain(light, 'VL', vl)
    if outer_vh is not None and outer_vl is not None:
        variable_pairs.append((outer_vh, outer_vl))
        _link_partners(partners, outer_vh, outer_vl)


def construct_pairs(chains: list[dict], fab_pairs: list[dict], fc_pairs: list[dict], common_light_pairs: list[dict],
                    pending: list[str], arms: FabModules, warnings: list[dict]) -> tuple[dict[int, list[int]], list[tuple[int, int]]]:
    ch3_ids = {chain['name']: d['id'] for chain in chains for d in chain['domains'] if d['type'] == 'CH3'}
    chain_domains = {chain['name']: chain['domains'] for chain in chains}
    partners = {}
    variable_pairs = []
    linked_arms = set()

    def fab(heavy_name: str, light_name: str, shape: tuple[str, str], equivalent: bool = False) -> None:
        (vh, heavy_constant), _ = arms[heavy_name, shape][0]
        (vl, light_constant), _ = arms[light_name, FAB_SHAPES[shape]][0]
        if (vh, vl) in linked_arms:
            return
        linked_arms.add((vh, vl))
        variable_pairs.append((vh, vl))
        _link_partners(partners, vh, vl)
        _link_partners(partners, heavy_constant, light_constant)
        if equivalent:
            _add_dvd_outer_pair(chain_domains[heavy_name], chain_domains[light_name], vh, vl, partners, variable_pairs)

    for pair in fab_pairs:
        shape = ('VH', 'CL') if pair['evidence'] == 'crossed_fab_modules' else ('VH', 'CH1')
        first, second = pair['heavy'], pair['light']
        if (first, shape) not in arms or (second, FAB_SHAPES[shape]) not in arms:
            first, second = second, first
        fab(first, second, shape, equivalent=pair['evidence'] == 'equivalent_fab_copies')
    for pair in common_light_pairs:
        for heavy in pair['heavy']:
            fab(heavy, pair['light'], ('VH', 'CH1'))
    for pair in fc_pairs:
        left, right = fc_chain_names(pair)
        _link_partners(partners, ch3_ids[left], ch3_ids[right])
    _add_intrachain_pairs(chains, arms, partners, variable_pairs, pending, warnings)
    return partners, variable_pairs


def specificity_labels(variable_sequences, variable_pairs, partners):
    groups = {domain_id: (kind, seq) for domain_id, (kind, seq) in variable_sequences.items()}
    shared = set()
    for vh, vl in variable_pairs:
        key = ('VH/VL', variable_sequences[vh][1], variable_sequences[vl][1])
        groups[vh] = groups[vl] = key
        if len(partners[vl]) > 1:
            shared.add(vl)
    labels = {}
    by_group = {}
    # Allocate VH/VL arm labels before VHH fusion labels, independent of chain order.
    order = sorted(groups, key=lambda domain_id: groups[domain_id][0] == 'VHH')
    for domain_id in order:
        key = groups[domain_id]
        if domain_id in shared:
            continue
        if key not in by_group and len(by_group) < 26:
            by_group[key] = chr(ord('a') + len(by_group))
        if key in by_group:
            labels[domain_id] = '.' + by_group[key]
    return labels


def _bond_references(partners: dict[int, list[int]], bonds: list[dict[str, Any]]) -> dict[int, str]:
    counts: dict[tuple[int, int], int] = {}
    for bond in bonds:
        a, b = bond['left']['domainId'], bond['right']['domainId']
        for pair in ((a, b), (b, a)):
            counts[pair] = counts.get(pair, 0) + 1
    references = {}
    for domain, peers in partners.items():
        suffix = [counts.get((domain, peer), 0) for peer in peers]
        count_text = '{' + ','.join(map(str, suffix)) + '}' if any(suffix) else ''
        references[domain] = f'({domain}:{",".join(map(str, peers))}){count_text}'
    return references


def _finalize_fc_annotations(sequence: str, domains: list[dict], tokens: list[tuple[str, int, str]],
                             evidence: EuProvenance) -> None:
    composites = composite_fc_domains(domains)
    for index, domain in enumerate(domains):
        kind, domain_id = domain['type'], domain['id']
        eu = domain.get('eu')
        if kind not in {'CH2', 'CH3'} or eu is None:
            continue
        if kind == 'CH3':
            start, end = domain['start'], domain['end']
            following = domains[index + 1] if index + 1 < len(domains) else None
            has_fusion_boundary = bool(following and following['start'] == end + 1 and not following.get('split')
                                       and (following['type'] == 'L' or following['confidence'] == 'high'))
            extend_ch3_tail_eu(eu, sequence[start - 1:end], start, is_chain_terminal=end == len(sequence),
                               has_fusion_boundary=has_fusion_boundary)
            if has_fusion_boundary and any(site['eu'] == 446 for site in eu['deletions']):
                evidence.depend(domain_id, [following['id']])
            mapped_start, mapped_end = evidence.spans[domain_id]
            if eu['residues']:
                evidence.spans[domain_id] = (mapped_start, max(mapped_end, eu['residues'][-1]['chain_position']))
        flags, comments = preset_comments(kind, eu, composites=composites.get(domain_id, frozenset()))
        prefix, _, existing = tokens[index]
        tokens[index] = (kind + flags + prefix[len(kind):], domain_id, existing + comments)


HEAVY_SUBCLASSES = {'P01857': 'IgG1', 'Y14737': 'IgG1(REM)', 'P01859': 'IgG2', 'P01860': 'IgG3', 'P01861': 'IgG4'}
LIGHT_PROFILES = {'human_K': 'kappa', 'human_L': 'lambda', 'P01834_CL': 'kappa', **dict.fromkeys(LAMBDA_PROFILES, 'lambda')}


def _recognized_light_type(hit: Hit | ReferenceSplitPart, raw_hits: list[Hit]) -> str | None:
    light_type = LIGHT_PROFILES.get(hit.profile)
    if hit.kind not in {'VL', 'CL'} or not light_type or not hit.high_confidence:
        return None
    for candidate in raw_hits:
        competing_type = LIGHT_PROFILES.get(candidate.profile)
        if (candidate.kind == hit.kind and competing_type and competing_type != light_type
                and candidate.high_confidence and not candidate.split_only and hit.score - candidate.score <= 6
                and 5 * (min(hit.end, candidate.end) - max(hit.start, candidate.start)) >= 4 * (hit.end - hit.start)):
            return None
    return light_type


def _reference_metadata(molecule: dict, light_types: dict[int, str], observations: dict[int, dict]) -> dict[int, dict]:
    metadata: dict[int, dict] = {domain_id: {'lightType': value} for domain_id, value in light_types.items()}
    for domain_id, observation in observations.items():
        metadata.setdefault(domain_id, {})['observedJunction'] = observation
    for chain in molecule['chains']:
        for domain in chain['domains']:
            presets = (domain.get('eu') or {}).pop('_preset_ownership', None)
            if presets:
                metadata.setdefault(domain['id'], {})['presets'] = presets
    for record in molecule['domain_annotations']:
        eu = record.get('eu')
        if not eu or eu.get('alternate_reference'):
            continue
        domain_id = record['domain_id']
        if record['domain_type'] == 'CL':
            light_type = LIGHT_PROFILES.get(eu['profile'])
            if light_type:
                metadata.setdefault(domain_id, {})['lightType'] = light_type
        else:
            subclass = HEAVY_SUBCLASSES.get(eu['reference'])
            if subclass:
                metadata.setdefault(domain_id, {})['subclass'] = subclass
    return metadata


def _uncovered_hinge(domains: list[dict], records: dict[int, str], references: dict) -> str | None:
    """A hinge can contradict a nearest hit when the model lacks that subclass."""
    for gap, right in zip(domains, domains[1:]):
        if gap['type'] not in {'H', 'X'} or right['type'] != 'CH2':
            continue
        sequence = records[gap['id']]
        if IGG2_HINGE.fullmatch(sequence.removesuffix('A')):
            sequence = sequence.removesuffix('A')
        match = _match_igg_hinge(sequence)
        if match and match[0] in {'P01859', 'P01860'} and not any(key.startswith(match[0] + '_') for key in references):
            gap['_hinge_accession'] = match[0]
            return match[0]
    return None


def _usable_hinge_reference(accession: str, left: Hit | ReferenceSplitPart | None,
                            right: Hit | ReferenceSplitPart | None, references: dict[str, str]) -> bool:
    if right is None:
        # A matched Fab or F(ab')₂ terminal hinge is anchored by its own CH1.
        return (left is not None and left.high_confidence
                and left.profile == f'{accession}_CH1' and left.profile in references)
    if right.kind != 'CH2' or not right.high_confidence:
        return False
    if (accession == 'P01859' and left is not None and left.profile == 'P01859_CH1'
            and right.profile == 'P01861_CH2'):
        return left.profile in references and right.profile in references
    # In the alternate-start path the complete CH2 can be from a different
    # subclass. The recognized IgG4 hinge motif still determines its own EU sites.
    return f'{accession}_CH2' in references and (accession == 'P01861' or right.profile == f'{accession}_CH2')


def _annotate_hit_eu(chain: Chain, hit: Hit | ReferenceSplitPart, previous: Hit | ReferenceSplitPart | None,
                     domain: dict, raw_hits: list[Hit], references: dict[str, str], evidence: EuProvenance,
                     hit_ids: dict[Hit | ReferenceSplitPart, int], gap_ids: range) -> None:
    if not isinstance(hit, Hit) or hit.profile not in references:
        return
    context_hits: list[Hit | ReferenceSplitPart] = []
    consensus_cysteines: dict[int, int] = {}
    eu = annotate_eu(chain.sequence, hit, raw_hits, references, previous, context_hits=context_hits,
                     consensus_cysteines=consensus_cysteines)
    if eu is None:
        return
    domain_id = domain['id']
    eu['unnumbered'] = domain['end'] - domain['start'] + 1 - len(eu['residues'])
    domain['eu'] = eu
    if consensus_cysteines:
        domain['_consensus_cysteines'] = consensus_cysteines
    evidence.spans[domain_id] = (hit.start + 1, hit.end)
    if context_hits:
        evidence.depend(domain_id, [*(hit_ids[anchor] for anchor in context_hits), *gap_ids])


def _hinge_context(domain_id: int, previous: Hit | ReferenceSplitPart | None,
                   next_hit: Hit | ReferenceSplitPart | None, hits: list[Hit | ReferenceSplitPart]) -> tuple[int, list[Hit | ReferenceSplitPart]]:
    # A fusion hinge at the start of the chain needs an abutting CH2/CH3.
    anchors = [previous, next_hit] if previous else hits[:2]
    return domain_id, [anchor for anchor in anchors if anchor is not None]


def _publish_domain_annotations(molecule: dict, physical_sequences: dict[str, str], final_sequences: dict[int, str],
                                evidence: EuProvenance, eu_references: dict[str, str], trace: dict | None) -> None:
    queries: list[tuple[dict, str]] = []
    molecule['domain_annotations'] = import_domain_annotations(molecule['chains'], physical_sequences, final_sequences,
                                                                evidence, bool(eu_references), queries)
    if trace is not None:
        trace[molecule['id']]['variable_queries'] = queries


def _record_fc_pairs(fc_pairs: list[dict], regions: dict[str, dict]) -> None:
    for pair in fc_pairs:
        if pair['evidence'] != 'complementary_arts3_eu_signatures':
            continue
        for name in pair['chains']:
            ch3 = next(d for d in regions[name]['domains'] if d['type'] == 'CH3')
            if role := fc_pairing_role(ch3['eu'], allow_unpaired_artig=True):
                ch3['eu']['pairing_role'] = role


def _review_limited_subclass_boundaries(name: str, domains: list[dict], pending: list[str]) -> None:
    for ch1, gap, ch2 in zip(domains, domains[1:], domains[2:]):
        if (ch1['type'], gap['type'], ch2['type']) == ('CH1', 'X', 'CH2'):
            for accession in ('P01859', 'P01860'):
                if (ch1.get('profile'), ch2.get('profile')) == (f'{accession}_CH1', f'{accession}_CH2'):
                    detail = ' Polymorphic hinge candidate contains repeated CPRCP motifs.' if (
                        gap.get('candidate', {}).get('evidence') == 'igg3_polymorphic_hinge'
                    ) else ''
                    pending.append(f'{name}: {HEAVY_SUBCLASSES[accession]} Fc hinge is unassigned; '
                                   f'disulfides require review.{detail}')
    if not domains:
        return
    terminal = domains[-1]
    ch3 = domains[-2] if terminal['type'] == 'X' and len(domains) > 1 else terminal
    accession = ch3.get('profile', '').partition('_')[0]
    if ch3['type'] == 'CH3' and accession in {'P01859', 'P01860'}:
        residues = ch3.get('eu', {}).get('residues', ())
        if terminal is not ch3 or not residues or residues[-1]['chain_position'] != ch3['end']:
            pending.append(f'{name}: {HEAVY_SUBCLASSES[accession]} CH3 C-terminal tail has unnumbered residues; review its boundary.')


def _finalize_molecule_fc(annotated: list[dict], constructs: list[list[tuple[str, int, str]]],
                          sequences: dict[str, str], eu_evidence: EuProvenance, pending: list[str],
                          warnings: list[dict]) -> None:
    for chain, tokens in zip(annotated, constructs):
        name, domains = chain['name'], chain['domains']
        _finalize_fc_annotations(sequences[name], domains, tokens, eu_evidence)
        start = len(pending)
        _review_limited_subclass_boundaries(name, domains, pending)
        warnings.extend({'code': 'fc_boundary', 'message': message} for message in pending[start:])
        for domain in domains:
            eu = domain.get('eu')
            if eu and eu.get('tail_ambiguous'):
                _warn(pending, warnings, 'ch3_ambiguous', f'{name}: ambiguous CH3 tail. Review EU 444–447.', domain['id'])
            if eu and eu.get('alternate_reference'):
                message = f'{name}: {domain["type"]} EU reference ambiguous ({eu["profile"]} / {eu["alternate_reference"]}).'
                pending.append(message)
                warnings.append({'code': 'eu_reference', 'message': message, 'domain_ids': [domain['id']]})


def _review_fc_signatures(regions: dict[str, dict], fc_pairs: list[dict], pending: list[str],
                          warnings: list[dict]) -> None:
    rf_chains = set()
    cfae_chains = {name for pair in fc_pairs if pair['evidence'] == 'complementary_cfae_eu_signatures'
                   for name in fc_chain_names(pair)}
    for name, chain in regions.items():
        domains = chain['domains']
        for index, ch3 in enumerate(domains):
            if ch3['type'] != 'CH3' or ch3.get('split'):
                continue
            eu = ch3.get('eu') or {}
            presets = set(eu.get('presets', ()))
            ch2 = domains[index - 1] if index and domains[index - 1]['type'] == 'CH2' else {}
            if 'RF' in presets:
                rf_chains.add(name)
                changes = {site['name'] for site in eu['substitutions']}
                for site in sorted(changes & {'N434S', 'N434A'}):
                    _warn(pending, warnings, 'fc_rf_fcrn',
                          f'{name}: {site} and RF are on the same chain. Verify their combined effect on FcRn binding.', ch3['id'])
                ch2_eu = ch2.get('eu') or {}
                if not ch2_eu.get('alternate_reference') and {'I253A', 'H310A'} <= {
                    site['name'] for site in ch2_eu.get('substitutions', ())
                } and ch2['end'] + 1 == ch3['start']:
                    _warn(pending, warnings, 'fc_ihh_partial',
                          f'{name}: RF is present with CH2 I253A/H310A. The complete IHH-AAA signature requires H435A.', ch3['id'])
            if eu.get('reference') == 'P01861' and not eu.get('alternate_reference'):
                _review_igg4_fc(name, domains, index, presets, pending, warnings, cfae_pair=name in cfae_chains)
    for pair in fc_pairs:
        first, second = fc_chain_names(pair)
        if {first, second} <= rf_chains:
            _warn(pending, warnings, 'fc_rf_pair',
                  f'{first} / {second}: Both paired Fc chains have RF. Assess Fc-mediated Protein A binding and FcRn binding.')


def _review_igg4_fc(name: str, domains: list[dict], index: int, presets: set[str], pending: list[str],
                   warnings: list[dict], *, cfae_pair: bool) -> None:
    ch3 = domains[index]
    ch2 = domains[index - 1] if index and domains[index - 1]['type'] == 'CH2' else {}
    ch2_eu = ch2.get('eu') or {}
    silencing = set(ch2_eu.get('presets', ())) & {
        'FALA', 'FALA-P329G', 'L235E', 'L235E-P329G', 'P329G', 'D265A', 'N297G', 'N297A', 'N297Q',
    }
    role = ch3['eu'].get('pairing_role', '')
    if role.startswith(('KIH-', 'ARTS3-')) and any(site['eu'] == 409 and site['observed'] == 'R'
                                                          for site in ch3['eu']['residues']):
        _warn(pending, warnings, 'fc_igg4_ch3',
              f'{name}: IgG4 CH3 retains EU R409. Review CH3 stability and the IgG4-R409K option.', ch3['id'])
    if not (cfae_pair or silencing or role.startswith(('KIH-', 'ARTS3-', 'cFAE-')) or presets & {'DDKK-pos-E', 'DDKK-neg-R'}):
        return
    hinge = domains[index - 2] if ch2 and index >= 2 and domains[index - 2]['type'] == 'H' else {}
    hinge_eu = hinge.get('eu') or {}
    site = next((site['observed'] for site in hinge_eu.get('residues', ()) if site['eu'] == 228), None)
    if hinge_eu.get('reference') != 'P01861' or hinge_eu.get('alternate_reference') or not site:
        _warn(pending, warnings, 'fc_igg4_hinge',
              f'{name}: IgG4 hinge EU 228 requires verified numbering before applying S228P.', ch3['id'])
    elif site == 'S':
        _warn(pending, warnings, 'fc_igg4_hinge',
              f'{name}: IgG4 hinge retains EU S228. Consider S228P for hinge stabilization.', hinge['id'])


def _warn(pending: list[str], warnings: list[dict], code: str, message: str, domain_id: int | None = None) -> None:
    pending.append(message)
    warning = {'code': code, 'message': message}
    if domain_id is not None:
        warning['domain_ids'] = [domain_id]
    warnings.append(warning)


def _record_warnings(pending: list[str], warnings: list[dict], code: str, start: int) -> None:
    warnings.extend({'code': code, 'message': message} for message in pending[start:])


def annotate(chains, scan_results, eu_references=None, *, trace=None):
    eu_references = eu_references or {}
    if len(chains) != len(scan_results):
        raise ValueError('Expected one profile result per chain.')
    grouped = {}
    for chain, hits in zip(chains, scan_results):
        grouped.setdefault(chain.molecule, []).append((chain, hits))
    response = []
    for molecule, items in grouped.items():
        pending = []
        warnings = []

        next_id = 1
        variable_sequences = {}
        limited_hinges = {}
        light_types: dict[int, str] = {}
        junction_metadata: dict[int, dict] = {}
        constructs, annotated = [], []
        records: dict[int, str] = {}
        eu_evidence = EuProvenance()
        prepared = []
        for chain, raw_hits in items:
            profile_reviews: list[str] = []
            hits, _ = select_hits(raw_hits, len(chain.sequence), review=profile_reviews)
            for issue in profile_reviews:
                _warn(pending, warnings, 'profile_overlap', f'{chain.name}: {issue}')
            reference_split = _reference_split_parts(chain.sequence, hits)
            profile_hits = hits
            split = reference_split or select_split_parts(raw_hits, hits, len(chain.sequence))
            if not split:
                hits = tandem_vhh(hits, raw_hits, chain.sequence)
            split_sequence = ''
            if split:
                hits = sorted(set(hits[1:] if reference_split else hits).union(split), key=lambda hit: hit.start)
                split_sequence = ''.join(chain.sequence[part.start:part.end] for part in split)
                source = f' from {MGD21_SPLIT_SOURCE}' if reference_split else ''
                _warn(pending, warnings, 'split_boundary', f'{chain.name}: tentative split {split[0].kind} at '
                               f'{split[0].start + 1}–{split[0].end} and {split[1].start + 1}–{split[1].end}{source}.')
            variable_starts = _variable_nterm_starts(chain.sequence, hits, split, eu_references)
            short_fab_linker = not split and has_short_fab_linker(chain.sequence, hits, variable_starts)
            bounds = junction_bounds(hits, short_fab_linker)
            for index, start in variable_starts.items():
                bounds[index] = start, bounds[index][1]
            prepared.append((chain, raw_hits, hits, bounds, split, split_sequence, short_fab_linker))
            if trace is not None:
                trace[molecule, chain.name] = {'hits': raw_hits, 'selected': profile_hits if reference_split else hits}
        start = len(pending)
        crossed_modules = _crossed_module_pair(prepared, pending, eu_references)
        _record_warnings(pending, warnings, 'crossed_fab_pairing', start)
        upper_hinges: dict[int, UpperHinge] = {}
        local_hinge_eu: dict[int, dict] = {}
        for chain, raw_hits, hits, bounds, split, split_sequence, short_fab_linker in prepared:
            split_id = None
            domains, tokens = [], []
            hit_ids: dict[Hit | ReferenceSplitPart, int] = {}
            hinge_contexts: list[tuple[int, list[Hit | ReferenceSplitPart]]] = []
            position = 0
            previous = None
            if not split:
                kappa_junction_bounds(chain.sequence, hits, bounds)
            fab_junctions = observed_fab_junctions(chain.sequence, hits, bounds) if not split else {}
            complete_starts = complete_ch2_starts(chain.sequence, hits, raw_hits) if not split else {}
            crossed_seam = None
            junction_index = None
            upper = None
            if crossed_modules and crossed_modules[0] == chain.name:
                _, index, upper, swapped_cl = crossed_modules
                if swapped_cl is None:
                    junction_index = index
            elif tuple(hit.kind for hit in hits) == ('VL', 'CH1'):
                junction_index = 1
            if junction_index is not None and (found := crossed_fab_junction(
                chain.sequence, hits[junction_index - 1], hits[junction_index],
            )):
                crossed_seam = junction_index
                cut, note = found
                bounds[crossed_seam - 1] = bounds[crossed_seam - 1][0], cut
                bounds[crossed_seam] = cut + len(note['observed_residue']), bounds[crossed_seam][1]
                fab_junctions[crossed_seam] = note
            fragments = []
            length = len(chain.sequence)
            for index, (hit, (start, end)) in enumerate(zip([*hits, None], [*bounds, (length, length)])):
                start, engineered_hinge = engineered_igg4_ch2_start(
                    chain.sequence, previous, hit, position, start, end, raw_hits,
                )
                alternate_ch2 = complete_starts.get(index) if engineered_hinge is None else None
                if alternate_ch2 and position < alternate_ch2.start < start:
                    start = alternate_ch2.start
                else:
                    alternate_ch2 = None
                canonical_start = canonical_ch2_start(chain.sequence, hit, position, eu_references)
                if canonical_start is not None:
                    start = canonical_start
                    alternate_ch2 = None
                gap = chain.sequence[position:start]
                parts = gap_parts(gap, previous, alternate_ch2 or hit) if index else fusion_hinge_parts(gap, hits)
                if hit is None and len(hits) >= 2 and (hits[-2].kind, previous.kind) == ('VL', 'CH1') and len(gap) <= 6:
                    parts = [('X', None, len(gap))]
                if hit is None and is_terminal_kappa_linker(
                    chain.sequence, position, domains, _resolved_intrachain_variable_pairs({'name': chain.name, 'domains': domains}, []),
                ):
                    parts = [('L', None, len(gap))]
                if index == crossed_seam:
                    parts = [('L', None, len(gap))]
                if hit is None and upper:
                    ch1_id = domains[-1]['id']
                    upper_hinges[ch1_id] = upper
                    records[ch1_id] += upper.sequence
                    if eu := domains[-1].get('eu'):
                        extend_ch1_upper_hinge_eu(eu, upper.sequence, position + 1)
                        eu['unnumbered'] = len(records[ch1_id]) - len(eu['residues'])
                    fragments.append({
                        'type': 'upper_hinge',
                        'domain': ch1_id,
                        'start': position + 1,
                        'end': length,
                        'sequence': upper.sequence,
                        'transfer_group': f'CH1-{ch1_id}',
                        'source': f'Local CH1 and upper-hinge alignment · {upper.accession} EU',
                    })
                    parts = []
                if engineered_hinge:
                    parts = [('H', engineered_hinge, len(gap))]
                if short_fab_linker and index == 3 and index != crossed_seam:
                    parts = [('L', None, len(gap))]
                gap_start_id = next_id
                for kind, hinge_reference, part_length in (parts if start > position else []):
                    stop = position + part_length
                    seq = chain.sequence[position:stop]
                    region = {
                        'type': kind,
                        'id': next_id,
                        'start': position + 1,
                        'end': stop,
                        'confidence': 'unassigned' if kind == 'X' else 'tentative',
                    }
                    flags, comments = '', ''
                    if kind == 'X':
                        candidates = [candidate for candidate in raw_hits if (
                            min(candidate.end, stop) - max(candidate.start, position)
                            >= max(5, (candidate.end - candidate.start + 1) // 2)
                        )]
                        closest = max(candidates, key=lambda candidate: (candidate.score, candidate.profile), default=None)
                        if closest:
                            region['candidate'] = {
                                'type': closest.kind,
                                'profile': closest.profile,
                                'evalue': closest.evalue,
                                'coverage': closest.coverage,
                            }
                        if position == 0 and hit and hit.kind in VARIABLE and hit.high_confidence and (
                            15 <= len(seq) <= 30 and seq.startswith('M') and any(
                                sum(residue in HYDROPHOBIC for residue in seq[i:i + 8]) >= 7 for i in range(2, len(seq) - 9)
                            )
                            and seq[-1] in 'ACGST' and seq[-3] in 'ACGSTV'
                        ):
                            region['candidate'] = {'evidence': 'signal_peptide'}
                            _warn(pending, warnings, 'signal_peptide',
                                  f'{chain.name}: signal-peptide-like leader at residues 1–{stop}; original input retained.', next_id)
                        else:
                            _warn(pending, warnings, 'unassigned_residues',
                                  f'{chain.name}: unassigned residues {position + 1}–{stop}.', next_id)
                        if (previous and hit and previous.high_confidence and hit.high_confidence
                                and (previous.profile, hit.profile) == ('P01860_CH1', 'P01860_CH2')
                                and seq.count('CPRCP') >= 2):
                            region['candidate'] = {'type': 'H', 'evidence': 'igg3_polymorphic_hinge'}
                        if (
                            hit is None and len(hits) >= 2 and hits[-2].kind == 'VL' and previous.kind == 'CH1'
                            and previous.high_confidence and len(seq) >= 5 and 'C' in seq
                            and any(reference.startswith(seq) for _, reference, core in IGHG_HINGES if core is not None)
                        ):
                            region['candidate'] = {'type': 'H', 'evidence': 'igg_hinge_prefix'}
                    elif kind == 'H':
                        accession, reference, reference_offset, query_offset = hinge_reference
                        region['_hinge_accession'] = accession
                        if accession in {'P01859', 'P01860'} and hit and hit.kind == 'CH2':
                            _warn(pending, warnings, 'fc_disulfide', f'{chain.name}: {HEAVY_SUBCLASSES[accession]} Fc hinge disulfides require review.', next_id)
                        eu = annotate_hinge_eu(seq, position + 1, accession, reference, reference_offset, query_offset)
                        anchor = alternate_ch2 or hit
                        if len(parts) == 2 and parts[1][0] == 'L' and parts[0][0] == 'H':
                            # Matched CH1 upper hinge followed by a linker into a variable domain.
                            anchor = None
                        usable = _usable_hinge_reference(accession, previous, anchor, eu_references)
                        if eu and (usable or previous is None or previous.kind != 'CH1' or previous.profile == f'{accession}_CH1'):
                            local_hinge_eu[next_id] = eu
                        if eu and usable:
                            region['eu'] = eu
                            hinge_contexts.append(_hinge_context(next_id, previous, hit, hits))
                            eu_evidence.depend(next_id, range(gap_start_id, next_id) if index else ())
                            flags, comments = preset_comments(
                                kind, eu, upper_hinge_on_partner=previous is not None and previous.kind == 'CL')
                    tokens.append((kind + flags, next_id, f'[LENGTH:{len(seq)}]' + comments))
                    domains.append(region)
                    records[next_id] = seq
                    next_id += 1
                    position = stop
                if hit:
                    terminal_extension = None
                    next_start = bounds[index + 1][0] if index + 1 < len(bounds) else length
                    if isinstance(hit, Hit) and (tail_end := ch3_tail_end(chain.sequence, hit, next_start, eu_references)):
                        end = tail_end
                        if end == length:
                            terminal_extension = {'start': hit.end + 1, 'end': end, 'confidence': 'tentative'}
                    seq = chain.sequence[start:end]
                    split_index = split.index(hit) + 1 if split and hit in split else None
                    if split_index == 1:
                        split_id = next_id
                    domain_id = split_id if split_index else next_id
                    if hit.kind in VARIABLE:
                        variable_sequences[domain_id] = (hit.kind, split_sequence if split_index else seq)
                    if not split_index and (light_type := _recognized_light_type(hit, raw_hits)):
                        light_types[domain_id] = light_type
                    domain = _hit_region(hit, domain_id, start, end)
                    if not hit.high_confidence and not split_index:
                        _warn(pending, warnings, 'profile_confidence', f'{chain.name}: tentative {hit.kind} profile at residues {start + 1}–{end}.', domain_id)
                    eu_hit = hit
                    if alternate_ch2 and alternate_ch2.profile in eu_references and alternate_ch2.end == hit.end:
                        eu_hit = alternate_ch2
                    elif index == crossed_seam and isinstance(hit, Hit) and hit.model_span:
                        offset = int(fab_junctions[index]['operation'] == 'substitute')
                        eu_hit = replace(hit, start=start, model_span=(offset, hit.model_span[1]))
                    elif isinstance(hit, Hit) and hit.model_span and start < hit.start:
                        first, last = hit.model_span
                        offset = (0 if canonical_start is not None else
                                  max(0, first - (hit.start - start) + (fab_junctions.get(index, {}).get('operation') == 'insert')))
                        eu_hit = replace(hit, start=start, model_span=(offset, last))
                    _annotate_hit_eu(chain, eu_hit, previous, domain, raw_hits, eu_references, eu_evidence,
                                     hit_ids, range(gap_start_id, next_id))
                    hit_ids[hit] = domain_id
                    comments = ''
                    if index in fab_junctions:
                        note = fab_junctions[index]
                        domain['junction_observation'] = note
                        junction_metadata[domain_id] = {
                            'placement': 'linker' if index == crossed_seam else 'constant',
                            'operation': note['operation'],
                            'reference': note['reference_residue'] or '',
                            'observed': note['observed_residue'],
                        }
                    split_suffix = ''
                    if split_index:
                        domain['split'] = split_index
                        split_suffix = f"'{split_index}"
                        comments += f'[LENGTH:{len(seq)}]'
                    tokens.append((f'{hit.kind}{split_suffix}', domain_id, comments))
                    if (start, end) != (hit.start, hit.end) and not terminal_extension:
                        domain['junction_adjustment'] = {'alignment_start': hit.start + 1, 'alignment_end': hit.end,
                                                             'confidence': 'tentative'}
                    if terminal_extension:
                        domain['terminal_extension'] = terminal_extension
                    domains.append(domain)
                    if split_index != 2:
                        records[domain_id] = split_sequence if split_index else seq
                        next_id += 1
                    position = end
                previous = hit
            for hinge_id, anchors in hinge_contexts:
                eu_evidence.depend(hinge_id, (hit_ids[anchor] for anchor in anchors))
            missing = _uncovered_hinge(domains, records, eu_references)
            if missing:
                label = HEAVY_SUBCLASSES[missing]
                _warn(pending, warnings, 'subclass_reference',
                      f'{chain.name}: possible {label} hinge. Update the reference library before engineering review.')
                for domain in domains:
                    if domain['type'] in {'CH1', 'H', 'CH2', 'CH3'}:
                        domain.pop('eu', None)
                        domain.pop('_consensus_cysteines', None)
                        local_hinge_eu.pop(domain['id'], None)
                    if domain.get('_hinge_accession') == missing:
                        limited_hinges[domain['id']] = {'subclass': label}
            else:
                select_rem_references(domains, eu_references, dependencies=eu_evidence.dependencies)
            constructs.append(tokens)
            annotated.append({'name': chain.name, 'domains': domains})
            if fragments:
                annotated[-1]['fragments'] = fragments
        sequences = {chain.name: chain.sequence for chain, _ in items}
        regions = {chain['name']: chain for chain in annotated}
        arms = fab_arms(annotated)
        common_light_pairs = infer_common_light_pairs(annotated, sequences, arms)
        swapped = (crossed_modules[3], crossed_modules[0]) if crossed_modules and crossed_modules[3] else None
        pairs = infer_fab_pairs(annotated, arms, common_light_pairs, records, pending, warnings, swapped)
        supported = []
        for chain in annotated:
            limited = {(d.get('eu') or {}).get('reference') or d.get('_hinge_accession')
                       or d.get('profile', '').partition('_')[0] for d in chain['domains']} & {'P01859', 'P01860'}
            if limited:
                label = '/'.join(HEAVY_SUBCLASSES[acc] for acc in sorted(limited))
                _warn(pending, warnings, 'outside_scope', f"{chain['name']}: {label} outside engineering scope.")
            else:
                supported.append(chain)
        start = len(pending)
        fc_pairs = infer_fc_pairs(supported, pending)
        _record_warnings(pending, warnings, 'fc_pairing', start)
        _record_fc_pairs(fc_pairs, regions)
        partners, variable_pairs = construct_pairs(annotated, pairs, fc_pairs, common_light_pairs, pending, arms, warnings)
        if fv_pair := _standalone_fv_pair(annotated):
            vh, vl = fv_pair
            partners.update({vh: [vl], vl: [vh]})
            variable_pairs.append(fv_pair)
        elif not any(warning['code'] in {'fab_pairing', 'crossed_fab_pairing'} for warning in warnings):
            unmatched = {kind: {chain['name'] for chain in annotated if any(
                domain['type'] == kind and domain['id'] not in partners for domain in chain['domains']
            )} for kind in ('VH', 'VL')}
            if unmatched['VH'] and unmatched['VL'] and len(unmatched['VH'] | unmatched['VL']) > 1:
                _warn(pending, warnings, 'unresolved_pairing', 'Unresolved VH/VL pairing across chains requires review.')
        if trace is not None:
            trace[molecule] = {'partners': partners}
        _finalize_molecule_fc(annotated, constructs, sequences, eu_evidence, pending, warnings)
        _review_fc_signatures({c['name']: c for c in supported}, fc_pairs, pending, warnings)
        start = len(pending)
        structural_arms = _crossed_annotations(annotated, partners, upper_hinges, records, pending)
        if not upper_hinges and crossed_modules:
            ch1_chain = regions[crossed_modules[0]]
            if ch1_chain['domains'][-1].get('candidate', {}).get('type') == 'H':
                pending.append('Crossed Fab upper-hinge transfer boundary and residue-level disulfide require local evidence.')
        disulfides = resolve_disulfides(sequences, regions, records, partners, fc_pairs, upper_hinges, local_hinge_eu, pending)
        _record_warnings(pending, warnings, 'disulfide', start)
        for chain in annotated:
            for domain in chain['domains']:
                domain.pop('_consensus_cysteines', None)
                domain.pop('_hinge_accession', None)
        labels = specificity_labels(variable_sequences, variable_pairs, partners)
        references = _bond_references(partners, disulfides)
        annotated_molecule = {
            'id': molecule,
            'chains': annotated,
            'pending': pending,
            'warnings': warnings,
            'fab_pair_candidates': pairs,
            'fc_pair_candidates': fc_pairs,
            'common_light_pair_candidates': common_light_pairs,
            'specificity_note': 'Labels group matching variable sequences or paired arms. A shared light chain has no arm label. Antigen specificity is unconfirmed.',
        }
        if structural_arms or disulfides:
            annotated_molecule['structure_annotations'] = {'version': 1, 'arms': structural_arms}
            if disulfides:
                annotated_molecule['structure_annotations']['disulfides'] = disulfides
        _publish_domain_annotations(annotated_molecule, sequences, records, eu_evidence, eu_references, trace)
        annotated_molecule['domain_metadata'] = _reference_metadata(annotated_molecule, light_types, junction_metadata)
        annotated_molecule['domain_metadata'].update(limited_hinges)
        annotated_molecule['abml'] = _serialize_recognition(constructs, labels, references)
        annotated_molecule['domain_sequences'] = {str(domain_id): sequence for domain_id, sequence in records.items()}
        if trace is not None:
            trace[molecule]['structure_input'] = (constructs, labels, records, sequences)
        response.append(annotated_molecule)
    return response


def _serialize_recognition(constructs: list[list[tuple[str, int, str]]], labels: dict[int, str],
                           references: dict[int, str]) -> str:
    return '|'.join('-'.join(f'{prefix}{labels.get(domain_id, "")}{references.get(domain_id, f"({domain_id})")}'
                             f'{comments}'
                             for prefix, domain_id, comments in tokens) for tokens in constructs)


def _add_numbered_fv_bonds(molecule: dict, trace: dict) -> None:
    constructs, labels, final, sequences = trace['structure_input']
    partners = trace['partners']
    structure = molecule.get('structure_annotations', {'version': 1, 'arms': []})
    existing = structure.get('disulfides', [])
    start = len(molecule['pending'])
    added = fv_engineered_disulfides(molecule['chains'], sequences, final, partners, molecule['domain_annotations'], existing, molecule['pending'])
    _record_warnings(molecule['pending'], molecule['warnings'], 'disulfide', start)
    for domain, pos, code in cysteine_findings(final, molecule['domain_annotations'], existing + added):
        _warn(molecule['pending'], molecule['warnings'], code, f'{code} · domain {domain} · residue {pos}', domain)
    if added:
        bonds = existing + added
        molecule['structure_annotations'] = {**structure, 'disulfides': bonds}
        molecule['abml'] = _serialize_recognition(constructs, labels, _bond_references(partners, bonds))


def _vhh_hallmark(numbering: dict) -> Literal['strict', 'contextual'] | None:
    maps = numbering.get('variable_numbering', ())
    imgt = next((record for record in maps if record['scheme'] == 'IMGT'), {})
    sites = {site['position']: site['observed'] for site in imgt.get('residues', ()) if not site['insertion']}
    hallmarks = {42: {'F', 'Y'}, 49: {'E', 'Q'}, 50: {'R', 'C'}, 52: {'G', 'F', 'L', 'S'}}
    if not hallmarks.keys() <= sites.keys():
        return None
    matched = {position for position, residues in hallmarks.items() if sites[position] in residues}
    if sites.get(118) == 'S' and (numbering.get('germline') or {}).get('hmm_species') == 'alpaca' and len(matched) < 3:
        return 'contextual'
    if len(matched) >= 3:
        return 'strict'
    if all(sites[position] in AMINO_ACIDS for position in hallmarks) and ({42, 50} <= matched or matched and sites.get(118) == 'R'):
        return 'contextual'
    return None


def alpaca_evidence(numbering: dict) -> bool:
    evidence = numbering.get('germline') or {}
    # The short, conserved J gene often aligns to human even in natural or humanized VHHs.
    return all(evidence.get(field) == 'alpaca' for field in ('hmm_species', 'v_species'))


VhhRule = Literal['alpaca', 'strict', 'contextual', 'topology', 'constant_junction']


def _vhh_fusion_context(domains: list[dict], index: int, partners: dict[int, list[int]]) -> bool:
    for direction in (-1, 1):
        neighbor, anchor = index + direction, index + 2 * direction
        if 0 <= anchor < len(domains):
            gap, module = domains[neighbor], domains[anchor]
            if (gap['type'] == 'L' and 3 <= gap['end'] - gap['start'] + 1 <= 40
                    and module['type'] != 'X' and module.get('confidence') == 'high'):
                # A linker beside an scFv does not resolve the identity of an
                # incomplete neighboring Fv. A Fab anchor has its own constant.
                if module['type'] not in {'VH', 'VL'} or not partners.get(module['id']):
                    return True
                if anchor + 1 < len(domains) and domains[anchor + 1]['type'] in {'CH1', 'CL'}:
                    return True
            if direction == 1 and (gap['type'], module['type']) == ('H', 'CH2'):
                return True
    return len(domains) > index + 2 and tuple(d['type'] for d in domains[index + 1:index + 3]) == ('CH2', 'CH3')


def _numbering_key(record: dict, sequence: str) -> tuple[str, str]:
    # ANARCI accepts the same heavy-chain alignment for VH and VHH.
    kind = record['domain_type']
    return ('VH' if kind == 'VHH' else kind, sequence)


def _hallmark_hits(molecules: list[dict], trace: dict, numbering: dict[tuple[str, str], dict]
                   ) -> dict[tuple[str, str, int, int], VhhRule]:
    hits = {}
    for molecule in molecules:
        supported = {record['domain_id']: numbering[_numbering_key(record, sequence)]
                     for record, sequence in trace[molecule['id']]['variable_queries'] if record['domain_type'] == 'VH'}
        light = {d['id'] for chain in molecule['chains'] for d in chain['domains'] if d['type'] == 'VL'}
        partners = trace[molecule['id']]['partners']
        unpaired_light = any(not partners.get(domain_id) for domain_id in light)
        for chain in molecule['chains']:
            domains = chain['domains']
            for index, domain in enumerate(domains):
                domain_id = domain['id']
                alignment = domain.get('junction_adjustment', {})
                key = (molecule['id'], chain['name'], alignment.get('alignment_start', domain['start']) - 1,
                       alignment.get('alignment_end', domain['end']))
                evidence = supported.get(domain_id, {})
                support = _vhh_hallmark(evidence)
                if (domain['type'] != 'VH' or 'split' in domain or domain['confidence'] != 'high'
                        or light.intersection(partners.get(domain_id, ()))):
                    continue
                after = next((d for d in domains[index + 1:] if d['type'] not in {'X', 'L'}), {})
                before = next((d for d in reversed(domains[:index]) if d['type'] not in {'X', 'L'}), {})
                constant = any(d.get('type') in {'CH1', 'CL'} and gap <= 4 for d, gap in (
                    (after, after.get('start', 0) - domain['end']), (before, domain['start'] - before.get('end', 0))))
                fusion = _vhh_fusion_context(domains, index, partners)
                standalone = all(d is domain or d.get('candidate', {}).get('evidence') == 'signal_peptide' for d in domains)
                alpaca_r118 = (evidence.get('germline') or {}).get('hmm_species') == 'alpaca' and any(
                    site['position'] == 118 and not site['insertion'] and site['observed'] == 'R'
                    for m in evidence.get('variable_numbering', ()) if m['scheme'] == 'IMGT' for site in m['residues'])
                if not constant and (alpaca_evidence(evidence) or alpaca_r118 and (standalone or fusion)):
                    hits[key] = 'strict' if support == 'strict' else 'alpaca'
                    continue
                if constant and (support or alpaca_evidence(evidence)):
                    rule = 'constant_junction'
                elif constant or unpaired_light:
                    continue
                elif support == 'strict' or support == 'contextual' and (standalone or fusion):
                    rule = support
                elif fusion:
                    rule = 'topology'
                else:
                    continue
                hits[key] = rule
    return hits


def _publish_vhh_classifications(molecule: dict, classifications: dict[tuple[str, str, int, int], VhhRule]) -> None:
    records = {record['domain_id']: record for record in molecule['domain_annotations']}
    for chain in molecule['chains']:
        for domain in chain['domains']:
            alignment = domain.get('junction_adjustment', {})
            key = (molecule['id'], chain['name'], alignment.get('alignment_start', domain['start']) - 1,
                   alignment.get('alignment_end', domain['end']))
            rule = classifications.get(key)
            current = 'VH' if rule in {'constant_junction', 'topology'} else 'VHH'
            if rule is None or domain['type'] != current:
                continue
            record = records.get(domain['id'])
            if rule != 'strict' and record is not None:
                record['classification_review'] = {'current': current, 'alternate': 'VH' if current == 'VHH' else 'VHH',
                                                   'rule': rule}
            if rule == 'topology':
                message = (f'{chain["name"]}: VH/VHH classification requires review at residues '
                           f'{domain["start"]}–{domain["end"]}; fusion topology alone cannot establish VHH identity.')
                _warn(molecule['pending'], molecule['warnings'], 'vhh_classification', message, domain['id'])
                continue
            if rule == 'constant_junction':
                constant = next(d['type'] for d in chain['domains'] if d['type'] in {'CH1', 'CL'}
                                and (0 < d['start'] - domain['end'] <= 4 or 0 < domain['start'] - d['end'] <= 4))
                message = (f'{chain["name"]}: VH/VHH classification requires review at residues '
                           f'{domain["start"]}–{domain["end"]}; IMGT VHH hallmark evidence and adjacent '
                           f'{constant} with no resolved VL partner.')
                molecule['pending'].append(message)
                molecule['warnings'].append({'code': 'vhh_classification', 'message': message, 'domain_ids': [domain['id']]})
                continue
            maps = (record or {}).get('variable_numbering', ())
            imgt = next((record for record in maps if record['scheme'] == 'IMGT'), {})
            sites = [{'position': site['position'], 'observed': site['observed']} for site in imgt.get('residues', ())
                     if site['position'] in {42, 49, 50, 52, 118} and not site['insertion']]
            domain['profile_confidence'] = domain['confidence']
            domain['classification'] = {
                'candidate': 'VHH',
                'confidence': 'tentative',
                'rule': rule,
                'source': 'ANARCI',
                'observed_sites': sites,
            }
            if rule == 'strict':
                continue
            domain['confidence'] = 'tentative'
            observed = ', '.join(f'{site["position"]}{site["observed"]}' for site in sites)
            evidence = f'{rule} IMGT hallmark heuristic: {observed}' if sites else 'first-pass IMGT evidence; final IMGT numbering unavailable'
            message = (f'{chain["name"]}: VHH classification candidate at residues {domain["start"]}–{domain["end"]} '
                       f'({evidence}); review VH/VHH classification.')
            _warn(molecule['pending'], molecule['warnings'], 'vhh_classification', message, domain['id'])


def _variable_queries(molecules: list[dict], trace: dict) -> list[tuple[dict, str]]:
    return [query for molecule in molecules for query in trace[molecule['id']]['variable_queries']]


def annotate_chains(chains: list[Chain], scanner: ProfileScanner) -> list[dict]:
    """Run the full-chain service pipeline, including numbering of final ASEQs."""
    return finalize_annotations(chains, scanner.scan(chains), scanner.eu_references)


def finalize_annotations(chains: list[Chain], scans: list[list[Hit]], eu_references: dict[str, str] | None = None,
                         *, trace: dict[str | tuple[str, str], dict] | None = None) -> list[dict]:
    """Finalize ordered profile scans across all chains of each molecule."""
    trace = {} if trace is None else trace
    molecules = annotate(chains, scans, eu_references, trace=trace)
    queries = _variable_queries(molecules, trace)
    results = number_variable_domains([(record['domain_type'], sequence) for record, sequence in queries])
    numbering = {_numbering_key(record, sequence): result for (record, sequence), result in zip(queries, results)}
    classifications = _hallmark_hits(molecules, trace, numbering)
    promotions = {key for key, rule in classifications.items() if rule not in {'constant_junction', 'topology'}}
    if promotions:
        revised = [[replace(hit, kind='VHH') if hit.kind == 'VH' and
                    (chain.molecule, chain.name, hit.start, hit.end) in promotions else hit for hit in hits]
                   for chain, hits in zip(chains, scans)]
        molecules = annotate(chains, revised, eu_references, trace=trace)
        for chain, hits in zip(chains, scans):
            trace[chain.molecule, chain.name]['hits'] = hits
        queries = _variable_queries(molecules, trace)
        missing = list(dict.fromkeys(_numbering_key(record, sequence) for record, sequence in queries
                                     if _numbering_key(record, sequence) not in numbering))
        if missing:
            numbering.update(zip(missing, number_variable_domains(missing)))
    for record, sequence in queries:
        record.update(bind_variable_annotation(record, sequence, numbering[_numbering_key(record, sequence)]))
    for molecule in molecules:
        _add_numbered_fv_bonds(molecule, trace[molecule['id']])
        _publish_vhh_classifications(molecule, classifications)
        for record, _ in trace[molecule['id']]['variable_queries']:
            if unavailable := record.get('unavailable'):
                domain_id = record['domain_id']
                message = f'Domain {domain_id}: {" ".join(unavailable)}'
                molecule['warnings'].append({'code': 'variable_numbering', 'message': message, 'domain_ids': [domain_id]})
    return molecules
