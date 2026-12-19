"""ANARCI adapter, run in a bounded subprocess with its own HMMER children."""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
from collections.abc import Iterator
from contextlib import suppress
from hashlib import sha256
from importlib import import_module, metadata
from pathlib import Path
from types import ModuleType, TracebackType
from typing import Any

ANARCI_VERSION = '2026.2.13.2'
ANARCI_MODEL_SHA256 = '60051f5a838704eb97fe39488f23894aa335ddadd24ad72b241f6e1cea6829ee'
HMMER_VERSION = '3.4'
SCHEMES = ('Kabat', 'IMGT')
VARIABLE_TYPES = frozenset(('VH', 'VL', 'VHH'))
NUMBERING_SECONDS = 30
BATCH_SIZE = 24
RUNTIME_ERROR = 'ANARCI numbering runtime failed.'
TIMEOUT = 'ANARCI numbering timed out.'
logger = logging.getLogger('uvicorn.error')


def unavailable_maps(reason: str) -> dict:
    return {'unavailable': [f'{scheme} unavailable: {reason}' for scheme in (*SCHEMES, 'Germline')]}


def _redacted_traceback(error: Exception) -> tuple[type[RuntimeError], RuntimeError, TracebackType | None]:
    # Third-party exception messages can include input data.
    return RuntimeError, RuntimeError(RUNTIME_ERROR), error.__traceback__


def number_variable_domains(queries: list[tuple[str, str]]) -> list[dict]:
    """Number distinct (domain type, ASEQ) queries; preserve completed domains on timeout."""
    if not queries:
        return []
    if os.name != 'posix':
        # Killing the worker must also stop any hmmscan child on timeout.
        return [unavailable_maps('ANARCI requires a POSIX runtime.') for _ in queries]
    # Finish unmasked queries before a masked query can exhaust the shared worker deadline.
    unique = sorted(dict.fromkeys(queries), key=lambda query: 'X' in query[1])
    try:
        with tempfile.TemporaryDirectory(prefix='multiab-anarci-') as folder:
            work = Path(folder).resolve()
            input_path, output_path = work / 'input.json', work / 'output.jsonl'
            input_path.write_text(json.dumps(unique), encoding='ascii')
            reason = _run_worker(input_path, output_path)
            completed = _read_completed(output_path)
    except (OSError, ValueError):
        return [unavailable_maps(RUNTIME_ERROR) for _ in queries]
    results = {query: completed.get(index, unavailable_maps(reason)) for index, query in enumerate(unique)}
    return [results[query] for query in queries]


def _run_worker(input_path: Path, output_path: Path) -> str:
    environment = {**os.environ, 'TMPDIR': str(input_path.parent), 'HMMER_NCPU': '1'}
    if 'MULTIAB_HMMSCAN' in environment:
        # ANARCI also invokes hmmscan internally from check_for_j, which accepts no executable option.
        executable = _hmmscan()
        (input_path.parent / 'hmmscan').symlink_to(executable)
        environment['MULTIAB_HMMSCAN'] = executable
        environment['PATH'] = os.pathsep.join((str(input_path.parent), os.environ.get('PATH', os.defpath)))
    with tempfile.TemporaryFile() as stderr, subprocess.Popen(
        [sys.executable, '-I', str(Path(__file__).resolve()), str(input_path), str(output_path)],
        cwd=input_path.parent, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=stderr,
        env=environment,
        start_new_session=True,
    ) as process:
        reason = RUNTIME_ERROR
        try:
            process.wait(timeout=NUMBERING_SECONDS)
        except subprocess.TimeoutExpired:
            with suppress(ProcessLookupError):
                os.killpg(process.pid, signal.SIGKILL)
            process.wait()
            reason = TIMEOUT
        stderr.seek(max(0, stderr.tell() - 1024))
        if diagnostic := stderr.read(1024).decode(errors='replace').strip():
            logger.warning('ANARCI worker stderr: %r', diagnostic)
        return reason


def _read_completed(output_path: Path) -> dict[int, dict]:
    completed = {}
    if output_path.is_file():
        with output_path.open(encoding='ascii') as lines:
            for line in lines:
                # A killed worker may leave a partial final line.
                if not line.endswith('\n'):
                    break
                index, result = json.loads(line)
                completed[index] = result
    return completed


