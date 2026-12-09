import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import { constantReferenceSite } from './constant-numbering.js';
import { variableRegionsForScheme } from './variable-numbering.js';

export interface EngineeringReview {
  readonly code: string;
  /** One-based chain numbers in AbML order. */
  readonly chains: readonly number[];
  readonly message: string;
  readonly sourceUrl?: string;
}

const aminoAcid = /^[ACDEFGHIKLMNPQRSTVWY]$/;
const sequonPattern = /^N[ACDEFGHIKLMNQRSTVWY][ST]$/;
const motifRules = {
  'N-SEQUON': { message: 'Potential N-linked glycosylation sequons', sourceUrl: 'https://doi.org/10.1021/bi972217k' },
  'FC-N297-GLYCAN': { message: 'Conserved Fc glycosylation sequon (informational)', sourceUrl: 'https://doi.org/10.3389/fimmu.2014.00520' },
  'ASN-MOTIF': { message: 'Asn deamidation motifs for review', sourceUrl: 'https://doi.org/10.1371/journal.pone.0100736' },
  'ASP-MOTIF': { message: 'Asp isomerization motifs for review', sourceUrl: 'https://doi.org/10.1371/journal.pone.0100736' },
  'ASP-PRO': { message: 'Asp-Pro motifs for acid cleavage review' },
  'EXTRA-CYS': { message: 'Noncanonical or isolated Cys with connectivity unresolved' },
  'VHH-CYS-CANDIDATE': { message: 'Possible noncanonical VHH intradomain disulfide (informational)' },
  OXIDATION: { message: 'Met/Trp oxidation sites for review', sourceUrl: 'https://doi.org/10.1021/mp9001872' },
} as const satisfies Record<string, { message: string; sourceUrl?: string }>;

const constantPairs: Partial<Record<string, readonly [number, number]>> = {
  CH1: [144, 200], CH2: [261, 321], CH3: [367, 425], CL: [134, 194],
};
const constantKinds = new Set(['CH1', 'CH2', 'CH3', 'CH4', 'CL', 'H']);
type MotifCode = keyof typeof motifRules;
type Residue = { aa: string; position: number; relative: boolean; segment: ChainSequenceSegment; region: string; reference: string | undefined };

