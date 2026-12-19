"""Resolve crossed Fab seams and upper hinges from local profile/sequence evidence."""
from __future__ import annotations

from typing import TYPE_CHECKING, Any, NamedTuple

if TYPE_CHECKING:
    from .recognize import Hit

from .eu_numbering import HINGE_POSITIONS, annotate_hinge_eu


class UpperHinge(NamedTuple):
    sequence: str
    accession: str
    eu: int | None


# UniProt CH1 termini; a profile hit alone can stop short of mature CH1.
_IGG1_CH1_TAIL = 'KPSNTKVDKKV'
_UPPER_HINGES = {'P01857': 'EPKSCD', 'P01861': 'ESKYGP'}
# IgG1(REM) shares the IgG1 hinge reference.
_HINGE_ACCESSIONS = {'Y14737': 'P01857'}


def matches_upper_hinge(sequence: str, accession: str | None = None) -> bool:
    references = (_UPPER_HINGES.get(accession, ''),) if accession else _UPPER_HINGES.values()
    return len(sequence) in {5, 6} and any(len(ref) >= len(sequence) and
                                          sum(a != b for a, b in zip(sequence, ref)) <= 1
                                          for ref in references)


def terminal_upper_hinge(sequence: str, ch1: Hit, end: int, partner_hinge: tuple[str, str, int, int] | None,
                         references: dict[str, str]) -> UpperHinge | None:
    """Recognize a terminal upper hinge only against a complementary, nonoverlapping H."""
    accession = ch1.profile.partition('_')[0]
    accession = _HINGE_ACCESSIONS.get(accession, accession)
    upper = _UPPER_HINGES.get(accession)
    if not (upper and ch1.high_confidence and ch1.end == end and partner_hinge):
        return None
    hinge_accession, hinge_ref, ref_start, query_start = partner_hinge
    tail = sequence[end:]
    if (hinge_accession != accession or not hinge_ref.startswith(upper) or ref_start != len(tail) or query_start != 0
            or not matches_upper_hinge(tail, accession)):
        return None
    reference = references.get(ch1.profile)
    if reference and ch1.model_span and ch1.model_span[1] != len(reference):
        return None
    if accession != 'P01857' and (not reference or tail != upper[:len(tail)]):
        return None
    terminal_reference = reference[-11:] if reference else _IGG1_CH1_TAIL
    query = sequence[max(ch1.start, end - len(terminal_reference)):end]
    if len(query) != 11 or len(terminal_reference) != 11 or query[-1] != 'V' or terminal_reference[-1] != 'V':
        return None
    differences = [(eu, {expected, observed}) for eu, (expected, observed) in
                   enumerate(zip(terminal_reference, query), start=205) if expected != observed]
    if len(differences) > 2 or any(
        residues not in ({'D', 'E'}, {'K', 'R'}) and not (eu == 213 and residues <= {'K', 'D', 'E'})
        for eu, residues in differences
    ):
        return None
    position = HINGE_POSITIONS[accession][4] if accession == 'P01857' else None
    return UpperHinge(tail, accession, position)


def extend_ch1_upper_hinge_eu(eu: dict[str, Any], sequence: str, start: int) -> None:
    accession = eu['reference']
    if accession == 'Y14737':
        accession = 'P01857'
    reference = _UPPER_HINGES.get(accession)
    if not reference or not matches_upper_hinge(sequence, accession) or eu.get('alternate_reference'):
        return
    if not eu['residues'] or eu['residues'][-1]['eu'] != 215 or eu['residues'][-1]['chain_position'] != start - 1:
        return
    extension = annotate_hinge_eu(sequence, start, accession, reference, 0, 0)
    if extension:
        eu['residues'].extend(extension['residues'])
        eu['substitutions'].extend(extension['substitutions'])


def describe_crossed_arm(ch1_chain: str, cl_chain: str, ch1: dict[str, Any], cl: dict[str, Any],
                         hinge: dict[str, Any], upper: UpperHinge, sequences: dict[int, str]) -> dict[str, Any]:
    """Bind the v1 arm record to final ASEQs; the residue bond is separate evidence."""
    return dict(ch1=ch1['id'], cl=cl['id'], hinge=hinge['id'],
                longName=cl_chain, shortName=ch1_chain, upper=upper.sequence,
                ch1Sequence=sequences[ch1['id']], clSequence=sequences[cl['id']],
                hingeSequence=sequences[hinge['id']],
                **({'eu': upper.eu} if upper.eu is not None else {}),
                source=f'Local CrossMab CH1 and upper-hinge alignment · {upper.accession} EU', bond='unknown')
