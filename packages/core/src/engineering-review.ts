import { englishReviewText } from './engineering-review-text.js';
import type { EngineeringReviewText } from './engineering-review-text.js';
import { ABML_PRESETS, hasAbmlPreset } from './abml-presets.js';
import type { AbmlMolecule } from './abml-model.js';
import { conservedCysteinePositions, assembleChains, getDomainLightType, getDomainSubclass } from './chain-sequences.js';
import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import { constantReferenceSite } from './constant-numbering.js';
import { crossMabDetails, diagramCrossMabArms, residueDisulfideDetails } from './crossmab.js';
import type { StructureAnnotations } from './crossmab.js';
import { fcN297Site } from './fc-sequence.js';
import { reviewDsFv } from './dsfv-review.js';
import { fcHingeGuardrails, findFcUnits } from './fc-engineering.js';
import { hasFcPresetEdit } from './fc-sequence.js';
import { adjacentFcSite, declaresSeed, dhsSites, fcMechanisms, pairingPlatforms, fcRules, newFcPairs } from './fc-preset-rules.js';
import { isNonIggConstant, isImportOnly } from './sequence-metadata.js';

export interface EngineeringReview {
  readonly severity?: 'info' | 'warning';
  readonly code: string;
  /** One-based chain numbers in AbML order. */
  readonly chains: readonly number[];
  readonly message: string;
  readonly sourceUrl?: string;
}

function reviewConstantDomains(chain: ChainSequence, text: EngineeringReviewText): EngineeringReview[] {
  const chainNumber = chain.chainIndex + 1;
  const notes: EngineeringReview[] = [];
  function add(code: string, message: string, sourceUrl?: string): void {
    notes.push({ code, chains: [chainNumber], message: text('reviewChainLead', "Chain {{0}}. {{1}}", chainNumber, message), ...(sourceUrl ? { sourceUrl } : {}) });
  }
  for (const [index, segment] of chain.segments.entries()) {
    const { domain, origin, sequence, length, eu } = segment;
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
    if (sequence && domain.type === 'CH4' && origin === 'aseq' && domain.split === undefined && /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(sequence)) {
      const cysteines = [...sequence].filter(aa => aa === 'C').length;
      // Every Ig constant domain folds around a conserved intradomain Cys pair (IMGT 23/104).
      if (cysteines < 2) add('CH4-DISULFIDE', text('reviewCh4Disulfide', "CH4 has {{0}} Cys. The conserved intradomain disulfide (IMGT 23/104) needs two. Check for truncation or a Cys substitution.", cysteines));
    }
  }
  return notes;
}

export function formatEngineeringReview({ code, message, sourceUrl }: EngineeringReview): string {
  return `[${code}] ${message}${sourceUrl ? ` ${sourceUrl}` : ''}`;
}

/** Merge only equivalent single-chain findings, never different residue coordinates or sources. */
export function groupEngineeringReviews(reviews: readonly EngineeringReview[]): EngineeringReview[] {
  const groups = new Map<string, EngineeringReview>();
  for (const review of reviews) {
    const { code, severity, sourceUrl, message, chains } = review;
    const prefix = /^(Chain |链\s*)(\d+)(?:[.:。：·]\s*|\s+)/.exec(message);
    if (chains.length !== 1 || !prefix || Number(prefix[2]) !== chains[0]) {
      groups.set(String(groups.size), review);
      continue;
    }
    const body = message.slice(prefix[0].length);
    const key = JSON.stringify([code, severity, sourceUrl, prefix[1], body]);
    const prior = groups.get(key);
    if (!prior) groups.set(key, review);
    else {
      const numbers = [...new Set([...prior.chains, ...chains])].sort((a, b) => a - b);
      const lead = prefix[1]?.startsWith('链') ? '链 ' + numbers.join('、') : 'Chains ' + numbers.join(', ');
      groups.set(key, { ...prior, chains: numbers, message: numbers.length === 1 ? message : lead + ' · ' + body });
    }
  }
  return [...groups.values()].sort((a, b) => Number(b.severity === 'warning') - Number(a.severity === 'warning'));
}

const referenceUrls = {
  proteinA: 'https://doi.org/10.1002/btpr.2622',
  proteinL: 'https://doi.org/10.1016/S0021-9258%2818%2945867-X',
  enhancedKiH: 'https://doi.org/10.1038/nbt0798-677',
  subclasses: 'https://doi.org/10.3389/fimmu.2014.00520',
  YTE: 'https://doi.org/10.1074/jbc.M604292200',
  LS: 'https://doi.org/10.1038/nbt.1601',
  IHH: 'https://doi.org/10.1002/%28SICI%291521-4141%28199909%2929%3A09%3C2819%3A%3AAID-IMMU2819%3E3.0.CO%3B2-6',
  crossMab: 'https://doi.org/10.1073/pnas.1019002108',
};

const rfPreset = ABML_PRESETS.find(preset => preset.id === 'RF')!;
function evidence(segment: ChainSequenceSegment, text: EngineeringReviewText): string {
  return text('reviewEvidence', "{{0}} against {{1}}", segment.origin === 'aseq' ? segment.source : text('reviewTemplate', 'template'), segment.eu?.reference.accession ?? text('reviewSelectedReference', 'the selected reference'));
}

function euResidue(segment: ChainSequenceSegment, position: number): string | undefined {
  return segment.eu?.residues.find(site => site.eu === position)?.observed;
}

type LocatedSegment = { segment: ChainSequenceSegment; chain: number };

function vh3Review(sites: LocatedSegment[], text: EngineeringReviewText): EngineeringReview[] {
  const cautions: EngineeringReview[] = [];
  for (const { chain, segment } of sites) {
    const gene = segment.germline?.v_gene;
    if (gene && /^IGHV3(?!\d)/i.test(gene)) cautions.push({ code: 'PROTEIN-A', chains: [chain], sourceUrl: referenceUrls.proteinA,
      message: text('reviewProteinAGermlineVh3', "Chain {{0}} {{1}} germline {{2}} (VH3) may contribute variable-domain Protein A binding. This affects RF-based separation strategies.", chain, segment.domain.type, gene) });
  }
  return cautions;
}