export function fcN297Site(segment: ChainSequenceSegment): {
  readonly position: number; readonly present: boolean;
} | undefined {
  const { domain, eu, sequence } = segment;
  if (domain.type !== 'CH2' || domain.split !== undefined || !eu || !sequence
    || constantReferenceSite(eu.reference.accession, 'CH2', 297)?.reference !== 'N') return undefined;
  const index = eu.residues.find(site => site.eu === 297 && site.reference === 'N')?.domainPosition;
  if (index === undefined) return undefined;
  const motif = sequence.slice(index - 1, index + 2);
  if (motif.length !== 3 || [...motif].some(residue => !aminoAcid.test(residue))) return undefined;
  return { position: index, present: sequonPattern.test(motif) };
}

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

  const [first, second] = chain.segments;
  const nTerminal = first?.origin === 'aseq' ? first.sequence?.[0] : undefined;
  if (nTerminal === 'Q' || nTerminal === 'E') {
    add('N-TERMINUS', `Supplied N-terminal ${nTerminal} at residue 1 is a candidate for pyroglutamate formation.`);
  }
  if (first?.domain.type === 'X' && first.origin === 'aseq' && first.sequence && second?.origin === 'aseq'
    && ['VH', 'VL', 'VHH'].includes(second.domain.type)) {
    const mature = second.sequence?.[0];
    if (mature === 'Q' || mature === 'E') {
      add('N-TERMINUS', `If the leading segment is a signal peptide, mature N-terminal ${mature} at supplied residue ${first.sequence.length + 1} may form pyroglutamate.`);
    }
  }

  const motifs = new Map<MotifCode, { count: number; examples: string[] }>();
  function record(code: MotifCode, example: string): void {
    let hits = motifs.get(code);
    if (!hits) motifs.set(code, hits = { count: 0, examples: [] });
    hits.count++;
    if (hits.examples.length < 20) hits.examples.push(example);
  }
  function location(first: Residue, last: Residue): string {
    if (first.relative && first.segment !== last.segment) {
      return `segment ${first.segment.domainIndex + 1} residue ${first.position} to segment ${last.segment.domainIndex + 1} residue ${last.position} (junction)${first.region}`;
    }
    const prefix = first.relative ? `${first.segment.domain.type}(${first.segment.domain.id ?? `segment ${first.segment.domainIndex + 1}`}) residues ` : '';
    return `${prefix}${first.position}-${last.position} (${first.segment === last.segment ? first.segment.domain.type : 'junction'})${first.region}`;
  }

  const window: Residue[] = [];
  const fcSites = new Map(chain.segments.map(segment => [segment, fcN297Site(segment)]));
  function scanMotifs(): void {
    const [first, second, third, fourth] = window;
    if (!first || !second) return;
    const pair = first.aa + second.aa;
    const sequon = third !== undefined && sequonPattern.test(pair + third.aa);
    const n297 = fcSites.get(first.segment);
    const fcN297 = sequon && first.segment === third.segment && first.segment.domain.type === 'CH2'
      && n297?.present && first.segment.eu?.residues.some(site => site.domainPosition === n297.position
        && (first.relative ? site.domainPosition : site.chainPosition) === first.position);
    const suppliedPair = first.segment.origin === 'aseq' || second.segment.origin === 'aseq';
    const conservedConstant = first.segment === second.segment && constantKinds.has(first.segment.domain.type)
      && first.reference === first.aa && second.reference === second.aa;
    if (suppliedPair && !conservedConstant) {
      const exposedRegion = first.region === ' [CDR]' || first.segment.domain.type === 'L';
      const moderateAsn = exposedRegion && /^N[HN]$/.test(pair);
      const moderateAsp = exposedRegion && /^D[DH]$/.test(pair);
      const example = `${pair} ${location(first, second)}`;
      if (!fcN297 && (/^N[GST]$/.test(pair) || moderateAsn)) record('ASN-MOTIF', `${example}${moderateAsn ? ' (moderate motif)' : ''}`);
      if (/^D[GST]$/.test(pair) || moderateAsp) record('ASP-MOTIF', `${example}${moderateAsp ? ' (moderate motif)' : ''}`);
    }
    if (suppliedPair && pair === 'DP') record('ASP-PRO', `${pair} ${location(first, second)}`);
    if (sequon) {
      const example = `${pair}${third.aa} ${location(first, third)}${fourth?.aa === 'P' ? ' (following Pro reduces glycosylation likelihood)' : ''}`;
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
    const start = end === null ? null : offset;
    if (!sequence || origin === 'unknown') {
      if (length !== 0) flushMotifs();
    } else {

      const maps = segment.variableNumbering?.maps;
      const imgt = maps?.find(map => map.scheme === 'IMGT');
      const variable = imgt ?? maps?.find(map => map.scheme === 'Kabat');
      const split = domain.split;
      const partStart = split === undefined ? 0 : chain.segments.reduce((total, part) => total +
        (part.domain.id === domain.id && part.domain.split !== undefined && part.domain.split < split ? part.length ?? 0 : 0), 0);
      const projected = variable && split !== undefined ? { ...variable, residues: variable.residues.map(site => ({
        ...site, domainPosition: site.domainPosition - partStart,
      })) } : variable;
      const regions = projected ? variableRegionsForScheme(domain.type, sequence.length, projected) : undefined;
      const numberedVariable = new Map(projected?.residues.map(site => [site.domainPosition, site]));
      const numberedConstant = new Map(eu?.residues.map(site => [site.domainPosition, site]));
      const variablePair = imgt ? [23, 104] : domain.type === 'VL' ? [23, 88] : [22, 92];
      const canonicalVariable = variablePair.map(position => projected?.residues.find(site => site.position === position && !site.insertion.trim()));
      const canonicalConstant = constantPairs[domain.type]?.map(position => eu?.residues.find(site => site.eu === position)
        ?? (eu?.evidence?.deletions.some(site => site.eu === position) ? { observed: '', domainPosition: null } : undefined));
      const hasAnnotatedCys = (local: number): boolean => start !== null && annotatedCys?.has(start + local) === true;
      const cysLocation = (local: number): string => start === null ? `segment ${index + 1} residue ${local}` : `${start + local}`;
      const isolated = new Set<number>();
      for (const pair of [canonicalVariable, canonicalConstant]) {
        if (pair?.every(site => site && (site.observed === '' || aminoAcid.test(site.observed))) && pair.filter(site => site?.observed === 'C').length === 1) {
          const position = pair.find(site => site?.observed === 'C')?.domainPosition;
          if (position != null) isolated.add(position);
        }
      }
      const candidateVhhCys = new Set<number>();
      if (domain.type === 'VHH' && imgt && domain.split === undefined) {
        const extra = [...sequence].flatMap((aa, index) => {
          const local = index + 1;
          const site = numberedVariable.get(local);
          return aa === 'C' && !hasAnnotatedCys(local) &&
            (!site || site.insertion.trim() || !variablePair.includes(site.position)) ? [{ local, site }] : [];
        });
        const early = extra.filter(({ site }) => site && site.position >= 27 && site.position <= 65);
        const late = extra.filter(({ site }) => site && site.position >= 105 && site.position <= 117);
        if (early.length > 0 && early.length === late.length && extra.length === early.length + late.length) {
          for (const { local } of extra) candidateVhhCys.add(local);
          const locations = extra.map(({ local }) => cysLocation(local)).join(', ');
          record('VHH-CYS-CANDIDATE', `${start === null ? '' : 'chain residues '}${locations} (VHH IMGT)`);
        }
      }
      for (let i = 0; i < sequence.length; i++) {
        const aa = sequence[i]!;
        if (!aminoAcid.test(aa)) {
          flushMotifs();
          continue;
        }
        const local = i + 1;
        const regionName = regions?.[i] ?? segment.regions.find(region => i >= region.start && i < region.end)?.name;
        const region = regionName ? regionName.startsWith('CDR') ? ' [CDR]' : ' [FR]' : constantKinds.has(domain.type) ? ' [Constant]' : '';
        const v = numberedVariable.get(local);
        const c = numberedConstant.get(local);
        const label = `${domain.type}${v ? ` ${variable!.scheme} ${v.position}${v.insertion.trim()}` : c ? ` ${eu!.coordinateSystem ?? 'EU'} ${c.position}` : ''}`;
        const interchain = domain.type === 'H' && (c?.eu === 220 || c?.eu === 226 || c?.eu === 229
          || c?.eu === 219 && eu?.reference.accession === 'P01859')
          || domain.type === 'CH1' && (c?.eu === 131 || c?.eu === 220) || domain.type === 'CL' && c?.position === '214';
        const unnumbered = origin === 'aseq' && !v && !c;
        if (aa === 'C' && !hasAnnotatedCys(local) && !candidateVhhCys.has(local)
          && (isolated.has(local) || domain.type === 'L' || unnumbered || origin === 'aseq' && interchain
            || v && (v.insertion.trim() || !variablePair.includes(v.position)) || c && c.reference !== 'C')) {
          const detail = isolated.has(local) ? ' (isolated canonical Cys)' : interchain ? ' (unresolved interchain Cys)' : '';
          record('EXTRA-CYS', `${cysLocation(local)} (${label})${region}${detail}`);
        }
        const position = (start ?? 0) + local;
        if (/^[MW]$/.test(aa) && (region === ' [CDR]' || aa === 'M' &&
          (domain.type === 'CH2' && c?.eu === 252 || domain.type === 'CH3' && c?.eu === 428))) {
          record('OXIDATION', `${aa}${cysLocation(local)} (${label})${region}`);
        }
        window.push({ aa, position, relative: start === null, segment, region, reference: c?.reference });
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
