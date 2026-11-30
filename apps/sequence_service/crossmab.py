"""Curated boundaries and bond annotation for the published faricimab arms."""
from __future__ import annotations

from hashlib import sha256
from typing import Any

SOURCE = 'Faricimab · WO2025128706A1, SEQ ID NO 1–4; Fab disulfide structure annotation'
UPPER = 'EPKSC'
# Full-chain digests keep reference evidence tied to these sequences, independently of FASTA names.
REFERENCES = {
    ('e19cf09b4a1e3ee33bf0d47c5cdd579d4303a8a6864b685462f955fabb0d153a',
     '357effe3fb142c267cfeadabb12ce43dfe44c790bc20b65ba16eba0da0570c3e'): (True, 208, 236),
    ('ba1e9db8bc9a51495f65a3d7370ae7402e8f03a177f7aa8f81736485ceade74a',
     'c677851d063181e81c434540e4850c453c5d7adee338fff8262aee500f6a88ab'): (False, 221, 214),
}


def describe_reference_arm(
    pair: dict[str, str], sequences: dict[str, str], regions: dict[str, dict[str, Any]],
    records: dict[int, tuple[str, int | None]], dropped: set[int], pending: list[str],
) -> dict[str, Any] | None:
    long_name, short_name = pair['heavy'], pair['light']
    long_seq, short_seq = sequences[long_name], sequences[short_name]
    key = (sha256(long_seq.encode()).hexdigest(), sha256(short_seq.encode()).hexdigest())
    reference = REFERENCES.get(key)
    if reference is None:
        return None
    crossed, ch1_end, cl_end = reference
    expected_pair = 'crossed_fab_modules' if crossed else 'conventional_fab_modules'
    if pair['evidence'] != expected_pair:
        return None
    long_chain, short_chain = regions[long_name], regions[short_name]
    ch1_chain, cl_chain = (short_chain, long_chain) if crossed else (long_chain, short_chain)
    ch1_domains, cl_domains = ch1_chain['domains'], cl_chain['domains']
    ch1 = next((domain for domain in ch1_domains if domain['type'] == 'CH1' and domain['end'] == ch1_end), None)
    cl = next((domain for domain in cl_domains if domain['type'] == 'CL' and domain['end'] == cl_end), None)
    hinge_start = cl_end + 1 if crossed else ch1_end + 1
    hinge = next((domain for domain in long_chain['domains'] if domain['type'] == 'H' and domain['start'] == hinge_start), None)
    if not (ch1 and cl and hinge):
        return None
    if crossed and not _resolve_crossed_short_chain(short_chain, short_seq, ch1, records, dropped, pending):
        return None

    ch1_seq = short_seq if crossed else long_seq
    cl_seq = long_seq if crossed else short_seq
    fragment_end = ch1_end + len(UPPER)
    ch1_record = ch1_seq[ch1['start'] - 1:fragment_end]
    cl_record = cl_seq[cl['start'] - 1:cl_end]
    if not crossed:
        hinge['start'] = fragment_end + 1
        eu = hinge.get('eu')
        if eu:
            for key in ('residues', 'substitutions'):
                eu[key] = [site for site in eu[key] if site['chain_position'] > fragment_end]
            eu['unnumbered'] = hinge['end'] - fragment_end - len(eu['residues'])
        pending.remove(f'{long_name}: tentative IgG hinge at residues {hinge_start}–{hinge["end"]}.')
        pending.append(f'{long_name}: tentative remaining IgG hinge at residues {hinge["start"]}–{hinge["end"]}.')
    hinge_record = long_seq[hinge['start'] - 1:hinge['end']]
    records[ch1['id']] = (ch1_record, None)
    records[hinge['id']] = (hinge_record, len(hinge_record))
    ch1_chain['fragments'] = [dict(type='upper_hinge', domain=ch1['id'], start=ch1_end + 1, end=fragment_end,
                                  sequence=UPPER, transfer_group=f'CH1-{ch1["id"]}', source=SOURCE)]
    return dict(ch1=ch1['id'], cl=cl['id'], hinge=hinge['id'], longName=long_name, shortName=short_name, upper=UPPER,
                ch1Sequence=ch1_record, clSequence=cl_record, hingeSequence=hinge_record,
                eu=220, source=SOURCE, bond='annotated')


def _resolve_crossed_short_chain(
    chain: dict[str, Any], sequence: str, ch1: dict[str, Any], records: dict[int, tuple[str, int | None]],
    dropped: set[int], pending: list[str],
) -> bool:
    domains = chain['domains']
    tail = domains[-1]
    if len(domains) < 3 or domains[-2] is not ch1 or (tail['type'], tail['start'], tail['end']) != ('X', ch1['end'] + 1, len(sequence)):
        return False
    vl = domains[0]
    between = domains[1:domains.index(ch1)]
    if vl['type'] != 'VL' or len(between) > 1:
        return False
    if between and (between[0]['type'], between[0]['start'], between[0]['end']) != ('X', 110, 110):
        return False
    for fragment in [*between, tail]:
        dropped.add(fragment['id'])
        pending.remove(f'{chain["name"]}: unassigned residues {fragment["start"]}–{fragment["end"]}.')
    hint = f'{chain["name"]}: possible IgG hinge fragment at residues {tail["start"]}–{tail["end"]}.'
    if hint in pending:
        pending.remove(hint)
    vl['end'] = ch1['start'] - 1
    records[vl['id']] = (sequence[vl['start'] - 1:vl['end']], None)
    chain['domains'] = [vl, ch1]
    return True
