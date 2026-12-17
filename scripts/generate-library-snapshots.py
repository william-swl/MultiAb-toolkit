#!/usr/bin/env python3
"""Regenerate the Library from the local default model via the /v1/annotate ASGI route."""

import json
import re
import subprocess

from catalog_snapshots import ROOT, generate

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


def apply_specificities(snapshots: dict) -> dict:
    # Identical masked sequences cannot encode the intended specificity of these arms.
    for identifier, labels in {
        'common-light-igg1-kih': ['a','ab','b','ab'], 'common-light-igg4-kih': ['a','ab','b','ab'],
        'tandem-vhh-1-1': 'ab', 'tandem-vhh-1-1-1': 'abc',
    }.items():
        snapshot = snapshots[identifier]
        pattern = re.compile(r'\b(VHH?|VL)\.[a-z]+')
        if len(pattern.findall(snapshot['abml'])) != len(labels):
            raise ValueError(f'Unexpected variable domain count in {identifier}')
        roles = iter(labels)
        snapshot['abml'] = pattern.sub(lambda match, roles=roles: f'{match[1]}.{next(roles)}', snapshot['abml'])
    return snapshots


if __name__ == '__main__':
    generate('Library', SNAPSHOTS, library_entries, apply_specificities)