def _hmmscan() -> str:
    executable = shutil.which(os.environ.get('MULTIAB_HMMSCAN', 'hmmscan'))
    if executable is None:
        raise FileNotFoundError('hmmscan is unavailable.')
    return str(Path(executable).resolve())


def check_numbering_runtime() -> ModuleType:
    if metadata.version('anarci') != ANARCI_VERSION:
        raise ValueError('Unexpected ANARCI version.')
    engine = import_module('anarci.anarci')
    database = Path(engine.HMM_path) / 'ALL.hmm'
    if sha256(database.read_bytes()).hexdigest() != ANARCI_MODEL_SHA256:
        raise ValueError('Unexpected ANARCI HMM model.')
    if any(not path.is_file() or path.stat().st_size == 0 for path in (Path(f'{database}.{ext}') for ext in ('h3f', 'h3i', 'h3m', 'h3p'))):
        raise ValueError('Missing pressed ANARCI HMM indexes.')
    help_text = subprocess.check_output([_hmmscan(), '-h'], text=True, stderr=subprocess.DEVNULL, timeout=3)
    if not re.search(rf'^# HMMER {re.escape(HMMER_VERSION)} \(', help_text, re.MULTILINE):
        raise ValueError('Unexpected hmmscan version.')
    return engine


def _numbering_map(sequence: str, scheme: str, numbered: tuple[Any, int, int]) -> dict:
    sites, start, end = numbered  # ANARCI reports zero-based, inclusive start and end.
    covered = [(position, insertion.strip(), residue) for (position, insertion), residue in sites if residue != '-']
    if not covered:
        raise ValueError('The aligned domain cannot be represented in this scheme.')
    if (not 0 <= start <= end < len(sequence) or end - start + 1 != len(covered)
            or ''.join(residue for _, _, residue in covered) != sequence[start:end + 1]
            or len({(position, insertion) for position, insertion, _ in covered}) != len(covered)
            or any(position < 1 or not re.fullmatch('[A-Z]*', insertion) for position, insertion, _ in covered)):
        raise ValueError('ANARCI output does not match the submitted ASEQ span.')
    return {
        'scheme': scheme,
        'source': 'ANARCI',
        'source_version': ANARCI_VERSION,
        'aseq_sha256': sha256(sequence.encode('ascii')).hexdigest(),
        'unnumbered': len(sequence) - len(covered),
        'residues': [
            {
                'domain_position': index,
                'position': position,
                'insertion': insertion,
                'observed': residue,
            }
            for index, (position, insertion, residue) in enumerate(covered, start + 1)
        ],
    }


def _germline(engine: ModuleType, sequence: str, vector: list, hit: dict) -> dict:
    assignment = engine.run_germline_assignment(vector, sequence, hit['chain_type'], allowed_species=None)
    evidence = {'hmm_species': hit['species'], 'source': 'ANARCI', 'source_version': ANARCI_VERSION}
    for segment in ('v', 'j'):
        allele_hit, identity = assignment.get(f'{segment}_gene', (None, None))
        if not allele_hit or identity is None or not 0 < identity <= 1:
            return evidence if segment == "j" else {}
        species, allele = allele_hit
        evidence.update({f'{segment}_gene': allele.split('*', 1)[0], f'{segment}_allele': allele,
                         f'{segment}_species': species, f'{segment}_identity': identity})
    return evidence


def _number_one(engine: ModuleType, item: tuple[str, str], kind: str, alignment: tuple) -> dict:
    _, vectors, details = alignment
    if not vectors:
        return unavailable_maps('ANARCI found no variable-domain hit.')
    allow = {'K', 'L'} if kind == 'VL' else {'H'}
    if len(vectors) != 1:
        return unavailable_maps('ANARCI found multiple hits in the submitted ASEQ.')
    if details[0]['chain_type'] not in allow:
        return unavailable_maps('ANARCI hit does not match the submitted domain type.')
    alignments = [alignment]
    engine.check_for_j([item], alignments, 'imgt')
    maps, unavailable = [], []
    for scheme in SCHEMES:
        try:
            numbered, _, _ = engine.number_sequences_from_alignment([item], alignments, scheme.lower(), allow=allow)
            maps.append(_numbering_map(item[1], scheme, numbered[0][0]))
        except ValueError as error:
            unavailable.append(f'{scheme} unavailable: {error}')
        except Exception as error:
            logger.warning('ANARCI %s numbering failed (%s)', scheme, type(error).__name__,
                           exc_info=_redacted_traceback(error))
            unavailable.append(f'{scheme} unavailable: {RUNTIME_ERROR}')
    germline = {}
    try:
        _, final_vectors, final_details = alignments[0]
        germline = _germline(engine, item[1], final_vectors[0], final_details[0])
        if not germline:
            unavailable.append('Germline unavailable: no positive-identity V assignment.')
    except Exception as error:
        logger.warning('ANARCI germline assignment failed (%s)', type(error).__name__, exc_info=_redacted_traceback(error))
        unavailable.append(f'Germline unavailable: {RUNTIME_ERROR}')
    return {**({'variable_numbering': maps} if maps else {}), **({'germline': germline} if germline else {}),
            **({'unavailable': unavailable} if unavailable else {})}