function proteinAReview(ch3: readonly LocatedSegment[], scopes: readonly LocatedSegment[][], vhs: readonly LocatedSegment[],
  vhhs: readonly LocatedSegment[], ihh: readonly LocatedSegment[], text: EngineeringReviewText): EngineeringReview[] {
  const rf = ch3.filter(site => euResidue(site.segment, 435) === 'R' && euResidue(site.segment, 436) === 'F');
  const unverified = ch3.filter(({ segment }) => hasAbmlPreset(segment.domain, rfPreset)
    && !rf.some(site => site.segment === segment));
  const cautions: EngineeringReview[] = unverified.map(({ chain }) => ({ code: 'RF-UNVERIFIED', chains: [chain],
    message: text('reviewRfUnverified', "Chain {{0}} has an RF annotation. EU H435R/Y436F has not been verified for this CH3 sequence.", chain) }));
  if (vhhs.length || ihh.length) {
    const variable = vhhs.length ? text('reviewProteinAVhh', "VHH on {{0}} may contribute to Protein A binding depending on its family and the ligand.", chainList(vhhs, text)) : '';
    const fc = ihh.length ? text('reviewProteinAIhh', "IHH-AAA on {{0}} disrupts Fc Protein A binding. Assess the other Fc chain and any variable-domain binding independently.", chainList(ihh, text)) : '';
    cautions.push({ code: 'PROTEIN-A', chains: chainNumbers([...ihh, ...vhhs]), message: [fc, variable].filter(Boolean).join(' '),
      sourceUrl: referenceUrls.proteinA });
  }
  for (const location of ch3) {
    const { chain, segment } = location;
    const site = segment.eu?.residues.find(site => site.eu === 435 && site.reference === 'H' && /^[RAQE]$/.test(site.observed));
    if (!rf.includes(location) && !ihh.includes(location) && !segment.eu?.evidence?.alternate_reference && site) {
      cautions.push({ code: 'PROTEIN-A', chains: [chain], sourceUrl: referenceUrls.proteinA,
        message: text('reviewProteinAH435', "Chain {{0}} has Fc EU H435{{1}} ({{2}}). Protein A binding by this Fc chain may be reduced.", chain, site.observed, evidence(segment, text)) });
    }
  }
  if (!rf.length) return cautions;
  const other = ch3.filter(site => !rf.includes(site) && rf.some(rfSite => rfSite.chain !== site.chain));
  const native = other.filter(({ segment }) => euResidue(segment, 435) === 'H' && euResidue(segment, 436) === 'Y');
  const knownWeak = other.filter(site => ihh.includes(site));
  const chains = chainNumbers([...rf, ...other, ...vhs, ...vhhs]);
  const describe = ({ chain, segment }: LocatedSegment): string => text('reviewChainEvidence', "chain {{0}} ({{1}})", chain, evidence(segment, text));
  const components = [
    text('reviewRfSites', "RF at Fc EU 435/436 on {{0}}.", rf.map(describe).join(', ')),
    scopes.some(scope => scope.length === 2 && scope[0]?.chain !== scope[1]?.chain && scope.every(site => rf.includes(site)))
      ? text('reviewRfBoth', 'Neither Fc chain retains the native Protein A binding sites. Fc-mediated binding is expected to be lost.') : '',
    native.length ? text('reviewRfNative', "H435/Y436 on {{0}} may retain Fc binding.", native.map(describe).join(', ')) : '',
    knownWeak.length ? text('reviewRfWeak', "Fc Protein A binding is expected to be weak or lost on {{0}}.", knownWeak.map(describe).join(', ')) : '',
    rf.some(site => !ch3.some(candidate => candidate.chain !== site.chain)) || other.length > native.length + knownWeak.length
      ? text('reviewRfOther', 'Protein A contribution from other Fc chains is unresolved.') : '',
    vhhs.length ? text('reviewRfVhh', "VHH on {{0}} may also support variable-domain binding.", chainList(vhhs, text)) : '',
    vhs.length ? text('reviewRfVh', 'Variable-domain contribution from VH regions is unresolved.') : '',
    text('reviewRfWhole', 'Whole-molecule Protein A binding depends on the construct and ligand.'),
  ];
  cautions.push({ code: 'RF-PROTEIN-A', chains, message: components.filter(Boolean).join(' '), sourceUrl: referenceUrls.proteinA });
  return cautions;
}

function proteinLReview({ chain, segment }: LocatedSegment, text: EngineeringReviewText): EngineeringReview {
  const gene = segment.germline?.v_gene ?? '';
  const message = /^IGKV[134](?!\d)/i.test(gene)
    ? text('reviewProteinLGermlineKappa', "Germline {{0}} (V-kappa 1/3/4) is expected to support native Protein L binding.", gene)
    : /^IGKV2(?!\d)|^IGLV/i.test(gene)
    ? text('reviewProteinLGermlineOutside', "Germline {{0}} is outside the V-kappa 1/3/4 families that bind native Protein L.", gene)
    : getDomainLightType(segment.domain) === 'lambda'
    ? text('reviewProteinLLambda', 'V-lambda is outside the reported V-kappa 1/3/4 family pattern for native Protein L.')
    : text('reviewProteinLUnknown', 'Protein L assessment is unresolved. It depends on the VL family and the ligand.');
  return { code: 'PROTEIN-L', chains: [chain], message: text('reviewProteinLChain', "Chain {{0}} VL. {{1}}", chain, message), sourceUrl: referenceUrls.proteinL };
}

function chainNumbers(sites: readonly Pick<LocatedSegment, 'chain'>[]): number[] {
  return [...new Set(sites.map(({ chain }) => chain))].sort((a, b) => a - b);
}

function chainList(sites: readonly LocatedSegment[], text: EngineeringReviewText): string {
  return chainNumbers(sites).map(chain => text('reviewChain', "chain {{0}}", chain)).join(', ');
}

function matches(segment: ChainSequenceSegment, residues: Readonly<Record<number, string>>): boolean {
  return Object.entries(residues).every(([position, alternatives]) => {
    const observed = euResidue(segment, Number(position));
    return observed !== undefined && alternatives.includes(observed);
  });
}

const knob = { 366: 'W' };
const hole = { 366: 'S', 368: 'A', 407: 'V' };
const chargePairs = [
  [{ 356: 'K', 399: 'K' }, { 392: 'D', 409: 'D' }],
  [{ 356: 'K' }, { 439: 'E' }],
] as const;

function fcPairDesign(a: ChainSequenceSegment, b: ChainSequenceSegment): string | undefined {
  if (matches(a, knob) && matches(b, hole) || matches(b, knob) && matches(a, hole)) return 'KiH';
  const charge = chargePairs.findIndex(([positive, negative]) =>
    matches(a, positive) && matches(b, negative) || matches(b, positive) && matches(a, negative));
  return ['DD–KK', 'ART-S3'][charge];
}

function cfaeRole(segment: ChainSequenceSegment): 'IgG1-405' | 'IgG1-409' | 'IgG4-WT' | 'IgG4-double' | undefined {
  const numbering = segment.eu;
  if (!numbering || numbering.evidence?.alternate_reference) return undefined;
  const accession = numbering.reference.accession.replace(/-1$/, '');
  const hasResidue = (eu: number, reference: string, observed: string): boolean => {
    const sites = numbering.residues.filter(site => site.eu === eu);
    return sites.length === 1 && sites[0]!.reference === reference && sites[0]!.observed === observed;
  };
  const f405l = hasResidue(405, 'F', 'L');
  if (accession === 'P01861') {
    const declared = getDomainSubclass(segment.domain);
    if (declared && declared !== 'IgG4') return undefined;
    if (f405l && hasResidue(409, 'R', 'K')) return 'IgG4-double';
    if (hasResidue(405, 'F', 'F') && hasResidue(409, 'R', 'R')) return 'IgG4-WT';
  } else if (!isIgG4(segment) && ['P01857', 'Y14737'].includes(accession)) {
    if (f405l && hasResidue(409, 'K', 'K')) return 'IgG1-405';
    if (hasResidue(405, 'F', 'F') && hasResidue(409, 'K', 'R')) return 'IgG1-409';
  }
  return undefined;
}

function hasComplementaryCfae(a: ChainSequenceSegment, b: ChainSequenceSegment): boolean {
  const roles = [cfaeRole(a), cfaeRole(b)];
  return roles.includes('IgG1-405') && roles.includes('IgG1-409')
    || roles.includes('IgG4-WT') && roles.includes('IgG4-double');
}

