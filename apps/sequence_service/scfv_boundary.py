"""Conservative classification of the free kappa scFv junction residue."""
from collections.abc import Mapping, Sequence
import re

# Kappa FR4 terminus: support the observed framework variants while requiring
# the entire motif to end at the VL boundary, immediately before the orphan R.
_KAPPA_FR4_END = re.compile(r'FG[AGQ]GTK[LV][DE][ILV]K\Z')


def is_terminal_kappa_linker(
    sequence: str, start: int, domains: Sequence[Mapping[str, object]], pairs: Sequence[tuple[int, int]],
) -> bool:
    """Recognize an isolated Vκ–Cκ junction R only after a paired scFv VL."""
    if sequence[start:] != 'R' or not domains:
        return False
    vl = domains[-1]
    if (vl.get('type'), vl.get('profile'), vl.get('confidence'), vl.get('end')) != (
        'VL', 'human_K', 'high', start,
    ) or 'split' in vl:
        return False
    first = vl.get('start')
    if not isinstance(first, int) or start - first + 1 < 10:
        return False
    vl_id = vl.get('id')
    partners = [vh for vh, light in pairs if light == vl_id]
    return (len(partners) == 1 and sum(vh == partners[0] for vh, _ in pairs) == 1
            and _KAPPA_FR4_END.search(sequence, start - 10, start) is not None)
