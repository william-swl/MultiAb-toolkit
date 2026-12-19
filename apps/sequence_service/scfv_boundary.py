"""Conservative classification of the free kappa scFv junction residue."""
import re
from collections.abc import Mapping, Sequence

# Kappa FR4 terminus: support the observed framework variants while requiring
# the entire motif to end at the VL boundary, immediately before the orphan R.
# Human IGKJ1–5, observed clinical variants, and the dsFv Cys variant.
KAPPA_FR4 = frozenset(('FGQGTKVEIK', 'FGQGTKLEIK', 'FGPGTKVDIK', 'FGGGTKVEIK', 'FGQGTRLEIK',
                       'FGGGTKVDIK', 'FGGGTKLEIK', 'FGCGTKVEIK', 'FGCGTKLEIK', 'FGCGTKVDIK', 'FGCGTRLEIK'))
_KAPPA_FR4_END = re.compile(r'(?:FG[ACGPQ]GTK[LV][DE][ILV]K|FG[CQ]GTRLEIK)\Z')


def is_terminal_kappa_linker(
    sequence: str, start: int, domains: Sequence[Mapping[str, object]], pairs: Sequence[tuple[int, int]],
) -> bool:
    """Recognize an isolated Vκ–Cκ junction R only after a paired scFv VL."""
    if sequence[start:] not in ('R', 'RT', 'RTV', 'RTVA') or not domains:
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


_SCFV_CORES = re.compile(r'(?:G{3,4}S)+G?|GSTSGSGKPGSGEGSTKG|EGKSSGSGSESKST|KESGSVSSEQLAQFRSLD|GSTSGSGKSSEGKG|(?:EAAAK)+|(?:AP){3,}')


def scfv_linker(sequence: str, left: str) -> bool:
    """Test the internal gap without altering physical residue boundaries."""
    if 4 <= len(sequence) <= 100 and set(sequence) == {'G', 'S'}:
        return True
    prefixes = ('RTVA', 'RTV', 'RT', 'R') if left == 'VL' else ('ASTK',)
    for prefix in (*prefixes, 'TV', 'AS', 'SS', ''):
        if not sequence.startswith(prefix):
            continue
        for suffix in ('TV', 'AS', 'SS', 'R', ''):
            if sequence.endswith(suffix) and _SCFV_CORES.fullmatch(sequence.removeprefix(prefix).removesuffix(suffix)):
                return True
    n = len(sequence)
    return (5 <= n <= 35 and len(set(sequence)) >= 3 and set(sequence) <= set('ACDEFGHIKLMNPQRSTVWY')
            and sum(c in 'GSTAPEKQDRNH' for c in sequence) >= .85 * n
            and sum(c in 'FWYILVM' for c in sequence) <= .1 * n)