function kiHReview(scopes: readonly LocatedSegment[][], ch3: readonly LocatedSegment[],
  bonds: ReturnType<typeof residueDisulfideDetails>, text: EngineeringReviewText): EngineeringReview[] {
  const presets = ABML_PRESETS.filter(preset => preset.id === 'KIH-S354C' || preset.id === 'KIH-Y349C');
  const requested = ch3.filter(({ segment }) => presets.some(preset => hasFcPresetEdit(segment.domain, preset.id)
    || hasAbmlPreset(segment.domain, preset)));
  return scopes.flatMap(scope => {
    const marked = requested.filter(site => scope.includes(site));
    const pairs = scope.flatMap(left => scope.flatMap(right => {
      if (left.chain === right.chain || !matches(left.segment, { 354: 'C' }) || !matches(right.segment, { 349: 'C' })) return [];
      const design = fcPairDesign(left.segment, right.segment) ?? newFcDesignName(left.segment, right.segment);
      if (!design) return [];
      return [{ left, right, design, reverse: design === 'KiH' && matches(left.segment, hole) }];
    }));
    const pair = pairs.length === 1 && marked.every(site => site === pairs[0]!.left || site === pairs[0]!.right) ? pairs[0] : undefined;
    if (!marked.length && !pair) return [];
    let message = text('reviewKihUnresolved', 'The selected KiH disulfide design lacks a uniquely resolved S354C/Y349C pair on distinct chains with complementary KiH or charge designs.');
    if (pair) {
      const endpoint = (site: LocatedSegment, eu: number) => site.segment.eu?.residues.find(row => row.eu === eu)?.chainPosition;
      const left = endpoint(pair.left, 354);
      const right = endpoint(pair.right, 349);
      const supported = bonds.some(bond => bond.bond.evidence !== 'predicted' && (
        bond.leftChain === pair.left.chain - 1 && bond.leftPosition === left && bond.rightChain === pair.right.chain - 1 && bond.rightPosition === right
        || bond.rightChain === pair.left.chain - 1 && bond.rightPosition === left && bond.leftChain === pair.right.chain - 1 && bond.leftPosition === right));
      message = text('reviewKihSites', "Both cysteine sites of the {{0}}{{1}} design are present on distinct chains (EU S354C/Y349C). {{2}}", pair.reverse ? text('reviewKihReverse', 'reverse ') : '', pair.design, supported ? text('reviewKihAnnotated', 'Residue-level connectivity is annotated.') : text('reviewKihUnconfirmed', 'Connectivity is unconfirmed.'));
    }
    return [{ code: 'KIH-DISULFIDE', chains: chainNumbers(pair ? [pair.left, pair.right] : marked), message, sourceUrl: referenceUrls.enhancedKiH }];
  });
}

/** A managed or imported preset whose recorded start residue is not the reference residue the
 * preset is named for: the site was already substituted, so the saved record reads differently. */
function presetStartResidueReview(sites: readonly LocatedSegment[], text: EngineeringReviewText): EngineeringReview[] {
  return sites.flatMap(({ chain, segment }) => {
    const unexpected = segment.changes.flatMap(change => {
      if (change.origin !== 'engineered' || change.presetId === null || change.eu === null) return [];
      const site = fcRules.find(({ id }) => id === change.presetId)?.sites.find(({ eu }) => eu === change.eu);
      return site && site.from !== change.from
        ? [`${change.presetId}: ${change.from}${change.eu}${change.to || 'del'} (${site.from}${change.eu}${change.to || 'del'} expected)`]
        : [];
    });
    return unexpected.length ? [{ code: 'PRESET-NON-WT', chains: [chain], message: text('reviewPresetStartResidue',
      "Chain {{0}} {{1}}. The start residue was not the reference residue of the preset: {{2}}. Confirm the earlier substitution is intended.",
      chain, segment.domain.type, unexpected.join(', ')) }] : [];
  });
}

function isIgG4(segment: ChainSequenceSegment): boolean {
  const accession = segment.eu?.reference.accession;
  return ['P01861', 'P01861-1'].includes(accession ?? '') && !segment.eu?.evidence?.alternate_reference
    || getDomainSubclass(segment.domain) === 'IgG4'
    || segment.domain.type === 'H' && segment.sequence != null && /ESKYGPPCP[PS]CPA/.test(segment.sequence);
}

function hinge228(segment: ChainSequenceSegment): string | undefined {
  return euResidue(segment, 228)
    ?? /ESKYGPPCP([SP])CPA/.exec(segment.sequence ?? '')?.[1];
}

function hingeReview(hinges: readonly LocatedSegment[], ch3: readonly LocatedSegment[], units: ReturnType<typeof findFcUnits>, text: EngineeringReviewText): EngineeringReview[] {
  const igg4 = hinges.filter(({ segment }) => isIgG4(segment));
  const notes: EngineeringReview[] = igg4.flatMap(({ segment, chain }) => {
    const residue = hinge228(segment);
    if (residue !== 'S' && residue !== 'P') return [];
    const note = residue === 'P' ? text('reviewHingeP228', 'EU P228 replaces the reference serine with proline. The hinge disulfide count requires connectivity evidence.')
      : text('reviewHingeS228', 'EU S228 is present. Review Fab-arm exchange where the product requires stable arm pairing.');
    return [{ code: residue === 'S' && euResidue(segment, 228) === 'S' ? 'IGG4-FAE-RISK' : 'IGG4-HINGE', severity: residue === 'S' ? 'warning' : 'info', chains: [chain], message: text('reviewIgg4Hinge', "Chain {{0}} IgG4 hinge ({{1}}). {{2}}", chain, evidence(segment, text), note),
      sourceUrl: referenceUrls.subclasses }];
  });
  for (const { segment, chain } of ch3) {
    if (!isIgG4(segment)) continue;
    const residue = euResidue(segment, 409);
    if (!residue || !/^[ACDEFGHIKLMNPQRSTVWY]$/.test(residue)) continue;
    notes.push({ code: 'IGG4-CH3', chains: [chain], sourceUrl: referenceUrls.subclasses,
      message: text('reviewIgg4CH3', "Chain {{0}} IgG4 CH3 EU {{1}}409. {{2}}", chain, residue, residue === 'R'
        ? text('reviewIgg4Native409', 'Native R409 contributes to Fab-arm exchange.') : text('reviewIgg4Altered409', "R409{{0}} changes the CH3 interface. Assess pairing and Fab-arm exchange in this construct.", residue)) });
  }
  for (const { chains } of units) {
    const paired = igg4.filter(site => chains.includes(site.chain - 1));
    if (paired.length === 2 && paired[0]!.chain !== paired[1]!.chain && paired.some(site => hinge228(site.segment) === 'P')
      && paired.some(site => hinge228(site.segment) === 'S')) {
      notes.push({ code: 'IGG4-HINGE', chains: chainNumbers(paired), sourceUrl: referenceUrls.subclasses,
        message: text('reviewIgg4Asymmetry', 'The paired IgG4 hinges have asymmetric S228P. Review disulfide connectivity and Fab-arm exchange.') });
    }
  }
  return notes;
}

