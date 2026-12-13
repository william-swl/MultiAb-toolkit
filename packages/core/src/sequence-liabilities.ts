import { englishReviewText } from './engineering-review-text.js';
import type { EngineeringReviewText } from './engineering-review-text.js';
import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import type { AbmlDomain } from './abml-model.js';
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
  'N-SEQUON': { key: 'reviewMotifN', message: 'Potential N-linked glycosylation sequons', sourceUrl: 'https://doi.org/10.1021/bi972217k' },
  'FC-N297-GLYCAN': { key: 'reviewMotifN297', message: 'Conserved Fc glycosylation sequon (informational)', sourceUrl: 'https://doi.org/10.3389/fimmu.2014.00520' },
  'ASN-MOTIF': { key: 'reviewMotifAsn', message: 'Asn deamidation motifs for review', sourceUrl: 'https://doi.org/10.1371/journal.pone.0100736' },
  'ASP-MOTIF': { key: 'reviewMotifAsp', message: 'Asp isomerization motifs for review', sourceUrl: 'https://doi.org/10.1371/journal.pone.0100736' },
  'ASP-PRO': { key: 'reviewMotifAspPro', message: 'Asp-Pro motifs for acid cleavage review' },
  'EXTRA-CYS': { key: 'reviewMotifCys', message: 'Noncanonical or isolated Cys with connectivity unresolved' },
  'VHH-CYS-CANDIDATE': { key: 'reviewMotifVhhCys', message: 'Possible noncanonical VHH intradomain disulfide (informational)' },
  OXIDATION: { key: 'reviewMotifOxidation', message: 'Met/Trp oxidation sites for review', sourceUrl: 'https://doi.org/10.1021/mp9001872' },
} as const satisfies Record<string, { key: string; message: string; sourceUrl?: string }>;

const constantPairs: Partial<Record<string, readonly [number, number]>> = {
  CH1: [144, 200], CH2: [261, 321], CH3: [367, 425], CL: [134, 194],
};
const igg3HingeCysMotif = /ELKTPLGDTTHTCPRCP|EPKSCDTPPPCPRCP/g;
const constantKinds = new Set(['CH1', 'CH2', 'CH3', 'CH4', 'CL', 'H']);
type MotifCode = keyof typeof motifRules;
type Residue = { aa: string; position: number; relative: boolean; segment: ChainSequenceSegment; region: string; reference: string | undefined; eu: number | undefined };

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

/** Adjacent VH/VL that declared pairing partners belong to one Fv only when they point at each other. */
export function isSameFv(left: Pick<AbmlDomain, 'id' | 'partners'>, right: Pick<AbmlDomain, 'id' | 'partners'>): boolean {
  if (!left.partners.length || !right.partners.length) return true;
  return left.id !== undefined && right.partners.includes(left.id) || right.id !== undefined && left.partners.includes(right.id);
}

function isFvJunction(left?: ChainSequenceSegment, right?: ChainSequenceSegment): boolean {
  return left !== undefined && right !== undefined && left.domain.split === undefined && right.domain.split === undefined &&
    (left.domain.type === 'VH' && right.domain.type === 'VL' || left.domain.type === 'VL' && right.domain.type === 'VH')
    && isSameFv(left.domain, right.domain);
}

