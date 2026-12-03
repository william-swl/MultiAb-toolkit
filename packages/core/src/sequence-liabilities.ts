import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import { variableRegionsForScheme } from './variable-numbering.js';

export interface EngineeringReview {
  readonly code: string;
  /** One-based chain numbers in AbML order. */
  readonly chains: readonly number[];
  readonly message: string;
  readonly sourceUrl?: string;
}

const aminoAcid = /^[ACDEFGHIKLMNPQRSTVWY]$/;
const motifRules = {
  'N-SEQUON': { message: 'Potential N-linked glycosylation sequons', sourceUrl: 'https://doi.org/10.1021/bi972217k' },
  'FC-N297-GLYCAN': { message: 'Conserved Fc glycosylation sequon (informational)', sourceUrl: 'https://doi.org/10.3389/fimmu.2014.00520' },
  'ASN-MOTIF': { message: 'Asn deamidation motifs for review', sourceUrl: 'https://doi.org/10.1371/journal.pone.0100736' },
  'ASP-MOTIF': { message: 'Asp isomerization motifs for review', sourceUrl: 'https://doi.org/10.1371/journal.pone.0100736' },
  'ASP-PRO': { message: 'Asp-Pro motifs for acid cleavage review' },
  'EXTRA-CYS': { message: 'Noncanonical or isolated Cys with connectivity unresolved' },
  OXIDATION: { message: 'Met/Trp oxidation sites for review', sourceUrl: 'https://doi.org/10.1021/mp9001872' },
} as const satisfies Record<string, { message: string; sourceUrl?: string }>;

const constantPairs: Partial<Record<string, readonly [number, number]>> = {
  CH1: [144, 200], CH2: [261, 321], CH3: [367, 425], CL: [134, 194],
};
const constantKinds = new Set(['CH1', 'CH2', 'CH3', 'CH4', 'CL', 'H']);
type MotifCode = keyof typeof motifRules;
type Residue = { aa: string; position: number; segment: ChainSequenceSegment; region: string };

function isFvJunction(left?: ChainSequenceSegment, right?: ChainSequenceSegment): boolean {
  return left?.domain.split === undefined && right?.domain.split === undefined &&
    (left?.domain.type === 'VH' && right?.domain.type === 'VL' || left?.domain.type === 'VL' && right?.domain.type === 'VH');
}