function fcRnReview(sites: readonly LocatedSegment[], ihh: readonly LocatedSegment[], enhancement: string, text: EngineeringReviewText): EngineeringReview[] {
  const reviews: EngineeringReview[] = [];
  for (const { segment, chain } of sites) {
    for (const [id, residues, label] of [
      ['YTE', { 252: 'Y', 254: 'T', 256: 'E' }, 'M252Y/S254T/T256E'],
      ['LS', { 428: 'L', 434: 'S' }, 'M428L/N434S'],
    ] as const) {
      if (segment.domain.type !== (id === 'YTE' ? 'CH2' : 'CH3') || !matches(segment, residues)) continue;
      const effector = enhancement === 'ENHANCEFCGR' ? text('reviewFcrnFcgr', ' Review FcγR-mediated effector activity in this construct.') : enhancement ? text('reviewFcrnAdcc', ' An enhanced ADCC goal is declared. Measure effector activity in this construct.') : '';
      reviews.push({ code: 'FCRN-DESIGN', chains: [chain], sourceUrl: referenceUrls[id],
        message: text('reviewFcrnDesign', "Chain {{0}} {{1}}, EU {{2}} ({{3}}). This signature is used to modify FcRn binding. ADCC, thermal stability, and half-life require construct-specific evidence.{{4}}", chain, id, label, evidence(segment, text), effector) });
    }
  }
  for (const { chain } of ihh) reviews.push({ code: 'FCRN-DESIGN', chains: [chain], sourceUrl: referenceUrls.IHH,
    message: text('reviewFcrnIhh', "Chain {{0}} IHH-AAA, EU I253A/H310A/H435A. This signature reduces FcRn binding and can shorten half-life.", chain) });
  const modules = new Map<string, LocatedSegment[]>();
  for (const site of sites) {
    const start = site.segment.domainIndex - Number(site.segment.domain.type === 'CH3');
    const key = `${site.chain}:${start}`;
    modules.set(key, [...modules.get(key) ?? [], site]);
  }
  for (const local of modules.values()) {
    const chain = local[0]!.chain;
    const active = (id: string) => local.some(site => ruleMatches(site.segment, id));
    const stack = Object.entries(fcMechanisms.fcrn).filter(([, roles]) => roles.every(active)).map(([name]) => name);
    const dhs = dhsSites.every(([eu, aa]) => local.some(({ segment }) =>
      segment.domain.type === (eu === 434 ? 'CH3' : 'CH2') && !segment.eu?.evidence?.alternate_reference && euResidue(segment, eu) === aa));
    if (dhs) stack.push('DHS');
    if (stack.filter(name => name !== 'IHH-AAA').length > 1 && !(stack.length === 2 && stack.includes('RF') && (stack.includes('LS') || stack.includes('N434A')))) reviews.push({ code: 'FCRN-STACK', severity: 'warning', chains: [chain],
      message: text('reviewFcStack', 'Chain {{0}} combines {{1}}. Review the net effect on FcRn binding.', chain, stack.join(' + ')) });
    if (fcMechanisms.hexabody.every(active)) reviews.push({ code: 'HEXABODY-STACK', severity: 'warning', chains: [chain],
      message: text('reviewHexStack', 'Chain {{0}} combines E345R and E430G. Review solution assembly and complement activation.', chain) });
    const altered = local.flatMap(({ segment }) => segment.eu?.residues.filter(site =>
      (site.eu === 253 && site.reference === 'I' || site.eu === 310 && site.reference === 'H') && site.observed === 'A'
      || site.eu === 435 && site.reference === 'H' && /^[AQ]$/.test(site.observed)) ?? []);
    if (!altered.length) continue;
    const complete = ihh.some(site => local.includes(site));
    const names = [...new Set(altered.map(({ reference, eu, observed }) => `${reference}${eu}${observed}`))];
    if (!complete) reviews.push({ code: 'FCRN-DESIGN', chains: [chain], sourceUrl: referenceUrls.IHH,
      message: text('reviewFcrnInterface', "Chain {{0}} FcRn interface substitutions {{1}}. These sites may reduce FcRn binding. Verify the net effect in the assembled molecule.", chain, names.join('/')) });
    const designs = fcRnSignatures(local, chain);
    if (dhs) designs.push('DHS');
    if (designs.length) {
      reviews.push({ code: 'FCRN-CONFLICT', chains: [chain], sourceUrl: referenceUrls.IHH,
        message: text('reviewFcrnConflict', "Chain {{0}} combines {{2}} with {{1}}. Verify the net effect on FcRn binding and half-life.", chain, complete ? 'IHH-AAA' : names.join('/'), designs.join('/')) });
    }
  }
  return reviews;
}

function fcRnSignatures(sites: readonly LocatedSegment[], chain: number): string[] {
  const local = sites.filter(site => site.chain === chain);
  const found = new Set<string>();
  for (const { segment } of local) {
    if (segment.domain.type === 'CH2' && matches(segment, { 252: 'Y', 254: 'T', 256: 'E' })) found.add('YTE');
    if (segment.domain.type === 'CH2' && matches(segment, { 250: 'Q' })
      && local.some(site => site.segment.domainIndex === segment.domainIndex + 1 && site.segment.domain.type === 'CH3'
        && matches(site.segment, { 428: 'L' }))) found.add('QL');
    if (segment.domain.type === 'CH3' && matches(segment, { 428: 'L', 434: 'S' })) found.add('LS');
    if (segment.domain.type === 'CH3' && matches(segment, { 434: 'A' })) found.add('N434A');
  }
  return [...found].sort();
}

/** FcRn half-life engineering normally needs both Fc chains of a pair to carry the same signature. */
function fcRnAsymmetryReview(scopes: readonly LocatedSegment[][], text: EngineeringReviewText): EngineeringReview[] {
  return scopes.flatMap(scope => {
    const chains = chainNumbers(scope);
    if (chains.length !== 2) return [];
    if (scope.some(({ segment }) => !segment.eu || segment.eu.evidence?.alternate_reference)) return [];
    if (scope.filter(site => site.segment.domain.type === 'CH2').length === 1) return [];
    const [a, b] = chains.map(chain => {
      const signatures = fcRnSignatures(scope, chain);
      const changes = scope.flatMap(site => site.chain !== chain ? [] : site.segment.eu!.residues
        .filter(row => (row.eu === 253 || row.eu === 310 || row.eu === 435) && row.observed === 'A')
        .map(row => `${row.reference}${row.eu}A`));
      signatures.push(...(changes.length === 3 ? ['IHH-AAA'] : changes));
      return signatures.join('/');
    }) as [string, string];
    if (a === b) return [];
    return [{ code: 'FCRN-ASYMMETRIC', chains, sourceUrl: referenceUrls.IHH,
      message: text('reviewFcrnAsymmetric', "The paired Fc chains {{0}} and {{1}} carry different FcRn designs ({{2}} vs {{3}}). Verify FcRn binding and half-life in the assembled molecule.",
        chains[0]!, chains[1]!, a || text('reviewNone', 'none'), b || text('reviewNone', 'none')) }];
  });
}

function fcDesignReview(junctions: readonly { left: LocatedSegment; right: LocatedSegment }[], ch3: readonly LocatedSegment[],
  text: EngineeringReviewText): EngineeringReview[] {
  const notes: EngineeringReview[] = [];
  for (const { segment, chain } of ch3) {
    const tag = euResidue(segment, 434);
    if (segment.eu?.evidence?.alternate_reference) continue;
    if (matches(segment, { 435: 'R', 436: 'F' }) && /^[AS]$/.test(tag ?? '')
      && !/^P01860(?:-1)?$/.test(segment.eu?.reference.accession ?? '')) {
      notes.push({ code: 'RF-FCRN-NEIGHBOR', chains: [chain], sourceUrl: referenceUrls.proteinA,
        message: text('reviewRfNeighbor', 'Chain {{0}}: N434{{1}} and RF are on the same chain. Verify their combined effect on FcRn binding.', chain, tag!) });
    }
    if (isIgG4(segment) && matches(segment, { 409: 'R' }) && (
      matches(segment, knob) || matches(segment, hole) || segment.eu?.evidence?.presets?.some(id => id.startsWith('ARTS3-'))
      || segment.domain.metadata?.fcEdits?.some(edit => edit.preset.startsWith('ARTS3-')))) {
      notes.push({ code: 'IGG4-CH3-DESIGN', chains: [chain], sourceUrl: referenceUrls.subclasses,
        message: text('reviewIgg4NativeR409', 'Chain {{0}}: IgG4 CH3 retains EU R409. Review CH3 stability and the IgG4-R409K option.', chain) });
    }
    if (tag === 'A') notes.push({ code: 'FCRN-DESIGN', chains: [chain],
      message: text('reviewFcrnN434A', 'Chain {{0}} has EU N434A. Assess FcRn binding and half-life in the assembled molecule.', chain) });
  }
  for (const { left, right } of junctions) {
    if (left.segment.eu?.evidence?.alternate_reference || right.segment.eu?.evidence?.alternate_reference) continue;
    if (matches(left.segment, { 250: 'Q' }) && matches(right.segment, { 428: 'L' })) {
      notes.push({ code: 'FCRN-DESIGN', chains: [left.chain], sourceUrl: 'https://pubmed.ncbi.nlm.nih.gov/16365427/',
        message: text('reviewFcrnQl', 'Chain {{0}} has QL (EU T250Q/M428L). Assess FcRn binding and half-life in the assembled molecule.', left.chain) });
    }
    if (matches(left.segment, { 253: 'A', 310: 'A' }) && matches(right.segment, { 435: 'R', 436: 'F' })) {
      notes.push({ code: 'IHH-AAA-PARTIAL', chains: [left.chain],
        message: text('reviewIhhPartial', 'Chain {{0}}: RF is present with CH2 I253A/H310A. The complete IHH-AAA signature requires H435A.', left.chain) });
    }
  }
  return notes;
}

