"""Resolve crossed Fab seams and upper hinges from local profile/sequence evidence."""
from __future__ import annotations

from typing import TYPE_CHECKING, Any, NamedTuple

if TYPE_CHECKING:
    from .recognize import Hit

from .eu_numbering import HINGE_POSITIONS, alignment_positions


class UpperHinge(NamedTuple):
    sequence: str
    accession: str
    eu: int | None


# UniProt CH1 termini; a profile hit alone can stop short of mature CH1.
_CH1_TAILS = {'P01857': 'KPSNTKVDKKV', 'P01861': 'KPSNTKVDKRV'}
_UPPER_HINGES = {'P01857': 'EPKSC', 'P01861': 'ESKYG'}


def matches_upper_hinge(sequence: str, accession: str | None = None) -> bool:
    references = (_UPPER_HINGES.get(accession, ''),) if accession else _UPPER_HINGES.values()
    return len(sequence) == 5 and any(len(ref) == 5 and sum(a != b for a, b in zip(sequence, ref)) <= 1
                                      for ref in references)


def terminal_upper_hinge(sequence: str, ch1: Hit, end: int, partner_hinge: tuple[str, str, int, int] | None,
                         references: dict[str, str]) -> UpperHinge | None:
    """Recognize a terminal upper hinge only against a complementary, nonoverlapping H."""
    accession = ch1.profile.partition('_')[0]
    upper = _UPPER_HINGES.get(accession)
    if not (upper and ch1.high_confidence and ch1.end == end and partner_hinge):
        return None
    hinge_accession, hinge_ref, ref_start, query_start = partner_hinge
    tail = sequence[end:]
    if (hinge_accession != accession or not hinge_ref.startswith(upper) or ref_start != len(upper) or query_start != 0
            or not matches_upper_hinge(tail, accession)):
        return None
    reference = references.get(ch1.profile)
    if reference and ch1.model_span and ch1.model_span[1] != len(reference):
        return None
    terminal_reference = reference[-11:] if reference else _CH1_TAILS[accession]
    query = sequence[max(ch1.start, end - len(terminal_reference)):end]
    mapping = alignment_positions(terminal_reference, query)
    if (len(query) != len(terminal_reference) or mapping[-1] != len(terminal_reference) - 1
            or sum(index is not None and terminal_reference[index] == residue
                   for index, residue in zip(mapping, query)) < len(terminal_reference) - 1):
        return None
    position = HINGE_POSITIONS[accession][len(upper) - 1] if upper.endswith('C') else None
    return UpperHinge(tail, accession, position)


def describe_crossed_arm(ch1_chain: str, cl_chain: str, ch1: dict[str, Any], cl: dict[str, Any],
                         hinge: dict[str, Any], upper: UpperHinge, sequences: dict[int, str]) -> dict[str, Any]:
    """Bind the v1 arm record to final ASEQs; the residue bond is separate evidence."""
    return dict(ch1=ch1['id'], cl=cl['id'], hinge=hinge['id'],
                longName=cl_chain, shortName=ch1_chain, upper=upper.sequence,
                ch1Sequence=sequences[ch1['id']], clSequence=sequences[cl['id']],
                hingeSequence=sequences[hinge['id']],
                **({'eu': upper.eu} if upper.eu is not None else {}),
                source=f'Local CrossMab CH1 and upper-hinge alignment · {upper.accession} EU', bond='unknown')
