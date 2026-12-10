#!/usr/bin/env python3
"""Regenerate the Library from the local default model via the /v1/annotate ASGI route."""

import argparse
import asyncio
import csv
import io
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOTS = ROOT / 'packages/core/src/abml-library-snapshots.json'


def library_entries() -> list[dict]:
    # Node runs the TypeScript catalog before a core build (which needs the snapshots).
    script = """
        import { registerHooks } from 'node:module';
        registerHooks({
          resolve(specifier, context, next) {
            return next(specifier === './sequence-references.js' ? './sequence-references.ts' : specifier, context);
          }
        });
        const { ABML_LIBRARY_SEQUENCES } = await import('./packages/core/src/abml-library-sequences.ts');
        process.stdout.write(JSON.stringify(ABML_LIBRARY_SEQUENCES));
    """
    return json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=ROOT))


async def annotate(entries: list[dict]) -> list[dict]:
    from apps.sequence_service.api import app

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
        raise ValueError('The annotation service returned unexpected Library molecule IDs')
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--models', type=Path, default=os.environ.get('MULTIAB_NUMBERING_TEST_MODELS'),
                        help='Prepared default reference model, or set MULTIAB_NUMBERING_TEST_MODELS')
    parser.add_argument('--check', action='store_true', help='Compare every snapshot to a fresh annotation')
    args = parser.parse_args()
    if args.models is None:
        parser.error('--models or MULTIAB_NUMBERING_TEST_MODELS is required')
    os.environ.update(MULTIAB_HMM_DATABASE=str(args.models / 'reference.hmm'),
                      MULTIAB_HMM_PROFILES=str(args.models / 'profiles.json'),
                      MULTIAB_EU_REFERENCE=str(args.models / 'eu-references.json'))
    sys.path.insert(0, str(ROOT))
    entries = library_entries()
    generated = snapshots(entries, asyncio.run(annotate(entries)))
    if args.check:
        existing = json.loads(SNAPSHOTS.read_text(encoding='utf8'))
        changed = [key for key in sorted(generated.keys() | existing.keys()) if generated.get(key) != existing.get(key)]
        if changed:
            raise SystemExit(f'Library snapshots differ for: {", ".join(changed)}')
        print(f'{len(generated)} Library snapshots match fresh annotation.')
        return
    lines = [f'  {json.dumps(key)}: {json.dumps(value, ensure_ascii=False, separators=(",", ":"))}'
             for key, value in generated.items()]
    SNAPSHOTS.write_text('{\n' + ',\n'.join(lines) + '\n}\n', encoding='utf8')


if __name__ == '__main__':
    main()