function newFcDesignName(a: ChainSequenceSegment, b: ChainSequenceSegment): string | undefined {
  const role = (segment: ChainSequenceSegment, id: string) => {
    const rule = fcRules.find(item => item.id === id)!;
    if (!/^(P01857(?:-1)?|Y14737)$/.test(segment.eu?.reference.accession ?? '') || segment.eu?.evidence?.alternate_reference) return false;
    return rule.sites.every(({ from, eu, to }) => segment.eu?.residues.some(site => site.eu === eu && site.reference === from && site.observed === to));
  };
  return newFcPairs.find(([first, second]) => role(a, first) && role(b, second) || role(b, first) && role(a, second))?.[0].slice(0, -2);
}

const hasNewFcDesign = (a: ChainSequenceSegment, b: ChainSequenceSegment): boolean => newFcDesignName(a, b) !== undefined;

function ruleMatches(segment: ChainSequenceSegment, id: string): boolean {
  const rule = fcRules.find(item => item.id === id);
  return !!rule && !segment.eu?.evidence?.alternate_reference && rule.kind === segment.domain.type
    && rule.sites.every(({ eu, to }) => euResidue(segment, eu) === to);
}

function effectorReview(molecule: AbmlMolecule, ch2: readonly LocatedSegment[], fc: readonly LocatedSegment[],
  hinges: readonly LocatedSegment[], goal: string, ihh: readonly LocatedSegment[], text: EngineeringReviewText): EngineeringReview[] {
  const cdc: EngineeringReview[] = [];
  const adcc = ch2.flatMap(site => {
    const { segment, chain } = site;
    const name = ['GASDALIE', 'GAALIE', 'DLE', 'DE'].find(id => ruleMatches(segment, id));
    const partner = fc.find(other => other.chain === chain && other.segment.domainIndex === segment.domainIndex + 1
      && other.segment.domain.type === 'CH3');
    const lplil = partner && ruleMatches(segment, 'LPLIL-CH2') && ruleMatches(partner.segment, 'LPLIL-CH3');
    const names = [...(name ? [name] : []), ...(lplil ? ['LPLIL'] : [])];
    return names.length ? [{ ...site, names }] : [];
  });
  const silenced = ch2.flatMap(({ segment, chain }) => {
    const igg4 = isIgG4(segment);
    const residue234 = segment.eu?.residues.find(site => site.eu === 234);
    const lowerHinge = residue234?.reference === (igg4 ? 'F' : 'L') && matches(segment, { 234: 'A', 235: 'A' });
    const p329g = matches(segment, { 329: 'G' });
    const lalaga = !igg4 && lowerHinge && matches(segment, { 237: 'A' });
    const lalapg = !igg4 && lowerHinge && p329g && !lalaga;
    const tm = !igg4 && matches(segment, { 234: 'F', 235: 'E', 331: 'S' });
    const pva = matches(segment, { 233: 'P', 234: 'V', 235: 'A' }) && euResidue(segment, 236) === undefined
      && segment.eu?.evidence?.deletions.some(site => site.eu === 236 && site.reference === 'G');
    const adjacentHinge = adjacentFcSite(molecule, { chain: chain - 1, index: segment.domainIndex }, 'H', 'CH2');
    const peHinge = igg4 && hinges.some(site => site.chain === chain && site.segment.domainIndex === adjacentHinge?.index
      && isIgG4(site.segment) && hinge228(site.segment) === 'P');
    const n297 = euResidue(segment, 297) ?? '';
    const t299 = euResidue(segment, 299) ?? '';
    const p329 = euResidue(segment, 329) ?? '';
    const missingGlycanSite = fcN297Site(segment)?.present === false;
    const sigma = lowerHinge && !igg4 && matches(segment, { 237: 'A', 238: 'S', 268: 'A', 330: 'S', 331: 'S' });
    const cdcSites = [[322, 'K', 'A'], [329, 'P', 'G'], [329, 'P', 'A'], [331, 'P', 'S']] as const;
    const numbering = segment.eu;
    const suppressed = numbering && !numbering.evidence?.alternate_reference ? cdcSites.flatMap(([eu, from, to]) => {
      const site = numbering.residues.find(residue => residue.eu === eu);
      const expected = constantReferenceSite(numbering.reference.accession, 'CH2', eu);
      return expected?.reference === from && site?.reference === from && site.observed === to ? [`${from}${eu}${to}`] : [];
    }) : [];
    if (suppressed.length) cdc.push({ code: 'CDC-DESIGN', chains: [chain],
      message: text('reviewCdc', "Chain {{0}} carries {{1}} at sites associated with reduced C1q binding or CDC. Verify complement activity for this construct.", chain, suppressed.join('/')) });
    const combinations = igg4 ? [] : ['AEASS', 'FEA', 'DAPA', 'LALAPA'].filter(id => ruleMatches(segment, id));
    const signatures = [
      ...combinations,
      ...(lowerHinge && !combinations.includes('LALAPA') ? [igg4 ? 'FALA' : sigma ? 'IgG1σ' : lalaga ? 'LALAGA' : lalapg ? 'LALAPG' : 'LALA'] : []),
      ...(/^[GASR]$/.test(p329) && !lalapg && !combinations.some(id => id === 'DAPA' || id === 'LALAPA') ? [`P329${p329}`] : []),
      ...(tm ? ['TM (L234F/L235E/P331S)'] : []),
      ...(pva ? ['PVA-ΔG236'] : []),
      ...(!tm && !combinations.some(id => id === 'AEASS' || id === 'FEA') && matches(segment, { 235: 'E' }) ? [peHinge ? 'IgG4-PE (S228P/L235E)' : 'L235E'] : []),
      ...(!combinations.some(id => id === 'DAPA' || id === 'FEA') && matches(segment, { 265: 'A' }) ? ['D265A'] : []),
      ...(matches(segment, { 236: 'R', 328: 'R' }) ? ['G236R/L328R'] : []),
      ...(missingGlycanSite && /^[ACDEFGHIKLMPQRSTVWY]$/.test(n297) ? [`N297${n297}`] : []),
      ...(missingGlycanSite && matches(segment, { 298: 'P' }) ? ['S298P'] : []),
      ...(missingGlycanSite && /^[ACDEFGHIKLMNPQRVWY]$/.test(t299) ? [`T299${t299}`] : []),
    ];
    return signatures.length ? [{ chain, segment, signatures, description: text('reviewChainDesign', "chain {{0}} {{1}}", chain, signatures.join('/')) }] : [];
  });
  const igg4 = fc.filter(({ segment }) => isIgG4(segment));
  const findings = [
    ...silenced.map(site => site.description),
    ...(igg4.length ? [text('reviewEffectorIgg4', "IgG4 Fc on {{0}}", chainList(igg4, text))] : []),
  ];
  const enhanced = adcc.map(({ names, chain }) => text('reviewChainDesign', "chain {{0}} {{1}}", chain, names.join('/')));
  const c1q = [...cdc];
  if (ch2.length === 2) {
    const pair = ch2;
    const designs = pair.map(({ segment }) => [
      ...silenced.find(site => site.segment === segment)?.signatures ?? [],
      ...adcc.find(site => site.segment === segment)?.names ?? [],
    ].join('/'));
    const [a, b] = pair;
    const none = text('reviewNone', 'none');
    if (a && b && designs[0] !== designs[1] && pair.every(site => site.segment.eu && !site.segment.eu.evidence?.alternate_reference))
      cdc.push({ code: 'EFFECTOR-ASYMMETRIC', chains: chainNumbers(pair),
      message: text('reviewEffectorAsymmetric', 'Chains {{0}} and {{1}} have different effector designs ({{2}} vs {{3}}). A functional difference has not been established.',
        a.chain, b.chain, designs[0] || none, designs[1] || none) });
  }
  const hexa = fc.filter(({ segment }) => matches(segment, { 430: 'G' }) || matches(segment, { 345: 'R' }));
  const self = ch2.filter(({ segment }) => matches(segment, { 267: 'E', 328: 'F' }));
  const hexaConflicts = [...silenced.map(site => site.description), ...c1q.length ? [text('reviewEffectorC1qSuppressed', 'reduced C1q binding')] : [],
    ...(igg4.length ? [text('reviewEffectorIgg4', "IgG4 Fc on {{0}}", chainList(igg4, text))] : [])];
  if (hexa.length && hexaConflicts.length) cdc.push({ code: 'HEXABODY-CDC-CONFLICT', chains: chainNumbers([...hexa, ...silenced, ...igg4, ...c1q.flatMap(item => item.chains.map(chain => ({ chain })))]),
    message: text('reviewHexaConflict', "HexaBody on {{0}} enhances C1q-mediated hexamerization and conflicts with {{1}}. Review the complement goal for this construct.", chainList(hexa, text), hexaConflicts.join(', ')) });
  if (self.length && (silenced.length || enhanced.length)) cdc.push({ code: 'SELF-EFFECTOR-CONFLICT', chains: chainNumbers([...self, ...silenced, ...adcc]),
    message: text('reviewSelfConflict', "SELF (S267E/L328F) on {{0}} enhances FcγR binding and conflicts with {{1}}. Review the effector goal for this construct.", chainList(self, text), [...silenced.map(site => site.description), ...enhanced].join(', ')) });
  if (findings.length && (goal || enhanced.length)) cdc.push({ code: 'EFFECTOR-CONFLICT', chains: chainNumbers([...silenced, ...igg4, ...adcc]),
    message: text('reviewEffectorConflict', "{{0}} conflicts with {{1}}. Review the effector goal for this construct.", enhanced.length ? enhanced.join(', ') : goal, findings.join(', ')) });
  return [...fcRnReview(fc, ihh, goal || (adcc.length ? 'ENHANCEFCGR' : ''), text), ...cdc];
}

