"""Verified, sequence-keyed evidence for the final AbML domain records."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from hashlib import sha256
from typing import Any

from .crossmab import extend_ch1_upper_hinge_eu, matches_upper_hinge
from .eu_numbering import (
    COMPOSITE_FC_PRESETS,
    LAMBDA_CL_ACCESSIONS,
    extend_ch3_tail_eu,
    preset_comments,
)
from .variable_numbering import VARIABLE_TYPES

EU_TYPES = frozenset(('CH1', 'H', 'CH2', 'CH3', 'CL'))
NUMBERABLE_TYPES = VARIABLE_TYPES | EU_TYPES
EU_SOURCE = 'MultiAb HMMER'
EU_SOURCE_VERSION = '1'


def normalize_aseq(value: str) -> str:
    compact = re.sub(r'[\t\n\v\f\r ]', '', value)
    if not re.fullmatch(r'[ACDEFGHIKLMNPQRSTVWYBXZJUOacdefghiklmnpqrstvwybxzjuo]+', compact):
        raise ValueError('Provide a nonempty ASEQ containing only amino-acid letters and ASCII whitespace.')
    return compact.upper()


def aseq_sha256(sequence: str) -> str:
    """Digest a normalized ASEQ, retaining all ambiguous residue letters."""
    return sha256(sequence.encode('ascii')).hexdigest()


@dataclass
class EuProvenance:
    spans: dict[int, tuple[int, int]] = field(default_factory=dict)
    dependencies: dict[int, set[int]] = field(default_factory=dict)

    def depend(self, domain_id: int, related: Iterable[int]) -> None:
        self.dependencies.setdefault(domain_id, set()).update(dependency for dependency in related if dependency != domain_id)


@dataclass(frozen=True)
class DomainSpan:
    domain_id: int
    domain_type: str
    aseq: str
    start: int  # one-based, inclusive

    @property
    def end(self) -> int:
        return self.start + len(self.aseq) - 1


def identity(domain_id: int, kind: str) -> dict:
    return {'domain_id': domain_id, 'domain_type': kind}


def bind_variable_annotation(record: dict, sequence: str, result: dict) -> dict:
    germline = result.get('germline')
    bound = {**record, **result}
    if germline:
        bound['germline'] = {**germline, 'aseq_sha256': aseq_sha256(sequence)}
    return bound


def eu_unavailable(record: dict, reason: str) -> dict:
    return {**record, 'unavailable': [f'EU unavailable: {reason}']}


def _project_site(site: dict, span: DomainSpan, keep_chain_positions: bool) -> dict:
    position = site['chain_position'] - span.start + 1
    if not 1 <= position <= len(span.aseq) or site['observed'] != span.aseq[position - 1]:
        raise ValueError('EU residue is outside the final ASEQ or does not match it.')
    projected = {**site, 'domain_position': position}
    if not keep_chain_positions:
        del projected['chain_position']
    return projected


def bind_eu(eu: dict, span: DomainSpan, dependencies: list[dict], *, keep_chain_positions: bool) -> dict:
    residues = [_project_site(site, span, keep_chain_positions) for site in eu['residues']]
    substitutions = [_project_site(site, span, keep_chain_positions) for site in eu['substitutions']]
    positions = {site['domain_position']: site for site in residues}
    lambda_kabat = span.domain_type == 'CL' and eu.get('reference') in LAMBDA_CL_ACCESSIONS
    if (not residues or len(positions) != len(residues) or sorted(positions) != list(positions)
            or lambda_kabat != (eu.get('coordinate_system') == 'Kabat')
            or any(site.get('insertion') != ('A' if lambda_kabat and site['eu'] == 107 else None) for site in residues)
            or len({site['eu'] for site in residues}) != len(residues)
            or any(positions.get(site['domain_position']) != {k: v for k, v in site.items() if k != 'name'}
                   for site in substitutions)):
        raise ValueError('EU sites did not produce a consistent ASEQ mapping.')
    annotation = {**eu, 'aseq_sha256': aseq_sha256(span.aseq), 'source': EU_SOURCE, 'source_version': EU_SOURCE_VERSION,
                  'residues': residues, 'substitutions': substitutions, 'unnumbered': len(span.aseq) - len(residues)}
    if dependencies:
        annotation['dependencies'] = dependencies
    else:
        annotation.pop('dependencies', None)
    return annotation


def dependency_fingerprints(ids: Iterable[int], sequences: dict[int, str]) -> list[dict]:
    return [{'domain_id': domain_id, 'aseq_sha256': aseq_sha256(sequences[domain_id])} for domain_id in sorted(ids)]


def _import_eu(record: dict, domain: dict, span: DomainSpan, chain: str, sequences: dict[int, str],
               evidence: EuProvenance, references_enabled: bool) -> dict:
    eu = domain.get('eu')
    if eu is None:
        reason = 'no reliable EU reference mapping for this domain and its chain context.'
        return eu_unavailable(record, reason if references_enabled else 'no EU reference bundle is configured.')
    mapped_start, mapped_end = evidence.spans.get(span.domain_id, (span.start, span.end))
    if (span.aseq != chain[span.start - 1:span.end]
            or not span.start <= mapped_start <= mapped_end <= span.end):
        return eu_unavailable(record, 'the source alignment does not match the final ASEQ span.')
    try:
        dependencies = dependency_fingerprints(evidence.dependencies.get(span.domain_id, ()), sequences)
        return {**record, 'eu': bind_eu(eu, span, dependencies, keep_chain_positions=True)}
    except (KeyError, ValueError):
        return eu_unavailable(record, 'the source alignment or its dependencies cannot be verified against the final ASEQ.')


def import_domain_annotations(chains: list[dict], physical_sequences: dict[str, str], sequences: dict[int, str],
                              evidence: EuProvenance, references_enabled: bool,
                              variable_queries: list[tuple[dict, str]]) -> list[dict]:
    annotations: dict[int, dict] = {}
    for chain in chains:
        for domain in chain['domains']:
            domain_id, kind = domain['id'], domain['type']
            if domain_id in annotations or domain_id not in sequences or kind not in NUMBERABLE_TYPES:
                continue
            sequence = sequences[domain_id]
            record = identity(domain_id, kind)
            if kind in EU_TYPES:
                span = DomainSpan(domain_id, kind, sequence, domain['start'])
                record = _import_eu(record, domain, span, physical_sequences[chain['name']], sequences, evidence, references_enabled)
            else:
                variable_queries.append((record, sequence))
            annotations[domain_id] = record
    return list(annotations.values())


def _compatible_extent(span: DomainSpan, region: dict, sequence: str) -> bool:
    """A recognized domain may leave explicit unnumbered flanks in submitted ASEQ."""
    if region['type'] != span.domain_type or region.get('split'):
        return False
    if span.start <= region['start'] <= region['end'] <= span.end:
        return True
    # CrossMab can assign the first five or six upper-hinge residues to the
    # preceding CH1. Its remaining H still uses the same EU offset.
    return (span.domain_type == 'H' and span.start - region['start'] in {5, 6} and region['end'] == span.end
            and matches_upper_hinge(sequence[region['start'] - 1:span.start - 1]))


def _intrudes_on_numberable_domain(target: DomainSpan, selected: dict, regions: list[dict], sequence: str) -> bool:
    for other in regions:
        if other is selected or other['type'] in {'X', 'L'}:
            continue
        overlap_start, overlap_end = max(target.start, other['start']), min(target.end, other['end'])
        if overlap_start <= overlap_end and not (
            target.domain_type == 'CH1' and other['type'] == 'H' and selected['end'] + 1 == other['start']
            and overlap_start == other['start'] and matches_upper_hinge(sequence[overlap_start - 1:overlap_end])
        ):
            return True
    return False


def _refresh_dependencies(eu: dict, target: DomainSpan, regions: list[dict], context: list[DomainSpan],
                          sequence: str) -> list[dict]:
    by_id = {domain['id']: domain for domain in regions}
    dependencies = {}
    for old in eu.get('dependencies', ()):
        region = by_id[old['domain_id']]
        observed = sequence[region['start'] - 1:region['end']]
        matches = [span for span in context if span.domain_id != target.domain_id and _compatible_extent(span, region, sequence)]
        if len(matches) != 1 or aseq_sha256(observed) != old['aseq_sha256']:
            raise ValueError('An EU reference dependency cannot be verified in the submitted chain context.')
        dependency, = matches
        dependencies[dependency.domain_id] = dependency.aseq
    return dependency_fingerprints(dependencies, dependencies)


def _refresh_evidence(eu: dict, target: DomainSpan, region: dict) -> dict:
    if target.start <= region['start']:
        return eu
    # The ONLY supported clipping is the known upper hinge transfer above.
    # Hinge EU has no deletions, and clipping 216–220 cannot remove S228P.
    return {**eu, **{key: [site for site in eu[key] if site['chain_position'] >= target.start]
                     for key in ('residues', 'substitutions')}}


def _refresh_ch3_tail(eu: dict, target: DomainSpan, *, is_chain_terminal: bool, has_fusion_boundary: bool) -> dict:
    effective = {**eu, **{key: eu[key].copy() for key in ('residues', 'substitutions', 'deletions')}}
    # Recompute the inferred double deletion using the submitted chain context.
    if any(site['eu'] == 446 for site in effective['deletions']):
        effective['deletions'] = [site for site in effective['deletions'] if site['eu'] not in {446, 447}]
    extend_ch3_tail_eu(effective, target.aseq, target.start, is_chain_terminal=is_chain_terminal,
                       has_fusion_boundary=has_fusion_boundary)
    preset_comments('CH3', effective, composites={name for name in COMPOSITE_FC_PRESETS if f'{name}-CH3' in eu['presets']})
    return effective


def refresh_eu(target: DomainSpan, context: list[DomainSpan], sequence: str, imported: dict[str, Any], *,
               is_chain_terminal: bool) -> dict:
    record = identity(target.domain_id, target.domain_type)
    regions = imported['chains'][0]['domains']
    matched = [region for region in regions if _compatible_extent(target, region, sequence)]
    if len(matched) != 1 or _intrudes_on_numberable_domain(target, matched[0], regions, sequence):
        return eu_unavailable(record, 'could not verify a unique matching domain within the submitted ASEQ and chain context.')
    region, = matched
    source = next(item for item in imported['domain_annotations'] if item['domain_id'] == region['id'])
    eu = source.get('eu')
    if eu is None:
        return {**record, 'unavailable': source['unavailable']}
    try:
        dependencies = _refresh_dependencies(eu, target, regions, context, sequence)
        effective = _refresh_evidence(eu, target, region)
        # Preset scope follows the declared domain context, including its explicit linkers.
        # The numbering of each domain only depends on evidence needed for its alignment.
        composite = {f'{name}-{target.domain_type}' for name in COMPOSITE_FC_PRESETS}.intersection(effective['presets'])
        if composite and not any(
            (left.domain_type, right.domain_type) == ('CH2', 'CH3') and target in (left, right)
            for left, right in zip(context, context[1:])
        ):
            effective = {**effective, 'presets': [preset for preset in effective['presets'] if preset not in composite]}
        if target.domain_type == 'CH3':
            referenced = {item['domain_id'] for item in eu.get('dependencies', ())}
            has_fusion_boundary = any(successor['id'] in referenced and successor['start'] == target.end + 1
                                      and successor['type'] not in {'X', 'H'} for successor in regions)
            effective = _refresh_ch3_tail(effective, target, is_chain_terminal=is_chain_terminal,
                                          has_fusion_boundary=has_fusion_boundary)
        elif target.domain_type == 'CH1' and region['end'] < target.end:
            effective = {**effective, **{key: effective[key].copy() for key in ('residues', 'substitutions')}}
            extend_ch1_upper_hinge_eu(effective, sequence[region['end']:target.end], region['end'] + 1)
        if effective.get('tail_ambiguous'):
            record['unavailable'] = ['Ambiguous CH3 tail. Review EU 444–447.']
        return {**record, 'eu': bind_eu(effective, target, dependencies, keep_chain_positions=False)}
    except (KeyError, ValueError):
        return eu_unavailable(record, 'the mapping or its dependencies cannot be verified for the submitted ASEQ and chain context.')
