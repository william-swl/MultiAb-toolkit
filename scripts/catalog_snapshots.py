import argparse
import asyncio
import csv
import io
import json
import os
import sys
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


async def annotate(entries: list[dict]) -> list[dict]:
    from apps.sequence_service.api import app

    if len(entries) > 1 and sum(len(entry['chains']) for entry in entries) > 128:
        middle = len(entries) // 2
        return await annotate(entries[:middle]) + await annotate(entries[middle:])

    table = io.StringIO()
    writer = csv.writer(table, lineterminator='\n')
    writer.writerow(['ID', 'Chain', 'Sequence'])
    writer.writerows((entry['id'], chain['name'], chain['sequence']) for entry in entries for chain in entry['chains'])
    payload = json.dumps({'format': 'csv', 'text': table.getvalue()}).encode()
    sent = []

    async def receive() -> dict:
        return {'type': 'http.request', 'body': payload, 'more_body': False}

    async def send(message: dict) -> None:
        sent.append(message)

    await app({
        'type': 'http', 'method': 'POST', 'scheme': 'http', 'path': '/v1/annotate', 'root_path': '',
        'headers': [(b'content-type', b'application/json')], 'query_string': b'',
    }, receive, send)
    status = sent[0]['status']
    body = json.loads(b''.join(message.get('body', b'') for message in sent))
    if status != 200:
        raise RuntimeError(f'POST /v1/annotate returned {status}: {body}')
    return body['molecules']


def snapshots(entries: list[dict], molecules: list[dict]) -> dict[str, dict]:
    if [item['id'] for item in molecules] != [item['id'] for item in entries]:
        raise ValueError('The annotation service returned unexpected catalog molecule IDs')
    return {
        item['id']: {
            'abml': item['abml'],
            'domainSequences': item['domain_sequences'],
            'domainMetadata': item['domain_metadata'],
            'annotations': item.get('structure_annotations'),
            'domainAnnotations': item['domain_annotations'],
        }
        for item in molecules
    }


def generate(label: str, destination: Path, entries_for_catalog: Callable[[], list[dict]],
             prepare: Callable[[dict], dict]) -> None:
    parser = argparse.ArgumentParser(description=f"Regenerate {label} snapshots via the local annotation route.")
    parser.add_argument('--models', type=Path, default=os.environ.get('MULTIAB_NUMBERING_TEST_MODELS') or ROOT / 'reference/default',
                        help='Prepared default reference model, or set MULTIAB_NUMBERING_TEST_MODELS')
    parser.add_argument('--check', action='store_true', help='Compare every snapshot to a fresh annotation')
    args = parser.parse_args()
    os.environ.update(MULTIAB_HMM_DATABASE=str(args.models / 'reference.hmm'),
                      MULTIAB_HMM_PROFILES=str(args.models / 'profiles.json'),
                      MULTIAB_EU_REFERENCE=str(args.models / 'eu-references.json'))
    sys.path.insert(0, str(ROOT))
    entries = entries_for_catalog()
    generated = snapshots(entries, asyncio.run(annotate(entries)))
    if len(generated) != len(entries):
        raise ValueError('Duplicate catalog ID')
    generated = prepare(generated)
    if args.check:
        existing = json.loads(destination.read_text(encoding='utf8'))
        changed = [key for key in sorted(generated.keys() | existing.keys()) if generated.get(key) != existing.get(key)]
        if changed:
            raise SystemExit(f'{label} snapshots differ for: {", ".join(changed)}')
        print(f'{len(generated)} {label} snapshots match fresh annotation.')
        return
    lines = [f'  {json.dumps(key)}: {json.dumps(value, ensure_ascii=False, separators=(",", ":"))}'
             for key, value in generated.items()]
    destination.write_text('{\n' + ',\n'.join(lines) + '\n}\n', encoding='utf8')
