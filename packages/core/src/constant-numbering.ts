import { HEAVY_REFERENCES, LIGHT_REFERENCES } from './sequence-references.js';
import type { ConstantDomain } from './sequence-references.js';

type NumberableConstantDomain = ConstantDomain | 'CL';
export type ConstantReferenceCoordinateSystem = 'EU' | 'Kabat';

export interface ConstantReferenceResidue {
  /** Integer coordinate carried by backend EU evidence (Kabat for Cλ). */
  readonly eu?: number;
  /** Display coordinate. Includes Cλ Kabat 107A; absent when no coordinate exists. */
  readonly position?: string;
  readonly imgt: string;
  /** IMGT exon when it differs from the physical assembly segment. */
  readonly imgtDomain?: ConstantDomain;
  readonly reference: string;
}

// IMGT Scientific Chart: https://www.imgt.org/IMGTScientificChart/Numbering/Hu_IGHGnber.html
// CH1–CH3 occupied labels, confirmed against IMGT's IGHG2/3/4 protein allele
// alignments (J00230/D78345/IMGT000175). IgG2 uses engineering EU ΔG236 while retaining the original IMGT labels.
const cdStart = '1.4 1.3 1.2 1.1 1-30 35-45 45.1 45.2 45.3';
const cdMiddle = '77-84 84.1 84.2 84.3 84.4';
const cdReturn = '85.4 85.3 85.2 85.1';
const ch1 = `${cdStart} ${cdMiddle} ${cdReturn} 85-96 98-110 113-121`;
const ch2Body = `1.3 1.2 1.1 1-15 15.1 15.2 16-31 34-45 45.1 45.2 45.3 45.4 ${cdMiddle} ${cdReturn} 85-110 113-125`;
const ch3Body = `1.3 1.2 1.1 1-30 35-45 45.1 45.2 45.3 45.4 ${cdMiddle} ${cdReturn} 85-110 112-125 129-130`;

// https://www.imgt.org/IMGTScientificChart/Numbering/Hu_IGKCnber.html
// https://www.imgt.org/IMGTScientificChart/Numbering/Hu_IGLCnber.html
// The Eu light chain is κ. The official λ chart instead gives Kabat 107A, then
// 108–215 with gaps at 169, 201 and 202. Do not invent a Eu label for these rows.
const kappa = `${cdStart} 45.4 45.5 ${cdMiddle} 84.5 ${cdReturn} 85-110 113-126`;
const lambda = `1.5 ${cdStart} 45.4 45.5 ${cdMiddle} ${cdReturn} 85-109 114-127`;
const lambdaPositions = '107A 108-168 170-200 203-215';
const lambda2Sequence = 'GQPKAAPSVTLFPPSSEELQANKATLVCLISDFYPGAVTVAWKADSSPVKAGVETTTPSKQSNNKYAASSYLSLTPEQWKSHRSYSCQVTHEGSTVEKTVAPTECS';

function expand(spec: string): string[] {
  return spec.split(' ').flatMap(token => {
    const range = /^(\d+)-(\d+)$/.exec(token);
    if (!range) return [token];
    const first = Number(range[1]);
    return Array.from({ length: Number(range[2]) - first + 1 }, (_, i) => String(first + i));
  });
}

function rows(sequence: string, positionSpec: string, imgtSpec: string | readonly string[], lastImgtDomain?: ConstantDomain): readonly ConstantReferenceResidue[] {
  const positions = expand(positionSpec);
  const labels = typeof imgtSpec === 'string' ? expand(imgtSpec) : imgtSpec;
  if (positions.length !== sequence.length || labels.length !== sequence.length) {
    throw new Error('Constant reference numbering does not match the reference sequence length.');
  }
  return Array.from(sequence, (reference, index) => {
    const position = positions[index]!;
    const base = { reference, imgt: labels[index]!, ...(lastImgtDomain && index === sequence.length - 1 ? { imgtDomain: lastImgtDomain } : {}) };
    if (position === '-') return base;
    return /^\d+$/.test(position) ? { ...base, position, eu: Number(position) } : { ...base, position };
  });
}

// IgG2/3 secreted UniProt isoforms. Module boundaries match the sequence service's
// reference profiles, with the verified secretory GK appended to CH3.
const igg2 = {
  CH1: 'ASTKGPSVFPLAPCSRSTSESTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSNFGTQTYTCNVDHKPSNTKVDKTV',
  H: 'ERKCCVECPPCP',
  CH2: 'APPVAGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVQFNWYVDGVEVHNAKTKPREEQFNSTFRVVSVLTVVHQDWLNGKEYKCKVSNKGLPAPIEKTISKTKG',
  CH3: 'QPREPQVYTLPPSREEMTKNQVSLTCLVKGFYPSDISVEWESNGQPENNYKTTPPMLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK',
};
const igg3 = {
  CH1: 'ASTKGPSVFPLAPCSRSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYTCNVNHKPSNTKVDKRV',
  H: `ELKTPLGDTTHTCPRCP${'EPKSCDTPPPCPRCP'.repeat(3)}A`,
  CH2: 'PELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVQFKWYVDGVEVHNAKTKPREEQYNSTFRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKTKG',
  CH3: 'QPREPQVYTLPPSREEMTKNQVSLTCLVKGFYPSDIAVEWESSGQPENNYNTTPPMLDSDGSFFLYSKLTVDKSRWQQGNIFSCSVMHEALHNRFTQKSLSLSPGK',
};