def _try_number(engine: ModuleType, item: tuple[str, str], kind: str, alignment: tuple) -> dict:
    try:
        return _number_one(engine, item, kind, alignment)
    except Exception as error:
        logger.warning('ANARCI domain numbering failed (%s)', type(error).__name__,
                       exc_info=_redacted_traceback(error))
        return unavailable_maps(RUNTIME_ERROR)


def _vl_anchors(result: dict) -> set[int]:
    return {r['position'] for m in result.get('variable_numbering', []) if m['scheme'] == 'IMGT'
            for r in m['residues'] if not r['insertion'] and r['observed'] == 'C'}


def _review_vl(engine: ModuleType, item: tuple[str, str], result: dict) -> dict:
    anchors = _vl_anchors(result)
    if not {24, 105} <= anchors or anchors & {23, 104}:
        return result
    try:
        alternative = engine.run_hmmer([item], ncpu=1, hmmer_species=['human', 'mouse'])[0]
        candidate = _try_number(engine, item, 'VL', alternative)
    except (OSError, RuntimeError, IndexError, ValueError, TypeError):
        return result
    if {23, 104} <= _vl_anchors(candidate) and len(candidate.get('variable_numbering', [])) == len(SCHEMES):
        return candidate
    return result


def _batch_results(engine: ModuleType, queries: list[tuple[str, str]], offset: int) -> Iterator[dict]:
    items = [(f'domain{index}', sequence) for index, (_, sequence) in enumerate(queries, offset)]
    try:
        alignments = engine.run_hmmer(items, ncpu=1)
        if len(alignments) != len(queries):
            raise ValueError('ANARCI returned the wrong number of alignments.')
    except Exception as error:
        # If a query triggered a parser failure, recover other queries from the same batch.
        if len(queries) == 1:
            logger.warning('ANARCI alignment failed (%s)', type(error).__name__,
                           exc_info=_redacted_traceback(error))
            yield unavailable_maps(RUNTIME_ERROR)
        else:
            midpoint = len(queries) // 2
            yield from _batch_results(engine, queries[:midpoint], offset)
            yield from _batch_results(engine, queries[midpoint:], offset + midpoint)
        return
    for (kind, _), item, alignment in zip(queries, items, alignments):
        result = _try_number(engine, item, kind, alignment)
        yield _review_vl(engine, item, result) if kind == 'VL' else result


def _main(input_path: Path, output_path: Path) -> None:
    engine = check_numbering_runtime()
    queries = json.loads(input_path.read_text(encoding='ascii'))
    with output_path.open('w', encoding='ascii') as output:
        boundary = next((i for i, (_, sequence) in enumerate(queries) if 'X' in sequence), len(queries))
        for start, stop in ((0, boundary), (boundary, len(queries))):
            for offset in range(start, stop, BATCH_SIZE):
                results = _batch_results(engine, queries[offset:min(stop, offset + BATCH_SIZE)], offset)
                for index, result in enumerate(results, offset):
                    output.write(json.dumps([index, result]) + '\n')
                    output.flush()


if __name__ == '__main__':
    try:
        _main(Path(sys.argv[1]), Path(sys.argv[2]))
    except (OSError, ValueError, ImportError, subprocess.SubprocessError) as error:
        print(f'ANARCI initialization or worker I/O failed ({type(error).__name__}).', file=sys.stderr)
        sys.exit(1)
