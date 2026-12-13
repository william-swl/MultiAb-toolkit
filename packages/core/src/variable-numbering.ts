import { canonicalFrameworkAccession, FRAMEWORK_REFERENCES, LEGACY_LAMBDA_FRAMEWORK } from './sequence-references.js';
import type { SequenceRegionName } from './sequence-references.js';

export type VariableNumberingScheme = 'Kabat' | 'IMGT';

/** ANARCI's closest V and J assignments for one complete domain ASEQ. */
export interface GermlineEvidence {
  readonly aseq_sha256: string;
  readonly source: 'ANARCI';
  readonly source_version: string;
  readonly hmm_species: string;
  readonly v_gene: string;
  readonly v_allele: string;
  readonly v_species: string;
  readonly v_identity: number;
  readonly j_gene?: string;
  readonly j_allele?: string;
  readonly j_species?: string;
  readonly j_identity?: number;
}

/** A read-only projection of a verified backend label onto the current physical chain. */
export interface VariableNumberingResidue {
  readonly domainPosition: number;
  readonly chainPosition: number | null;
  readonly position: number;
  readonly insertion: string;
  readonly observed: string;
}

export interface VariableNumbering {
  readonly scheme: VariableNumberingScheme;
  readonly source: string;
  readonly residues: readonly VariableNumberingResidue[];
  readonly unnumbered: number;
}

const regionNames = ['FR1', 'CDR1', 'FR2', 'CDR2', 'FR3', 'CDR3', 'FR4'] as const;
/** IMGT reference regions carry no per-residue numbering evidence. */
export function maskedFrameworkRegions(type: string, sequence: string | null) {
  if (!sequence?.includes('X')) return [];
  const refs = type === 'VL' ? [FRAMEWORK_REFERENCES.kappa, FRAMEWORK_REFERENCES.lambda]
    : type === 'VH' || type === 'VHH' ? [FRAMEWORK_REFERENCES[type]] : [];
  return refs.find(ref => ref.sequence === sequence)?.regions.flatMap(region =>
    Array<SequenceRegionName>(region.end - region.start).fill(region.name)) ?? [];
}

const imgtEnds = [26, 38, 55, 65, 104, 117, 128];
const kabatHeavyEnds = [30, 35, 49, 65, 94, 102, 113];
const kabatLightEnds = [23, 34, 49, 56, 88, 97, 108];

/** One region per physical residue. Insertions inherit the region of their base number. */
export function variableRegionsForScheme(domainType: string, length: number,
  map: VariableNumbering | null | undefined): readonly (SequenceRegionName | null)[] {
  const regions = Array<SequenceRegionName | null>(length).fill(null);
  if (!map || (domainType !== 'VH' && domainType !== 'VL' && domainType !== 'VHH')) return regions;
  const ends = map.scheme === 'IMGT' ? imgtEnds : domainType === 'VL' ? kabatLightEnds : kabatHeavyEnds;
  for (const { domainPosition, position } of map.residues) {
    if (!Number.isInteger(domainPosition) || domainPosition < 1 || domainPosition > length
      || !Number.isInteger(position) || position < 1) continue;
    const regionIndex = ends.findIndex(end => position <= end);
    if (regionIndex >= 0) regions[domainPosition - 1] = regionNames[regionIndex]!;
  }
  return regions;
}

const templateSource = 'ANARCI 2026.2.13.2';
const heavyImgtStart = '1-9 11-30 35-59 62-72 74-104';
const lightImgtMiddle = '11-29 36-57 65-72 74-80 83-109';
const heavyKabatStart = '1-52 52A 53-82 82A 82B 82C 83';

// Run ANARCI (ALL.hmm, HMMER 3.4) on the deposited or published variable spans,
// before masking any CDRs. Ranges encode occupied positions in physical order;
// the IMGT CDR3 insertion 112A deliberately comes before 112.
const templatePositions: Readonly<Record<string, Readonly<Record<VariableNumberingScheme, string>>>> = {
  '3WD5_3': { Kabat: `${heavyKabatStart}-100 100A 100B 100C 100D 101-113`, IMGT: `${heavyImgtStart} 105-111 112A 112-128` },
  '3WD5_2': { Kabat: '1-107', IMGT: `1-10 ${lightImgtMiddle} 114-127` },
  '1LIL_1': { Kabat: '2-9 11-95 95A 96-107', IMGT: `2-9 ${lightImgtMiddle} 113-127` },
  'WO2025128706A1_3': { Kabat: '1-9 11-95 95A 95B 96-107', IMGT: `1-9 ${lightImgtMiddle} 110 113-127` },
  '3K1K_2': { Kabat: `${heavyKabatStart}-98 101-113`, IMGT: `${heavyImgtStart} 105-108 114-128` },
};

function expandPositions(spec: string): readonly Pick<VariableNumberingResidue, 'position' | 'insertion'>[] {
  return spec.split(' ').flatMap(token => {
    const [, first, last, insertion] = /^(\d+)(?:-(\d+)|([A-Z]+))?$/.exec(token)!;
    const position = Number(first);
    return last ? Array.from({ length: Number(last) - position + 1 }, (_, i) => ({ position: position + i, insertion: '' }))
      : [{ position, insertion: insertion ?? '' }];
  });
}

/** Project labels onto a known template or its same-length, substitution-only projection. */
export function referenceVariableNumbering(accession: string | undefined, sequence: string,
  chainOffset: number | null = null): readonly VariableNumbering[] {
  const reference = [...Object.values(FRAMEWORK_REFERENCES), LEGACY_LAMBDA_FRAMEWORK]
    .find(item => item.accession === canonicalFrameworkAccession(accession));
  if (reference === undefined || reference.sequence.length !== sequence.length) return [];
  const positions = templatePositions[reference.accession]!;
  return (['Kabat', 'IMGT'] as const).map(scheme => {
    const residues = expandPositions(positions[scheme]).map((site, index) => ({
      ...site, domainPosition: index + 1, chainPosition: chainOffset === null ? null : chainOffset + index + 1,
      observed: sequence.charAt(index),
    }));
    const source = reference.accession.startsWith('WO') ? reference.accession : `PDB ${reference.accession}`;
    return { scheme, source: `${templateSource} · ${source}`, unnumbered: sequence.length - residues.length, residues };
  });
}
