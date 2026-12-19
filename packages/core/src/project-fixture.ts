import { parseAbml } from './abml-parser.js';
import { renumberAbml, serializeAbml } from './abml-serializer.js';
import { extractDomainMetadata, readDomainMetadata, withDomainMetadata } from './project-domain-metadata.js';
import type { AbmlMolecule } from './abml-model.js';
import type { DomainMetadataMap } from './project-domain-metadata.js';

export function projectFixture(source: string, metadata?: DomainMetadataMap): AbmlMolecule {
  return withDomainMetadata(parseAbml(source).molecule, metadata);
}

export function reopenProject(molecule: AbmlMolecule, sequential = false, editText = (source: string) => source): AbmlMolecule {
  const source = sequential ? renumberAbml(molecule).molecule : molecule;
  const metadata = readDomainMetadata(JSON.parse(JSON.stringify(extractDomainMetadata(source) ?? {})));
  const legacy = [serializeAbml(source), ...source.sequences.map(r=>r.kind+'('+r.id+')='+r.value+';')].join('\n');
  return projectFixture(editText(legacy),metadata);
}