/** Screen known residues in physical chain order, including supplied/template junctions. */
export function reviewChainLiabilities(chain: ChainSequence, annotatedCys: ReadonlySet<number> | undefined, text: EngineeringReviewText = englishReviewText): EngineeringReview[] {
  const chainNumber = chain.chainIndex + 1;
  const notes: EngineeringReview[] = [];
  function add(code: string, message: string, sourceUrl?: string): void {
    notes.push({ code, chains: [chainNumber], message: text('reviewChainLead', "Chain {{0}}. {{1}}", chainNumber, message), ...(sourceUrl ? { sourceUrl } : {}) });
  }

  const [first, second] = chain.segments;
  const nTerminal = first?.origin === 'aseq' ? first.sequence?.[0] : undefined;
  if (nTerminal === 'Q' || nTerminal === 'E') {
    add('N-TERMINUS', text('reviewNTerminal', "Supplied N-terminal {{0}} at residue 1 is a candidate for pyroglutamate formation.", nTerminal));
  }
  if (first?.domain.type === 'X' && first.origin === 'aseq' && first.sequence && second?.origin === 'aseq'
    && ['VH', 'VL', 'VHH'].includes(second.domain.type)) {
    const mature = second.sequence?.[0];
    if (mature === 'Q' || mature === 'E') {
      add('N-TERMINUS', text('reviewNTerminalMature', "If the leading segment is a signal peptide, mature N-terminal {{0}} at supplied residue {{1}} may form pyroglutamate.", mature, first.sequence.length + 1));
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
      return text('reviewJunctionRange', "segment {{0}} residue {{1}} to segment {{2}} residue {{3}} (junction){{4}}", first.segment.domainIndex + 1, first.position, last.segment.domainIndex + 1, last.position, first.region);
    }
    const prefix = first.relative ? text('reviewRelativeResidues', "{{0}}({{1}}) residues ", first.segment.domain.type, first.segment.domain.id ?? text('reviewSegment', "segment {{0}}", first.segment.domainIndex + 1)) : '';
    return text('reviewResidueRange', "{{0}}{{1}}-{{2}} ({{3}}){{4}}", prefix, first.position, last.position, first.segment === last.segment ? first.segment.domain.type : text('reviewJunction', 'junction'), first.region);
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
      if (!fcN297 && (/^N[GST]$/.test(pair) || moderateAsn)) record('ASN-MOTIF', `${example}${moderateAsn ? text('reviewModerate', ' (moderate motif)') : ''}`);
      if (/^D[GST]$/.test(pair) || moderateAsp) record('ASP-MOTIF', `${example}${moderateAsp ? text('reviewModerate', ' (moderate motif)') : ''}`);
    }
    const conservedDeamidation = suppliedPair && conservedConstant && pair === 'NG' && !fcN297
      && (first.segment.domain.type === 'CH3' && first.eu === 384 || first.segment.domain.type === 'CH2' && first.eu === 315);
    if (conservedDeamidation) record('ASN-MOTIF', `${pair} ${location(first, second)}${text('reviewConservedHotspot', ' (conserved Fc hotspot)')}`);
    if (suppliedPair && pair === 'DP') record('ASP-PRO', `${pair} ${location(first, second)}`);
    if (sequon) {
      const example = `${pair}${third.aa} ${location(first, third)}${fourth?.aa === 'P' ? text('reviewFollowingPro', ' (following Pro reduces glycosylation likelihood)') : ''}`;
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
      const span = direct ? text('reviewLinkerDirect', '0 aa linker (direct junction)') : length === null ? text('reviewLinkerUnknown', 'linker length unresolved')
        : text('reviewLinkerLength', "{{0}} aa linker ({{1}})", length, origin === 'aseq' ? text('reviewSupplied', 'supplied') : text('reviewDeclaredLength', 'declared length'));
      const risk = linkerLength === null ? text('reviewLinkerPairing', 'Linker length can affect pairing and oligomerization.') : linkerLength <= 5
        ? text('reviewLinkerMultimer', 'In the typical diabody or multimer range. Intrachain pairing may be hindered.') : linkerLength <= 11
        ? text('reviewLinkerTransition', 'In the monomer–dimer transition range.') : linkerLength < 15 ? text('reviewLinkerIntermediate', 'Review pairing in this intermediate length range.')
        : text('reviewLinkerMonomer', 'In the common monomeric VH–VL range. VL–VH often needs at least 18–20 aa.');
      add('SCFV-LINKER', text('reviewLinker', "{{0}} order with {{1}}. {{2}}", direction, span, risk), 'https://doi.org/10.1073/pnas.90.14.6444');
    }

    const terminal = index === chain.segments.length - 1;
    if (domain.type === 'CH3' && eu?.evidence && eu.residues.length) {
      const lys = eu.residues.find(site => site.eu === 447 && site.observed === 'K');
      const evidence = text('reviewEvidence', "{{0}} against {{1}}", origin === 'aseq' ? text('reviewSuppliedSequence', 'supplied sequence') : text('reviewTemplate', 'template'), eu.reference.accession);
      if (lys && lys.domainPosition === length) {
        const position = Number.isSafeInteger(lys.chainPosition) ? text('reviewAtChainResidue', " at chain residue {{0}}", lys.chainPosition!) : '';
        add('FC-K447', text('reviewK447', "EU K447{{0}} is {{1}} ({{2}}).", position, terminal ? text('reviewK447Terminal', 'at the C terminus and may be processed') : text('reviewK447Internal', 'internal to the chain'), evidence), eu.reference.sourceUrl);
      } else if (terminal && eu.evidence.deletions.some(site => site.eu === 447 && site.reference === 'K')) {
        add('FC-K447', text('reviewK447Absent', "EU K447 is absent from the supplied C terminus ({{0}}).", evidence), eu.reference.sourceUrl);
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
      const cysLocation = (local: number): string => start === null ? text('reviewSegmentResidue', "segment {{0}} residue {{1}}", index + 1, local) : `${start + local}`;
      if (domain.type === 'CH4' && origin === 'aseq' && domain.split === undefined && ![...sequence].some(aa => !aminoAcid.test(aa))) {
        const cysteines = [...sequence].filter(aa => aa === 'C').length;
        // Every Ig constant domain folds around a conserved intradomain Cys pair (IMGT 23/104).
        if (cysteines < 2) add('CH4-DISULFIDE', text('reviewCh4Disulfide', "CH4 has {{0}} Cys. The conserved intradomain disulfide (IMGT 23/104) needs two. Check for truncation or a Cys substitution.", cysteines));
      }
      const isolated = new Set<number>();
      for (const pair of [canonicalVariable, canonicalConstant]) {
        if (pair?.every(site => site && (site.observed === '' || aminoAcid.test(site.observed))) && pair.filter(site => site?.observed === 'C').length === 1) {
          const position = pair.find(site => site?.observed === 'C')?.domainPosition;
          if (position != null) isolated.add(position);
        }
      }
      const knownCys = new Set<number>();
      if (domain.type === 'H' && domain.split === undefined) {
        // IgG3 hinge repeats (…CPRCP-EPKSCDTPPPCPRCP…) carry legitimate interchain cysteines.
        for (const match of sequence.matchAll(igg3HingeCysMotif)) {
          for (let offset = 0; offset < match[0].length; offset++) if (match[0][offset] === 'C') knownCys.add(match.index + offset + 1);
        }
      }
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
          for (const { local } of extra) knownCys.add(local);
          const locations = extra.map(({ local }) => cysLocation(local)).join(', ');
          record('VHH-CYS-CANDIDATE', `${start === null ? '' : text('reviewChainResidues', 'chain residues ')}${locations} (VHH IMGT)`);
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
        const region = regionName ? regionName.startsWith('CDR') ? ' [CDR]' : ' [FR]' : constantKinds.has(domain.type) ? text('reviewConstantRegion', ' [Constant]') : '';
        const v = numberedVariable.get(local);
        const c = numberedConstant.get(local);
        const label = `${domain.type}${v ? ` ${variable!.scheme} ${v.position}${v.insertion.trim()}` : c ? ` ${eu!.coordinateSystem ?? 'EU'} ${c.position}` : ''}`;
        const interchain = domain.type === 'H' && (c?.eu === 220 || c?.eu === 226 || c?.eu === 229
          || c?.eu === 219 && eu?.reference.accession === 'P01859')
          || domain.type === 'CH1' && (c?.eu === 131 || c?.eu === 220) || domain.type === 'CL' && c?.position === '214';
        const unnumbered = origin === 'aseq' && !v && !c;
        if (aa === 'C' && !hasAnnotatedCys(local) && !knownCys.has(local)
          && (isolated.has(local) || domain.type === 'L' || unnumbered || origin === 'aseq' && interchain
            || v && (v.insertion.trim() || !variablePair.includes(v.position)) || c && c.reference !== 'C')) {
          const detail = isolated.has(local) ? text('reviewIsolatedCys', ' (isolated canonical Cys)') : interchain ? text('reviewInterchainCys', ' (unresolved interchain Cys)') : '';
          record('EXTRA-CYS', `${cysLocation(local)} (${label})${region}${detail}`);
        }
        const position = (start ?? 0) + local;
        if (/^[MW]$/.test(aa) && (region === ' [CDR]' || aa === 'M' &&
          (domain.type === 'CH2' && c?.eu === 252 || domain.type === 'CH3' && c?.eu === 428))) {
          record('OXIDATION', `${aa}${cysLocation(local)} (${label})${region}`);
        }
        window.push({ aa, position, relative: start === null, segment, region, reference: c?.reference, eu: c?.eu });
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
    const { key, message, sourceUrl } = motifRules[code] as { key: string; message: string; sourceUrl?: string };
    const remaining = count - examples.length;
    add(code, text('reviewMotifSummary', "{{0}}{{1}}. {{2}}{{3}}.", text(key, message), ['ASN-MOTIF', 'ASP-MOTIF', 'ASP-PRO', 'N-SEQUON'].includes(code) ? text('reviewMotifSupplied', ' in supplied sequence or at its junctions') : '', examples.join(', '), remaining ? text('reviewMotifMore', " and {{0}} more", remaining) : ''), sourceUrl);
  }
  return notes;
}
