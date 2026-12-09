import { ABML_LIBRARY_SEQUENCES } from './abml-library-sequences.js';
import snapshots from './abml-library-snapshots.json' with { type: 'json' };
import type { DomainAnnotation } from './domain-annotations.js';
import type { StructureAnnotations } from './crossmab.js';
export type { LibraryGroup } from './abml-library-sequences.js';

interface LibrarySnapshot {
  readonly abml: string;
  readonly annotations?: StructureAnnotations;
  readonly domainAnnotations: readonly DomainAnnotation[];
}

export type AbmlLibraryEntry = (typeof ABML_LIBRARY_SEQUENCES)[number] & LibrarySnapshot;

const generated = snapshots as unknown as Readonly<Record<string, Omit<LibrarySnapshot, 'annotations'> & {
  readonly annotations: StructureAnnotations | null;
}>>;

export const ABML_LIBRARY: readonly AbmlLibraryEntry[] = /* @__PURE__ */ ABML_LIBRARY_SEQUENCES.map(entry => {
  const { annotations, ...snapshot } = generated[entry.id]!;
  return { ...entry, ...snapshot, ...(annotations ? { annotations } : {}) };
});
