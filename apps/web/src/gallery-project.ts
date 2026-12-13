import { readDomainAnnotations, readDomainMetadata, readDomainSequences, readStructureAnnotations } from '@multiab/core';
import type { GalleryEntry } from './gallery';
import snapshots from './gallery-snapshots.json';

export function galleryProject(entry: GalleryEntry) {
  const snapshot = snapshots[entry.name as keyof typeof snapshots];
  return {
    abml: snapshot.abml,
    sequences: readDomainSequences(snapshot.sequences),
    domainMetadata: readDomainMetadata(snapshot.domainMetadata),
    annotations: readStructureAnnotations(snapshot.annotations),
    domainAnnotations: readDomainAnnotations(snapshot.domainAnnotations),
  };
}
