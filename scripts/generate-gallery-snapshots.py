#!/usr/bin/env python3
"""Build the offline Gallery with the same local annotation route as Library."""

import json
import subprocess

from catalog_snapshots import ROOT, generate


def gallery(data: dict | None = None) -> list[dict] | dict:
    script = """
        import { createServer } from 'vite';
        import { json } from 'node:stream/consumers';
        const server = await createServer({configFile:false, server:{middlewareMode:true, hmr:false},
          optimizeDeps:{noDiscovery:true}, ssr:{noExternal:['@multiab/core']}});
        try {
          const { GALLERY, annotateGalleryAntigens } = await server.ssrLoadModule('/apps/web/src/gallery.ts');
          const input = await json(process.stdin);
          if (!input) process.stdout.write(JSON.stringify(GALLERY.map(({name,chains}) => ({id:name, chains}))));
          else {
            for (const entry of GALLERY) {
              const project = input[entry.name];
              project.abml = annotateGalleryAntigens(project.abml, entry);
              project.sequences = Object.entries(project.domainSequences).map(([id,value]) => ({kind:'ASEQ', id:Number(id), value}));
              delete project.domainSequences;
            }
            process.stdout.write(JSON.stringify(input));
          }
        } finally { await server.close(); }
    """
    return json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script],
                                             input=json.dumps(data).encode(), cwd=ROOT))


if __name__ == '__main__':
    generate('Gallery', ROOT / 'apps/web/src/gallery-snapshots.json', gallery, gallery)