function crossMabReview(molecule: AbmlMolecule, annotations: StructureAnnotations | undefined, scopes: readonly LocatedSegment[][], text: EngineeringReviewText): EngineeringReview[] {
  const annotatedArms = crossMabDetails(molecule, annotations).filter(arm => arm.crossed);
  const annotated = new Set(diagramCrossMabArms(molecule, annotations).filter(arm => arm.crossed).map(({ arm }) => arm.ch1));
  const constants = molecule.chains.flatMap(({ domains }, chain) => domains.flatMap((domain, index) =>
    (domain.type === 'CH1' || domain.type === 'CL') && domain.split === undefined && domain.id !== undefined ? [{ domain, index, chain }] : []));
  const fabs = constants.flatMap(ch1 => {
    if (ch1.domain.type !== 'CH1' || constants.filter(site => site.domain.id === ch1.domain.id).length !== 1) return [];
    const partners = constants.filter(({ domain }) => domain.type === 'CL' && ch1.domain.partners.includes(domain.id!));
    const cl = partners[0];
    if (partners.length !== 1 || !cl || !cl.domain.partners.includes(ch1.domain.id!) || ch1.chain === cl.chain) return [];
    const priorVariable = (chain: number, index: number) => {
      const domains = molecule.chains[chain]!.domains;
      return domains[domains[index - 1]?.type === 'L' ? index - 2 : index - 1]?.type;
    };
    const ch1Variable = priorVariable(ch1.chain, ch1.index);
    const clVariable = priorVariable(cl.chain, cl.index);
    if (!(ch1Variable === 'VH' && clVariable === 'VL' || ch1Variable === 'VL' && clVariable === 'VH')) return [];
    if (ch1Variable === 'VL' && molecule.chains[cl.chain]!.domains.slice(0, cl.index).some(d => d.type === 'CH3')) return [];
    const leadsToFc = ({ chain, index }: typeof ch1) => molecule.chains[chain]!.domains
      .some((domain, i, domains) => i > index ? domain.type === 'CH2' || domain.type === 'CH3'
        : domain.type === 'CH3' && domains[i - 1]?.type === 'CH2');
    const ch1OnFc = leadsToFc(ch1);
    const clOnFc = leadsToFc(cl);
    const crossed = annotated.has(ch1.domain.id!) || ch1Variable === 'VL' || clOnFc && !ch1OnFc;
    return [{ crossed, chain: clOnFc && !ch1OnFc || !ch1OnFc && !clOnFc && ch1Variable === 'VL' ? cl.chain : ch1.chain,
      other: cl.chain, ch1: ch1.chain }];
  });
  const crossed = fabs.filter(fab => fab.crossed);
  const notes: EngineeringReview[] = annotatedArms.flatMap(({ arm, ch1, cl }) => arm.upper === '' && arm.hingeSequence.startsWith('EPKSC')
    ? [{ code: 'CROSSMAB-UPPER-HINGE', chains: [ch1.chain + 1, cl.chain + 1].sort((a, b) => a - b),
      message: text('reviewCrossMabHinge', 'The crossed IgG1 arm retains EPKSC on the long chain. Review availability of an interchain cysteine on the short chain.'),
      sourceUrl: referenceUrls.crossMab }]
    : []);
  if (!crossed.length) return notes;
  const chains = [...new Set(crossed.flatMap(({ ch1, other }) => [ch1 + 1, other + 1]))].sort((a, b) => a - b);
  if (crossed.length > 1 && crossed.length === fabs.length) notes.push({ code: 'CROSSMAB-SYMMETRY', chains,
    message: text('reviewCrossMabSymmetry', 'All Fab arms are crossed, restoring symmetry. Review the intended light-chain pairing.'), sourceUrl: referenceUrls.crossMab });
  const hasDesign = (scope: readonly LocatedSegment[], chain: number) => scope.some(left => left.chain === chain && scope.some(right => {
    if (left.chain === right.chain) return false;
    const a = left.segment.domain.modifiers;
    const b = right.segment.domain.modifiers;
    return hasComplementaryCfae(left.segment, right.segment) || fcPairDesign(left.segment, right.segment)
      || hasNewFcDesign(left.segment, right.segment)
      || a.includes('>') && b.includes('@') || a.includes('@') && b.includes('>')
      || a.includes('+') && b.includes('_') || a.includes('_') && b.includes('+');
  }));
  if (crossed.some(({ chain }) => !scopes.some(scope => hasDesign(scope, chain + 1)))) {
    notes.push({ code: 'CROSSMAB-FC-PAIRING', chains, message: text('reviewCrossMabPairing', 'A CrossMab arm lacks an associated complementary Fc heterodimer design. Review heavy-chain pairing.'),
      sourceUrl: referenceUrls.crossMab });
  }
  return notes;
}