/** Screen known residues in physical chain order, including supplied/template junctions. */
export function reviewChainLiabilities(chain: ChainSequence, annotatedCys: ReadonlySet<number> | undefined): EngineeringReview[] {
  const chainNumber = chain.chainIndex + 1;
  const notes: EngineeringReview[] = [];
  function add(code: string, message: string, sourceUrl?: string): void {
    notes.push({ code, chains: [chainNumber], message: `Chain ${chainNumber}. ${message}`, ...(sourceUrl ? { sourceUrl } : {}) });
  }

  const first = chain.segments[0];
  if (first?.origin === 'aseq' && /^[QE]/.test(first.sequence ?? '')) {
    add('N-TERMINUS', `Supplied N-terminal ${first.sequence![0]} at residue 1 is a candidate for pyroglutamate formation.`);
  }

  const motifs = new Map<MotifCode, { count: number; examples: string[] }>();
  function record(code: MotifCode, example: string): void {
    let hits = motifs.get(code);
    if (!hits) motifs.set(code, hits = { count: 0, examples: [] });
    hits.count++;
    if (hits.examples.length < 20) hits.examples.push(example);
  }
  function location(first: Residue, last: Residue): string {
    return `${first.position}-${last.position} (${first.segment === last.segment ? first.segment.domain.type : 'junction'})${first.region}`;
  }

  const window: Residue[] = [];
  function scanMotifs(): void {
    const [first, second, third, fourth] = window;
    if (!first || !second) return;
    const pair = first.aa + second.aa;
    const sequon = first.aa === 'N' && second.aa !== 'P' && third !== undefined && /^[ST]$/.test(third.aa);
    const fcN297 = sequon && pair === 'NS' && third.aa === 'T' && first.segment === third.segment
      && first.segment.domain.type === 'CH2' && first.segment.eu?.residues.some(site => site.eu === 297 && site.chainPosition === first.position);
    const suppliedPair = first.segment.origin === 'aseq' || second.segment.origin === 'aseq';
    if (suppliedPair) {
      if (/^N[GST]$/.test(pair) && !fcN297) record('ASN-MOTIF', `${pair} ${location(first, second)}`);
      if (/^D[GST]$/.test(pair)) record('ASP-MOTIF', `${pair} ${location(first, second)}`);
      if (pair === 'DP') record('ASP-PRO', `${pair} ${location(first, second)}`);
    }
    if (sequon && fourth?.aa !== 'P') {
      const example = `${pair}${third.aa} ${location(first, third)}`;
      if (fcN297) record('FC-N297-GLYCAN', `${example} / Fc EU N297`);
      else if (suppliedPair || third.segment.origin === 'aseq') record('N-SEQUON', example);
    }
  }
  function flushMotifs(): void {
    while (window.length) {
      scanMotifs();
      window.shift();
    }
  }

  let offset: number | null = 0;
  for (const [index, segment] of chain.segments.entries()) {
    const { domain, origin, sequence, length, eu } = segment;
    const next = chain.segments[index + 1];
    const prior = chain.segments[index - 1];
    const direct = isFvJunction(segment, next);
    if (direct || domain.type === 'L' && isFvJunction(prior, next)) {
      const linkerLength = direct ? 0 : length;
      const direction = (direct ? domain.type : prior?.domain.type) === 'VH' ? 'VH-VL' : 'VL-VH';
      const span = direct ? '0 aa linker (direct junction)' : length === null ? 'linker length unresolved'
        : `${length} aa linker (${origin === 'aseq' ? 'supplied' : 'declared length'})`;
      const risk = linkerLength === null ? 'Linker length can affect pairing and oligomerization.' : linkerLength <= 5
        ? 'In the typical diabody or multimer range. Intrachain pairing may be hindered.' : linkerLength <= 11
        ? 'In the monomer–dimer transition range.' : linkerLength < 15 ? 'Review pairing in this intermediate length range.'
        : 'In the common monomeric VH–VL range. VL–VH often needs at least 18–20 aa.';
      add('SCFV-LINKER', `${direction} order with ${span}. ${risk}`, 'https://doi.org/10.1073/pnas.90.14.6444');
    }

    const terminal = index === chain.segments.length - 1;
    if (domain.type === 'CH3' && eu?.evidence && eu.residues.length) {
      const lys = eu.residues.find(site => site.eu === 447 && site.observed === 'K');
      const evidence = `${origin === 'aseq' ? 'supplied sequence' : 'template'} against ${eu.reference.accession}`;
      if (lys && lys.domainPosition === length) {
        const position = Number.isSafeInteger(lys.chainPosition) ? ` at chain residue ${lys.chainPosition}` : '';
        add('FC-K447', `EU K447${position} is ${terminal ? 'at the C terminus and may be processed' : 'internal to the chain'} (${evidence}).`, eu.reference.sourceUrl);
      } else if (terminal && eu.evidence.deletions.some(site => site.eu === 447 && site.reference === 'K')) {
        add('FC-K447', `EU K447 is absent from the supplied C terminus (${evidence}).`, eu.reference.sourceUrl);
      }
    }

    const end: number | null = offset === null || length === null || !Number.isSafeInteger(offset + length) ? null : offset + length;
    if (!sequence || origin === 'unknown' || offset === null || end === null) {
      if (length !== 0) flushMotifs();
    } else {
      const start: number = offset;
      const maps = segment.variableNumbering?.maps;
      const imgt = maps?.find(map => map.scheme === 'IMGT');
      const variable = imgt ?? maps?.find(map => map.scheme === 'Kabat');
      const projected = variable && domain.split !== undefined ? { ...variable, residues: variable.residues.map(site => ({
        ...site, domainPosition: (site.chainPosition ?? start) - start,
      })) } : variable;
      const regions = projected ? variableRegionsForScheme(domain.type, sequence.length, projected) : undefined;
      const numberedVariable = new Map(variable?.residues.map(site => [site.chainPosition, site]));
      const numberedConstant = new Map(eu?.residues.map(site => [site.chainPosition, site]));
      const variablePair = imgt ? [23, 104] : domain.type === 'VL' ? [23, 88] : [22, 92];
      const canonicalVariable = variablePair.map(position => variable?.residues.find(site => site.position === position && !site.insertion));
      const canonicalConstant = constantPairs[domain.type]?.map(position => eu?.residues.find(site => site.eu === position)
        ?? (eu?.evidence?.deletions.some(site => site.eu === position) ? { observed: '', chainPosition: null } : undefined));
      const isolated = new Set<number>();
      for (const pair of [canonicalVariable, canonicalConstant]) {
        if (pair?.every(site => site && (site.observed === '' || aminoAcid.test(site.observed))) && pair.filter(site => site?.observed === 'C').length === 1) {
          const position = pair.find(site => site?.observed === 'C')?.chainPosition;
          if (position != null) isolated.add(position);
        }
      }
      for (let i = 0; i < sequence.length; i++) {
        const aa = sequence[i]!;
        if (!aminoAcid.test(aa)) {
          flushMotifs();
          continue;
        }
        const position = start + i + 1;
        const regionName = regions?.[i] ?? segment.regions.find(region => i >= region.start && i < region.end)?.name;
        const region = regionName ? regionName.startsWith('CDR') ? ' [CDR]' : ' [FR]' : constantKinds.has(domain.type) ? ' [Constant]' : '';
        const v = numberedVariable.get(position);
        const c = numberedConstant.get(position);
        const label = `${domain.type}${v ? ` ${variable!.scheme} ${v.position}${v.insertion.trim()}` : c ? ` ${eu!.coordinateSystem ?? 'EU'} ${c.position}` : ''}`;
        if (aa === 'C' && !annotatedCys?.has(position) && (isolated.has(position) || domain.type === 'L'
          || v && (v.insertion.trim() || !variablePair.includes(v.position)) || c && c.reference !== 'C')) {
          record('EXTRA-CYS', `${position} (${label})${region}${isolated.has(position) ? ' (isolated canonical Cys)' : ''}`);
        }
        if (/^[MW]$/.test(aa) && (region === ' [CDR]' || aa === 'M' &&
          (domain.type === 'CH2' && c?.eu === 252 || domain.type === 'CH3' && c?.eu === 428))) {
          record('OXIDATION', `${aa}${position} (${label})${region}`);
        }
        window.push({ aa, position, segment, region });
        if (window.length === 4) {
          scanMotifs();
          window.shift();
        }
      }
    }
    offset = end;
  }
  flushMotifs();
  for (const [code, { count, examples }] of motifs) {
    const { message, sourceUrl } = motifRules[code] as { message: string; sourceUrl?: string };
    const remaining = count - examples.length;
    add(code, `${message}${['ASN-MOTIF', 'ASP-MOTIF', 'ASP-PRO', 'N-SEQUON'].includes(code) ? ' in supplied sequence or at its junctions' : ''}. ${examples.join(', ')}${remaining ? ` and ${remaining} more` : ''}.`, sourceUrl);
  }
  return notes;
}