function singleHinge(count: number, end?: string): readonly string[] {
  const hinge = Array.from({ length: count }, (_, index) => `H${index + 1}`);
  return end === undefined ? hinge : [...hinge, end];
}

// IGHG3 has four hinge exons. Use H<exon>.<position> to keep the official exon
// and within-exon labels distinct. A dash is an official absence of Eu numbering.
const igg3HingeLabels = [17, 15, 15, 15].flatMap((length, exon) =>
  Array.from({ length }, (_, index) => `H${exon + 1}.${index + 1}`));
const igg3HingePositions = `216-218 - - 219-228 ${Array(45).fill('-').join(' ')} 229-231`;

function heavy(accession: string, sequence: Readonly<Record<ConstantDomain, string>>): Readonly<Record<ConstantDomain, readonly ConstantReferenceResidue[]>> {
  const is2 = accession === 'P01859';
  const is3 = accession === 'P01860';
  const is4 = accession === 'P01861';
  const hingePositions = is2 ? '216-220 222 224 226-230' : is3 ? igg3HingePositions : is4 ? '216-220 224-231' : '216-231';
  const hingeLabels = is2 ? singleHinge(12) : is3 ? [...igg3HingeLabels, '1.6'] : singleHinge(is4 ? 12 : 15, '1.6');
  // Assembly modules differ from exon boundaries: the first CH2 exon residue
  // is in H (except IgG2), and the first CH3 exon residue is in CH2 (except IgG4).
  const ch2Positions = is2 ? '231-235 237-341' : is4 ? '232-340' : '232-341';
  const ch2Labels = `${is2 ? '1.6 1.5' : '1.5 1.4'} ${ch2Body}${is4 ? '' : ' 1.4'}`;
  return {
    CH1: rows(sequence.CH1, '118-215', ch1),
    H: rows(sequence.H, hingePositions, hingeLabels, is2 ? undefined : 'CH2'),
    CH2: rows(sequence.CH2, ch2Positions, ch2Labels, is4 ? undefined : 'CH3'),
    CH3: rows(sequence.CH3, `${is4 ? 341 : 342}-447`, `${is4 ? '1.4 ' : ''}${ch3Body}`),
  };
}

function templateHeavy(subclass: keyof typeof HEAVY_REFERENCES): Readonly<Record<ConstantDomain, string>> {
  const { CH1, H, CH2, CH3 } = HEAVY_REFERENCES[subclass];
  return { CH1: CH1.sequence, H: H.sequence, CH2: CH2.sequence, CH3: CH3.sequence };
}

const references = new Map<string, Readonly<Partial<Record<NumberableConstantDomain, readonly ConstantReferenceResidue[]>>>>([
  ['P01857', heavy('P01857', templateHeavy('IgG1'))],
  ['Y14737', heavy('Y14737', templateHeavy('IgG1 REM'))],
  ['P01859', heavy('P01859', igg2)],
  ['P01860', heavy('P01860', igg3)],
  ['P01861', heavy('P01861', templateHeavy('IgG4'))],
  ['P01834', { CL: rows(LIGHT_REFERENCES.kappa.sequence, '108-214', kappa) }],
  ['P0CG04', { CL: rows(LIGHT_REFERENCES.lambda.sequence, lambdaPositions, lambda) }],
  ['P0DOY2', { CL: rows(lambda2Sequence, lambdaPositions, lambda) }],
]);

function canonicalAccession(accession: string | undefined): string | undefined {
  // Assembled references use the secreted isoform suffix; backend evidence does not.
  return accession?.replace(/^(P018(?:57|59|60|61))-1$/, '$1');
}

/** Rows in physical order for an exact bundled constant module. */
export function referenceConstantNumbering(accession: string | undefined, domainType: string): readonly ConstantReferenceResidue[] {
  const key = canonicalAccession(accession);
  if (!key || (domainType !== 'CH1' && domainType !== 'H' && domainType !== 'CH2' && domainType !== 'CH3' && domainType !== 'CL')) return [];
  return references.get(key)?.[domainType] ?? [];
}

export function constantReferenceCoordinateSystem(accession: string | undefined): ConstantReferenceCoordinateSystem | undefined {
  const key = canonicalAccession(accession);
  if (key === undefined || !references.has(key)) return undefined;
  return key === 'P0CG04' || key === 'P0DOY2' ? 'Kabat' : 'EU';
}

/** Look up a site by its already verified EU coordinate (Kabat for Cλ). */
export function constantReferenceSite(accession: string | undefined, domainType: string, position: number | string): ConstantReferenceResidue | undefined {
  return referenceConstantNumbering(accession, domainType).find(site => site.position === String(position));
}

/** Derive the IMGT label from an already verified EU coordinate (Kabat for Cλ). */
export function constantImgtPosition(accession: string | undefined, domainType: string, position: number | string): string | undefined {
  return constantReferenceSite(accession, domainType, position)?.imgt;
}

/** Reverse lookup in a segment, disambiguated by the IMGT exon at a boundary. */
export function constantReferencePosition(accession: string | undefined, domainType: string, imgt: string,
  imgtDomain = domainType): string | undefined {
  return referenceConstantNumbering(accession, domainType)
    .find(site => site.imgt === imgt && (site.imgtDomain ?? domainType) === imgtDomain)?.position;
}