function cysteineReview(paired: Set<string>, units: ReturnType<typeof findFcUnits>, sites: readonly LocatedSegment[], bonds: ReturnType<typeof residueDisulfideDetails>,
  text: EngineeringReviewText): EngineeringReview[] {
  const occupied = new Set(bonds.flatMap(({ leftChain, leftPosition, rightChain, rightPosition }) =>
    [`${leftChain + 1}:${leftPosition}`, `${rightChain + 1}:${rightPosition}`]));
  const findings: EngineeringReview[] = [];
  for (const { chain, segment } of sites) {
    const { domain, sequence, eu } = segment;
    if (!sequence || domain.split !== undefined || eu?.evidence?.alternate_reference) continue;
    const bound = (position: number | null) => occupied.has(`${chain}:${position}`);
    if (domain.type === 'H' && eu && /^(P01857(?:-1)?|Y14737)$/.test(eu.reference.accession)) {
      const c220 = eu.residues.find(site => site.eu === 220 && site.observed === 'C');
      const light = sites.some(s => s.segment.domain.type === 'CL' && (domain.partners.includes(s.segment.domain.id!)
        || s.segment.domain.partners.includes(domain.id!)) && (s.segment.domain.disulfides[s.segment.domain.partners.indexOf(domain.id!)]
          || domain.disulfides[domain.partners.indexOf(s.segment.domain.id!)]));
      const preceding = sites.find(s => s.chain === chain && s.segment.domainIndex === segment.domainIndex - 1)?.segment.domain;
      const implicit = preceding?.type === 'CH1' && sites.some(s => s.segment.domain.type === 'CL'
        && preceding.partners.includes(s.segment.domain.id!) && s.segment.domain.partners.includes(preceding.id!));
      if (c220 && !bound(c220.chainPosition) && !light && !implicit) {
        findings.push({ code: 'IGG1-UNPAIRED-C220', severity: 'warning', chains: [chain],
          message: text('reviewC220', 'Chain {{0}} has EU C220 without a resolved light-chain partner. Review connectivity.', chain) });
      }
    }
    const conserved = conservedCysteinePositions(segment) ?? [];
    if (!eu && !segment.variableNumbering && !['L','H','X'].includes(domain.type)) continue;
    if (domain.type === 'VL' && conserved.length === 2 && conserved.every(pos =>
      sequence[pos - 1] !== 'C' && sequence[pos] === 'C')) {
      findings.push({ code: 'CYS-NUMBERING-REVIEW', chains: [chain], severity: 'warning',
        message: text('reviewShiftedCys', 'Chain {{0}} VL has two cysteines one position after the expected sites. Check numbering.', chain) });
      continue;
    }
    for (const position of conserved) {
      if (/^[ADEFGHIKLMNPQRSTVWY]$/.test(sequence[position - 1] ?? '')) findings.push({
        code: 'MISSING-INTRACHAIN-CYS', chains: [chain], severity: 'warning',
        message: text('reviewMissingCys', 'Chain {{0}} {{1}} residue {{2}} lacks the conserved cysteine.', chain, domain.type, position) });
    }
    if (sequence.includes('X')) continue;
    const variable = segment.variableNumbering;
    const prior = sites.filter(s => s.chain === chain && s.segment.domainIndex < segment.domainIndex);
    if (prior.some(s => s.segment.length === null)) continue;
    const offset = prior.reduce((sum, s) => sum + s.segment.length!, 0);
    if (domain.type === 'VHH' && conserved.length === 2) {
      const extra = [...sequence].flatMap((aa, i) => aa === 'C' && !conserved.includes(i + 1) && !bound(offset + i + 1) ? [i + 1] : []);
      const imgt = variable?.maps.find(m => m.scheme === 'IMGT');
      const [a, b] = extra.map(pos => imgt?.residues.find(r => r.domainPosition === pos)?.position ?? 0);
      if (extra.length === 2 && a && b && a >= 27 && a <= 55 && b >= 105 && b <= 117) {
        findings.push({ code: 'VHH-INTRADOMAIN-CANDIDATE', chains: [chain], severity: 'info',
          message: text('reviewVhhPair', 'Chain {{0}} VHH residues {{1}} and {{2}} may form an intradomain disulfide. Verify connectivity.', chain, ...extra) });
        continue;
      }
    }
    for (let i = 0; i < sequence.length; i++) {
      if (sequence[i] !== 'C' || conserved.includes(i + 1) || bound(offset + i + 1)
          || paired.has(`${chain}:${segment.domainIndex}:${i + 1}`)) continue;
      if (variable && conserved.length < 2 && !variable.maps.some(m => m.residues.some(r => r.domainPosition === i + 1))) continue;
      const ref = eu?.residues.find(r => r.domainPosition === i + 1);
      if (domain.type === 'H' && ref?.eu === 220) continue;
      const hinge = domain.type === 'H' && (ref?.eu === 226 || ref?.eu === 229);
      if (hinge && sites.some(s => s.chain !== chain && s.segment.domain.type === 'H'
          && !s.segment.eu?.evidence?.alternate_reference
          && (domain.partners.includes(s.segment.domain.id!) || s.segment.domain.partners.includes(domain.id!)
            || units.some(unit => unit.chains.includes(chain - 1) && unit.chains.includes(s.chain - 1)))
          && euResidue(s.segment, ref.eu!) === 'C')) continue;
      // A generated reference alone provides no evidence for the occupancy of native interchain sites.
      if (!hinge && ref?.reference === 'C' && segment.origin === 'reference' && !domain.metadata?.fcEdits?.length
          && !sites.some(s => s.segment.domain.type === 'H' && s.segment.domain.metadata?.fcEdits?.some(e =>
            e.preset === 'C220S' || e.preset === 'H-upper-del'))) continue;
      const position = offset + i + 1;
      findings.push({ code: 'UNPAIRED-FREE-CYS', chains: [chain], severity: 'warning',
          message: text('reviewExtraCys', 'Chain {{0}} residue {{1}} has an additional cysteine without a mapped bond. Free thiol status is unknown.', chain, position) });
    }
  }
  return findings;
}

const warningCodes = new Set([
  'RF-FCRN-NEIGHBOR', 'RF-UNVERIFIED', 'FCRN-CONFLICT', 'EFFECTOR-CONFLICT', 'CROSSMAB-SYMMETRY', 'CROSSMAB-FC-PAIRING', 'HYBRID-FC-BOUNDARY',
  'OUT-OF-SCOPE', 'EFFECTOR-ASYMMETRIC', 'FCRN-ASYMMETRIC', 'HEXABODY-CDC-CONFLICT', 'SELF-EFFECTOR-CONFLICT', 'IHH-AAA-PARTIAL', 'IGG4-HINGE',
]);

/** Read-only annotations for assembled chains and supplied evidence. */
export function reviewAntibodyEngineering(molecule: AbmlMolecule, annotations?: StructureAnnotations,
  chains: readonly ChainSequence[] = assembleChains(molecule), text: EngineeringReviewText = englishReviewText): EngineeringReview[] {
  const excluded = chains.filter(chain => chain.segments.some(({ domain, eu }) =>
    isImportOnly(domain.metadata?.subclass, eu?.reference.accession)));
  const excludedIds = new Set(excluded.map(chain => chain.chainIndex + 1));
  const supported = chains.filter(chain => !excludedIds.has(chain.chainIndex + 1));
  const sites = supported.flatMap(({ chainIndex, segments }) => segments.map(segment => ({ chain: chainIndex + 1, segment })));
  const byKind = (kind: string): LocatedSegment[] => sites.filter(({ segment }) =>
    segment.domain.type === kind && segment.domain.split === undefined && !isNonIggConstant(segment.domain));
  const ch2 = byKind('CH2');
  const ch3 = byKind('CH3');
  const fc = [...ch2, ...ch3];
  const units = findFcUnits(molecule);
  const scopes = units.map(unit => ch3.filter(site => unit.chains.includes(site.chain - 1)));
  const fcJunctions = ch3.flatMap(right => {
    const neighbor = adjacentFcSite(molecule, { chain: right.chain - 1, index: right.segment.domainIndex }, 'CH2', 'CH3');
    const left = ch2.find(site => site.chain === right.chain && site.segment.domainIndex === neighbor?.index);
    return left ? [{ left, right }] : [];
  });
  const pairedModules = scopes.flatMap(scope => scope.flatMap((a, index) => scope.slice(index + 1).flatMap(b => {
    if (a.chain === b.chain) return [];
    const left = a.segment.domain;
    const right = b.segment.domain;
    if (scope.length > 2 && !(right.id !== undefined && left.partners.includes(right.id)
      || left.id !== undefined && right.partners.includes(left.id))) return [];
    return [[a, b].flatMap(site => {
      const preceding = fcJunctions.find(junction => junction.right === site)?.left;
      return preceding ? [preceding, site] : [site];
    })];
  })));
  const ihh = fcJunctions.filter(({ left, right }) => matches(left.segment, { 253: 'A', 310: 'A' })
    && matches(right.segment, { 435: 'A' })).map(({ right }) => right);
  const hybrids: EngineeringReview[] = fcJunctions.flatMap(({ left, right }) => {
    if (!left.segment.eu || !right.segment.eu || isIgG4(left.segment) === isIgG4(right.segment)) return [];
    const accessions = [left.segment, right.segment].map(site => site.eu!.reference.accession.replace(/-1$/, ''));
    if (!accessions.every(accession => ['P01857', 'Y14737', 'P01859', 'P01860', 'P01861'].includes(accession))
      || !accessions.includes('P01861') || left.segment.eu.evidence?.alternate_reference || right.segment.eu.evidence?.alternate_reference) return [];
    const positions = [left.segment, right.segment].flatMap(site => site.eu!.residues.filter(residue => residue.eu === 341));
    const boundary = left.segment.origin === 'reference' && right.segment.origin === 'reference'
      ? text('reviewHybridTemplate', 'The template projection includes EU G341 once.') : positions.length === 1 && positions[0]?.observed === 'G'
      ? text('reviewHybridNumbered', 'Numbering shows one EU G341.') : text('reviewHybridUnresolved', 'Review the supplied junction for a missing or duplicated EU G341.');
    const partner = accessions.includes('P01859') ? 'IgG2' : accessions.includes('P01860') ? 'IgG3' : 'IgG1';
    return [{ code: 'HYBRID-FC-BOUNDARY', chains: [right.chain], message: text('reviewHybrid', "Chain {{0}} joins {{1}} and IgG4 Fc references. {{2}}", right.chain, partner, boundary) }];
  });
  const paired = new Set(pairedModules.flat());
  const modules = [...pairedModules, ...fcJunctions.filter(({ right }) => !paired.has(right)).map(({ left, right }) => [left, right])];
  const assigned = new Set(modules.flat());
  const functional = [...modules, ...fc.filter(site => !assigned.has(site)).map(site => [site])].flatMap(local => {
    const seconds = local.filter(site => site.segment.domain.type === 'CH2');
    const goals = local.flatMap(({ segment }) => segment.domain.commentGroups.flat()
      .filter(({ key }) => key === 'MOD').map(({ value }) => value.trim().toUpperCase()));
    const goal = goals.includes('ENHANCEADCC') ? 'ENHANCEADCC' : goals.includes('ENHANCEFCGR') ? 'ENHANCEFCGR' : '';
    return effectorReview(molecule, seconds, local, byKind('H'), goal, ihh.filter(site => local.includes(site)), text);
  });
  const bonds = residueDisulfideDetails(molecule, annotations);
  const maps = new Map(sites.flatMap(({ segment }) => segment.domain.id !== undefined && segment.eu?.evidence
    ? [[segment.domain.id, segment.eu.evidence] as const] : []));
  const hingeGuardrails = fcHingeGuardrails(molecule, maps).map(({ chain, hinge }) => ({
    code: 'IGG4-HINGE-DESIGN', chains: [chain], sourceUrl: referenceUrls.subclasses,
    message: hinge ? text('reviewIgg4Hinge228', 'Chain {{0}}: IgG4 hinge retains EU S228. Consider S228P for hinge stabilization.', chain)
      : text('reviewIgg4HingeUnverified228', 'Chain {{0}}: IgG4 hinge EU 228 requires verified numbering before applying S228P.', chain),
  }));
  const pairedCys = new Set<string>();
  const fvReviews = reviewDsFv(chains, text, pairedCys);
  const findings: EngineeringReview[] = [...proteinAReview(ch3, scopes, byKind('VH'), byKind('VHH'), ihh, text), ...byKind('VL').map(site => proteinLReview(site, text)),
    ...kiHReview(scopes, ch3, bonds, text), ...fcDesignReview(fcJunctions, ch3, text), ...hingeGuardrails, ...hingeReview(byKind('H'), ch3, units, text), ...fcRnAsymmetryReview(pairedModules, text),
    ...functional, ...cysteineReview(pairedCys, units, sites, bonds, text), ...hybrids, ...crossMabReview(molecule, annotations, scopes, text),
    ...presetStartResidueReview(sites, text)];
  for (const scope of scopes) {
    const platforms = new Set(scope.flatMap(({ segment }) => {
      const role = cfaeRole(segment);
      const preset = role === 'IgG1-405' ? 'cFAE-F405L' : role === 'IgG1-409' ? 'cFAE-K409R'
        : role === 'IgG4-double' ? 'cFAE-F405L-R409K' : undefined;
      return pairingPlatforms(id => id.startsWith('cFAE-') ? id === preset : ruleMatches(segment, id));
    }));
    if (scope.some(({ segment }) => declaresSeed(segment.domain))) platforms.add('SEED');
    const numbers = chainNumbers(scope);
    if (platforms.size > 1) findings.push({ code: 'CH3-PLATFORM-CONFLICT', severity: 'warning', chains: numbers,
      message: text('reviewPlatformStack', 'Review overlapping CH3 pairing designs ({{0}}).', [...platforms].join(' + ')) });
    if (scope.length === 2 && scope.every(({ segment }) => !segment.eu?.evidence?.alternate_reference &&
        segment.eu?.residues.some(r => r.eu === 435 && r.reference === 'H' && r.observed === 'R'))) findings.push({
      code: 'FCRN-BILATERAL-RF', severity: 'warning', chains: numbers,
      message: !scope.every(({ segment }) => ruleMatches(segment, 'RF'))
        ? text('reviewBoth435', 'Both Fc chains carry H435R. Verify FcRn binding.')
        : text('reviewBothRf', 'Both Fc chains carry RF. Verify FcRn binding and pharmacokinetics.') });
  }
  const scoped = findings.filter(item => !item.chains.some(chain => excludedIds.has(chain)));
  scoped.push(...fvReviews);
  for (const chain of chains) {
    const number = chain.chainIndex + 1;
    const variable = chain.segments.filter(({ domain }) => domain.split === undefined && ['VH', 'VHH'].includes(domain.type))
      .map(segment => ({ chain: number, segment }));
    scoped.push(...vh3Review(variable, text));
    if (chain.segments.some(({ domain, eu }) => domain.type === 'CH3' && /^P01860(?:-1)?$/.test(eu?.reference.accession ?? '')
        && !eu?.evidence?.alternate_reference && eu?.residues.some(r => r.eu === 435 && r.reference === 'R' && r.observed === 'R'))) {
      scoped.push({ code: 'PROTEIN-A', chains: [number], sourceUrl: referenceUrls.proteinA,
        message: text('reviewNative435', 'Chain {{0}} carries native R435. Protein A binding may be reduced.', number) });
    }
    if (!excludedIds.has(number)) scoped.push(...reviewConstantDomains(chain, text));
  }
  for (const chain of excludedIds) scoped.push({ code: 'OUT-OF-SCOPE', chains: [chain],
    message: text('reviewOutsideScope', 'Chain {{0}} · IgG2/3 constant region outside engineering scope. Original sequence and declarations retained.', chain) });
  return scoped.map(item => ({ ...item, severity: item.severity ?? (warningCodes.has(item.code) ? 'warning' : 'info') }));
}
