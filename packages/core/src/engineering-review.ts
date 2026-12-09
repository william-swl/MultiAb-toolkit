import { ABML_PRESETS, hasAbmlPreset } from './abml-presets.js';
import type { AbmlMolecule } from './abml-model.js';
import { assembleChains, getDomainLightType, getDomainSubclass } from './chain-sequences.js';
import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import { constantReferenceSite } from './constant-numbering.js';
import { crossMabDetails, diagramCrossMabArms, residueDisulfideDetails } from './crossmab.js';
import type { StructureAnnotations } from './crossmab.js';
import { fcN297Site, reviewChainLiabilities } from './sequence-liabilities.js';
import { reviewDsFv } from './dsfv-review.js';
import { findFcUnits } from './fc-engineering.js';
import { hasFcPresetEdit } from './fc-sequence.js';
import { adjacentFcSite } from './fc-preset-rules.js';
import { HEAVY_REFERENCES } from './sequence-references.js';
import { isNonIggConstant } from './sequence-metadata.js';
import type { EngineeringReview } from './sequence-liabilities.js';

export type { EngineeringReview } from './sequence-liabilities.js';

export function formatEngineeringReview({ code, message, sourceUrl }: EngineeringReview): string {
  return `[${code}] ${message}${sourceUrl ? ` ${sourceUrl}` : ''}`;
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
function evidence(segment: ChainSequenceSegment): string {
  return `${segment.origin === 'aseq' ? segment.source : 'template'} against ${segment.eu?.reference.accession ?? 'the selected reference'}`;
}

function uniqueNote(segment: ChainSequenceSegment, prefix: string): string | undefined {
  const notes = segment.domain.commentGroups.flat().filter(({ key, value }) => key === 'NOTE' && value.trim().startsWith(prefix));
  return notes.length === 1 ? notes[0]?.value.trim().slice(prefix.length) : undefined;
}

function family(segment: ChainSequenceSegment): string | undefined {
  const value = uniqueNote(segment, '@MultiAb:variableFamily=');
  return value && /^(?:IGHV[1-7]|IGKV[1-7]|IGLV(?:[1-9]|10|11))$/.test(value) ? value : undefined;
}

function euResidue(segment: ChainSequenceSegment, position: number): string | undefined {
  return segment.eu?.residues.find(site => site.eu === position)?.observed;
}

type LocatedSegment = { segment: ChainSequenceSegment; chain: number };

function proteinAReview(ch3: readonly LocatedSegment[], vhs: readonly LocatedSegment[],
  vhhs: readonly LocatedSegment[], ihh: readonly LocatedSegment[]): EngineeringReview[] {
  const nativeIgg3 = ch3.filter(({ segment }) => segment.eu?.reference.accession === 'P01860'
    && euResidue(segment, 435) === 'R' && euResidue(segment, 436) === 'F');
  const rf = ch3.filter(site => !nativeIgg3.includes(site)
    && euResidue(site.segment, 435) === 'R' && euResidue(site.segment, 436) === 'F');
  const vh3 = vhs.filter(({ segment }) => family(segment) === 'IGHV3');
  const vhContribution = vh3.length ? `Declared VH3 on ${chainList(vh3)} may support variable-domain binding.` : '';
  const unverified = ch3.filter(({ segment }) => hasAbmlPreset(segment.domain, rfPreset)
    && !rf.some(site => site.segment === segment) && !nativeIgg3.some(site => site.segment === segment));
  const cautions: EngineeringReview[] = unverified.map(({ chain }) => ({ code: 'RF-UNVERIFIED', chains: [chain],
    message: `Chain ${chain} has an RF annotation. EU H435R/Y436F has not been verified for this CH3 sequence.` }));
  if (vhhs.length || ihh.length) {
    const variable = vhhs.length ? `VHH on ${chainList(vhhs)} may contribute to Protein A binding depending on its family and the ligand.` : '';
    const fc = ihh.length ? `IHH-AAA on ${chainList(ihh)} disrupts Fc Protein A binding. Assess the other Fc chain and any variable-domain binding independently.` : '';
    cautions.push({ code: 'PROTEIN-A', chains: chainNumbers([...ihh, ...vhhs, ...vh3]), message: [fc, variable, vhContribution].filter(Boolean).join(' '),
      sourceUrl: referenceUrls.proteinA });
  }
  for (const { chain } of nativeIgg3) {
    cautions.push({ code: 'PROTEIN-A', chains: chainNumbers([{ chain }, ...vh3]), sourceUrl: referenceUrls.proteinA,
      message: [`Chain ${chain} has native IgG3 R435/F436 (P01860). This Fc may bind Protein A weakly depending on the ligand.`, vhContribution].filter(Boolean).join(' ') });
  }
  for (const location of ch3) {
    const { chain, segment } = location;
    const site = segment.eu?.residues.find(site => site.eu === 435 && site.reference === 'H' && 'RAQE'.includes(site.observed) && site.observed);
    if (!rf.includes(location) && !ihh.includes(location) && !segment.eu?.evidence?.alternate_reference && site) {
      cautions.push({ code: 'PROTEIN-A', chains: [chain], sourceUrl: referenceUrls.proteinA,
        message: `Chain ${chain} has Fc EU H435${site.observed} (${evidence(segment)}). Protein A binding by this Fc chain may be reduced.` });
    }
  }
  if (!rf.length) return cautions;
  const other = ch3.filter(site => !rf.includes(site) && rf.some(rfSite => rfSite.chain !== site.chain));
  const native = other.filter(({ segment }) => euResidue(segment, 435) === 'H' && euResidue(segment, 436) === 'Y');
  const knownWeak = other.filter(site => nativeIgg3.includes(site) || ihh.includes(site));
  const unknown = vhs.filter(({ segment }) => !family(segment)?.startsWith('IGHV'));
  const chains = chainNumbers([...rf, ...other, ...vh3, ...unknown, ...vhhs]);
  const describe = ({ chain, segment }: LocatedSegment): string => `chain ${chain} (${evidence(segment)})`;
  const components = [
    `RF at Fc EU 435/436 on ${rf.map(describe).join(', ')}.`,
    chainNumbers(rf).length === 2 && ch3.every(site => rf.includes(site))
      ? 'Neither Fc chain retains the native Protein A binding sites. Fc-mediated binding is expected to be lost.' : '',
    native.length ? `H435/Y436 on ${native.map(describe).join(', ')} may retain Fc binding.` : '',
    knownWeak.length ? `Fc Protein A binding is expected to be weak or lost on ${knownWeak.map(describe).join(', ')}.` : '',
    rf.some(site => !ch3.some(candidate => candidate.chain !== site.chain)) || other.length > native.length + knownWeak.length
      ? 'Protein A contribution from other Fc chains is unresolved.' : '',
    vhContribution,
    vhhs.length ? `VHH on ${chainList(vhhs)} may also support variable-domain binding.` : '',
    unknown.length ? 'Variable-domain contribution is unresolved for VH regions without a declared family.' : '',
    'Whole-molecule Protein A binding depends on the construct and ligand.',
  ];
  cautions.push({ code: 'RF-PROTEIN-A', chains, message: components.filter(Boolean).join(' '), sourceUrl: referenceUrls.proteinA });
  return cautions;
}

function proteinLReview({ chain, segment }: LocatedSegment): EngineeringReview {
  const geneFamily = family(segment);
  const type = getDomainLightType(segment.domain);
  const conflict = geneFamily?.startsWith('IGHV') || (type === 'lambda' && geneFamily?.startsWith('IGKV')) ||
    (type === 'kappa' && geneFamily?.startsWith('IGLV'));
  let message = 'Protein L assessment is unresolved. It depends on the VL family and the ligand.';
  if (!conflict && /^IGKV[134]$/.test(geneFamily ?? '')) {
    message = `Declared ${geneFamily} is in a V-kappa family reported to bind native Protein L. Actual binding depends on the construct and ligand.`;
  } else if (!conflict && (geneFamily === 'IGKV2' || geneFamily?.startsWith('IGLV') || type === 'lambda')) {
    message = `Declared ${geneFamily ?? 'V-lambda'} is outside the reported V-kappa 1/3/4 family pattern for native Protein L.`;
  }
  return { code: 'PROTEIN-L', chains: [chain], message: `Chain ${chain} VL. ${message}`, sourceUrl: referenceUrls.proteinL };
}

function chainNumbers(sites: readonly Pick<LocatedSegment, 'chain'>[]): number[] {
  return [...new Set(sites.map(({ chain }) => chain))].sort((a, b) => a - b);
}

function chainList(sites: readonly LocatedSegment[]): string {
  return chainNumbers(sites).map(chain => `chain ${chain}`).join(', ');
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
  return ['DD–KK', 'ART-Ig'][charge];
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
    const exchange409 = hasResidue(409, 'K', 'R');
    if (f405l !== exchange409) return f405l ? 'IgG1-405' : 'IgG1-409';
  }
  return undefined;
}

function hasComplementaryCfae(a: ChainSequenceSegment, b: ChainSequenceSegment): boolean {
  const roles = [cfaeRole(a), cfaeRole(b)];
  return roles.includes('IgG1-405') && roles.includes('IgG1-409')
    || roles.includes('IgG4-WT') && roles.includes('IgG4-double');
}

function kiHReview(scopes: readonly LocatedSegment[][], ch3: readonly LocatedSegment[],
  bonds: ReturnType<typeof residueDisulfideDetails>): EngineeringReview[] {
  const legacy = ch3.filter(({ segment }) => ['S354C/Y349C', 'Y349C/S354C'].includes(uniqueNote(segment, '@MultiAb:kihDisulfide=') ?? ''));
  const presets = ABML_PRESETS.filter(preset => preset.id === 'KIH-S354C' || preset.id === 'KIH-Y349C');
  const requested = ch3.filter(({ segment }) => presets.some(preset => hasFcPresetEdit(segment.domain, preset.id)
    || hasAbmlPreset(segment.domain, preset)));
  // Older files recorded the design without an Fc pair. Keep the legacy unique-chain fallback.
  const unpairedLegacy = legacy.filter(site => !scopes.some(scope => scope.includes(site) && scope.some(other => other.chain !== site.chain)));
  const scopedLegacy = legacy.filter(site => !unpairedLegacy.includes(site));
  const checks = scopes.map(scope => ({ scope, requests: [...requested, ...scopedLegacy] }));
  if (unpairedLegacy.length) checks.push({ scope: [...ch3], requests: unpairedLegacy });
  return checks.flatMap(({ scope, requests }) => {
    const marked = requests.filter(site => scope.includes(site));
    const pairs = scope.flatMap(left => scope.flatMap(right => {
      if (left.chain === right.chain || !matches(left.segment, { 354: 'C' }) || !matches(right.segment, { 349: 'C' })) return [];
      const design = fcPairDesign(left.segment, right.segment);
      if (!design) return [];
      return [{ left, right, design, reverse: design === 'KiH' && matches(left.segment, hole) }];
    }));
    const pair = pairs.length === 1 && marked.every(site => site === pairs[0]!.left || site === pairs[0]!.right) ? pairs[0] : undefined;
    if (!marked.length && !pair) return [];
    let message = 'The selected KiH disulfide design lacks a uniquely resolved S354C/Y349C pair on distinct chains with complementary KiH or charge designs.';
    if (pair) {
      const endpoint = (site: LocatedSegment, eu: number) => site.segment.eu?.residues.find(row => row.eu === eu)?.chainPosition;
      const left = endpoint(pair.left, 354);
      const right = endpoint(pair.right, 349);
      const supported = bonds.some(bond => bond.bond.evidence !== 'predicted' && (
        bond.leftChain === pair.left.chain - 1 && bond.leftPosition === left && bond.rightChain === pair.right.chain - 1 && bond.rightPosition === right
        || bond.rightChain === pair.left.chain - 1 && bond.rightPosition === left && bond.leftChain === pair.right.chain - 1 && bond.leftPosition === right));
      message = `Both cysteine sites of the ${pair.reverse ? 'reverse ' : ''}${pair.design} design are present on distinct chains (EU S354C/Y349C). ${supported ? 'Residue-level connectivity is annotated.' : 'Connectivity is unconfirmed.'}`;
    }
    return [{ code: 'KIH-DISULFIDE', chains: chainNumbers(pair ? [pair.left, pair.right] : marked), message, sourceUrl: referenceUrls.enhancedKiH }];
  });
}

function isIgG4(segment: ChainSequenceSegment): boolean {
  const accession = segment.eu?.reference.accession;
  return ['P01861', 'P01861-1'].includes(accession ?? '') && !segment.eu?.evidence?.alternate_reference
    || getDomainSubclass(segment.domain) === 'IgG4'
    || segment.domain.type === 'H' && segment.sequence != null && [HEAVY_REFERENCES.IgG4.H.sequence, 'ESKYGPPCPPCPA'].includes(segment.sequence);
}

function hinge228(segment: ChainSequenceSegment): string | undefined {
  return euResidue(segment, 228)
    ?? (['ESKYGPPCPSCPA', 'ESKYGPPCPPCPA'].includes(segment.sequence ?? '') ? segment.sequence?.[9] : undefined);
}

function hingeReview(hinges: readonly LocatedSegment[], ch3: readonly LocatedSegment[], units: ReturnType<typeof findFcUnits>): EngineeringReview[] {
  const igg4 = hinges.filter(({ segment }) => isIgG4(segment));
  const notes: EngineeringReview[] = igg4.flatMap(({ segment, chain }) => {
    const residue = hinge228(segment);
    if (residue !== 'S' && residue !== 'P') return [];
    const note = residue === 'P' ? 'EU P228 replaces the reference serine with proline. The hinge disulfide count requires connectivity evidence.'
      : 'EU S228 is present. Review Fab-arm exchange where the product requires stable arm pairing.';
    return [{ code: 'IGG4-HINGE', chains: [chain], message: `Chain ${chain} IgG4 hinge (${evidence(segment)}). ${note}`,
      sourceUrl: referenceUrls.subclasses }];
  });
  for (const { segment, chain } of ch3) {
    if (!isIgG4(segment)) continue;
    const residue = euResidue(segment, 409);
    if (!residue || !/^[ACDEFGHIKLMNPQRSTVWY]$/.test(residue)) continue;
    notes.push({ code: 'IGG4-CH3', chains: [chain], sourceUrl: referenceUrls.subclasses,
      message: `Chain ${chain} IgG4 CH3 EU ${residue}409. ${residue === 'R'
        ? 'Native Arg409 contributes to Fab-arm exchange.' : `R409${residue} changes the CH3 interface. Assess pairing and Fab-arm exchange in this construct.`}` });
  }
  for (const { chains } of units) {
    const paired = igg4.filter(site => chains.includes(site.chain - 1));
    if (paired.length === 2 && paired[0]!.chain !== paired[1]!.chain && paired.some(site => hinge228(site.segment) === 'P')
      && paired.some(site => hinge228(site.segment) === 'S')) {
      notes.push({ code: 'IGG4-HINGE', chains: chainNumbers(paired), sourceUrl: referenceUrls.subclasses,
        message: 'The paired IgG4 hinges have asymmetric S228P. Review disulfide connectivity and Fab-arm exchange.' });
    }
  }
  return notes;
}

function fcRnReview(sites: readonly LocatedSegment[], ihh: readonly LocatedSegment[], enhanceAdcc: boolean): EngineeringReview[] {
  const reviews: EngineeringReview[] = [];
  for (const { segment, chain } of sites) {
    for (const [id, residues, label] of [
      ['YTE', { 252: 'Y', 254: 'T', 256: 'E' }, 'M252Y/S254T/T256E'],
      ['LS', { 428: 'L', 434: 'S' }, 'M428L/N434S'],
    ] as const) {
      if (segment.domain.type !== (id === 'YTE' ? 'CH2' : 'CH3') || !matches(segment, residues)) continue;
      const effector = enhanceAdcc ? ' An enhanced ADCC goal is declared. Measure effector activity in this construct.' : '';
      reviews.push({ code: 'FCRN-DESIGN', chains: [chain], sourceUrl: referenceUrls[id],
        message: `Chain ${chain} ${id}, EU ${label} (${evidence(segment)}). This signature is used to modify FcRn binding. ADCC, thermal stability, and half-life require construct-specific evidence.${effector}` });
    }
  }
  for (const { chain } of ihh) reviews.push({ code: 'FCRN-DESIGN', chains: [chain], sourceUrl: referenceUrls.IHH,
    message: `Chain ${chain} IHH-AAA, EU I253A/H310A/H435A. This signature reduces FcRn binding and can shorten half-life.` });
  for (const chain of chainNumbers(sites)) {
    const local = sites.filter(site => site.chain === chain);
    const altered = local.flatMap(({ segment }) => segment.eu?.residues.filter(site =>
      (site.eu === 253 && site.reference === 'I' || site.eu === 310 && site.reference === 'H') && site.observed === 'A'
      || site.eu === 435 && site.reference === 'H' && /^[AQ]$/.test(site.observed)) ?? []);
    if (!altered.length) continue;
    const complete = ihh.some(site => site.chain === chain);
    const names = [...new Set(altered.map(({ reference, eu, observed }) => `${reference}${eu}${observed}`))];
    if (!complete) reviews.push({ code: 'FCRN-DESIGN', chains: [chain], sourceUrl: referenceUrls.IHH,
      message: `Chain ${chain} FcRn interface substitutions ${names.join('/')}. These sites may reduce FcRn binding. Verify the net effect in the assembled molecule.` });
    if (local.some(({ segment }) => segment.domain.type === 'CH2' && matches(segment, { 252: 'Y', 254: 'T', 256: 'E' })
      || segment.domain.type === 'CH3' && matches(segment, { 428: 'L', 434: 'S' }))) {
      reviews.push({ code: 'FCRN-CONFLICT', chains: [chain], sourceUrl: referenceUrls.IHH,
        message: `Chain ${chain} combines YTE or LS with ${complete ? 'IHH-AAA' : names.join('/')}. Verify the net effect on FcRn binding and half-life.` });
    }
  }
  return reviews;
}

function effectorReview(molecule: AbmlMolecule, ch2: readonly LocatedSegment[], fc: readonly LocatedSegment[],
  hinges: readonly LocatedSegment[], declaredAdcc: boolean): EngineeringReview[] {
  const cdc: EngineeringReview[] = [];
  const adcc = ch2.filter(({ segment }) => matches(segment, { 239: 'D', 332: 'E' }));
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
    const cdcSites = [[322, 'K', 'A'], [329, 'P', 'G'], [331, 'P', 'S']] as const;
    const numbering = segment.eu;
    const suppressed = numbering && !numbering.evidence?.alternate_reference ? cdcSites.flatMap(([eu, from, to]) => {
      const site = numbering.residues.find(residue => residue.eu === eu);
      const expected = constantReferenceSite(numbering.reference.accession, 'CH2', eu);
      return expected?.reference === from && site?.reference === from && site.observed === to ? [`${from}${eu}${to}`] : [];
    }) : [];
    if (suppressed.length) cdc.push({ code: 'CDC-DESIGN', chains: [chain],
      message: `Chain ${chain} carries ${suppressed.join('/')} at sites associated with reduced C1q binding or CDC. Verify complement activity for this construct.` });
    const signatures = [
      ...(lowerHinge ? [igg4 ? 'FALA' : sigma ? 'IgG1σ' : lalaga ? 'LALAGA' : lalapg ? 'LALAPG' : 'LALA'] : []),
      ...(/^[GASR]$/.test(p329) && !lalapg ? [`P329${p329}`] : []),
      ...(tm ? ['TM (L234F/L235E/P331S)'] : []),
      ...(pva ? ['PVA-ΔG236'] : []),
      ...(!tm && matches(segment, { 235: 'E' }) ? [peHinge ? 'IgG4-PE (S228P/L235E)' : 'L235E'] : []),
      ...(matches(segment, { 265: 'A' }) ? ['D265A'] : []),
      ...(matches(segment, { 236: 'R', 328: 'R' }) ? ['G236R/L328R'] : []),
      ...(missingGlycanSite && /^[ACDEFGHIKLMPQRSTVWY]$/.test(n297) ? [`N297${n297}`] : []),
      ...(missingGlycanSite && matches(segment, { 298: 'P' }) ? ['S298P'] : []),
      ...(missingGlycanSite && /^[ACDEFGHIKLMNPQRVWY]$/.test(t299) ? [`T299${t299}`] : []),
    ];
    return signatures.length ? [{ chain, description: `chain ${chain} ${signatures.join('/')}` }] : [];
  });
  const igg4 = fc.filter(({ segment }) => isIgG4(segment));
  const igg2 = fc.filter(({ segment }) => segment.eu?.evidence?.reference === 'P01859'
    && !segment.eu.evidence.alternate_reference);
  const findings = [
    ...silenced.map(site => site.description),
    ...(igg4.length ? [`IgG4 Fc on ${chainList(igg4)}`] : []),
    ...(igg2.length ? [`IgG2 Fc with typically low ADCC on ${chainList(igg2)}`] : []),
  ];
  const enhanced = adcc.map(({ segment, chain }) => {
    const name = matches(segment, { 236: 'A', 330: 'L' }) ? 'GASDALIE' : matches(segment, { 330: 'L' }) ? 'DLE' : 'SDIE';
    return `chain ${chain} ${name}`;
  });
  if (findings.length && (declaredAdcc || enhanced.length)) cdc.push({ code: 'EFFECTOR-CONFLICT', chains: chainNumbers([...silenced, ...igg4, ...igg2, ...adcc]),
    message: `${declaredAdcc ? 'ENHANCEADCC' : enhanced.join(', ')} conflicts with ${findings.join(', ')}. Review the effector goal for this construct.` });
  return cdc;
}

function crossMabReview(molecule: AbmlMolecule, annotations: StructureAnnotations | undefined, scopes: readonly LocatedSegment[][]): EngineeringReview[] {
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
    const leadsToFc = ({ chain, index }: typeof ch1) => molecule.chains[chain]!.domains.slice(index + 1)
      .some(domain => domain.type === 'CH2' || domain.type === 'CH3');
    const ch1OnFc = leadsToFc(ch1);
    const clOnFc = leadsToFc(cl);
    const crossed = annotated.has(ch1.domain.id!) || ch1Variable === 'VL' || clOnFc && !ch1OnFc;
    return [{ crossed, chain: clOnFc && !ch1OnFc || !ch1OnFc && !clOnFc && ch1Variable === 'VL' ? cl.chain : ch1.chain,
      other: cl.chain, ch1: ch1.chain }];
  });
  const crossed = fabs.filter(fab => fab.crossed);
  const notes: EngineeringReview[] = annotatedArms.flatMap(({ arm, ch1, cl }) => arm.upper === '' && arm.hingeSequence.startsWith('EPKSC')
    ? [{ code: 'CROSSMAB-UPPER-HINGE', chains: [ch1.chain + 1, cl.chain + 1].sort((a, b) => a - b),
      message: 'The crossed IgG1 arm retains EPKSC on the long chain. Review availability of an interchain cysteine on the short chain.',
      sourceUrl: referenceUrls.crossMab }]
    : []);
  if (!crossed.length) return notes;
  const chains = [...new Set(crossed.flatMap(({ ch1, other }) => [ch1 + 1, other + 1]))].sort((a, b) => a - b);
  if (crossed.length > 1 && crossed.length === fabs.length) notes.push({ code: 'CROSSMAB-SYMMETRY', chains,
    message: 'All Fab arms are crossed, restoring symmetry. Review the intended light-chain pairing.', sourceUrl: referenceUrls.crossMab });
  const hasDesign = (scope: readonly LocatedSegment[], chain: number) => scope.some(left => left.chain === chain && scope.some(right => {
    if (left.chain === right.chain) return false;
    const a = left.segment.domain.modifiers;
    const b = right.segment.domain.modifiers;
    return hasComplementaryCfae(left.segment, right.segment) || fcPairDesign(left.segment, right.segment)
      || a.includes('>') && b.includes('@') || a.includes('@') && b.includes('>')
      || a.includes('+') && b.includes('_') || a.includes('_') && b.includes('+');
  }));
  if (crossed.some(({ chain }) => !scopes.some(scope => hasDesign(scope, chain + 1)))) {
    notes.push({ code: 'CROSSMAB-FC-PAIRING', chains, message: 'A CrossMab arm lacks an associated complementary Fc heterodimer design. Review heavy-chain pairing.',
      sourceUrl: referenceUrls.crossMab });
  }
  return notes;
}

/** Read-only annotations for assembled chains and supplied evidence. */
export function reviewAntibodyEngineering(molecule: AbmlMolecule, annotations?: StructureAnnotations,
  chains: readonly ChainSequence[] = assembleChains(molecule)): EngineeringReview[] {
  const sites = chains.flatMap(({ chainIndex, segments }) => segments.map(segment => ({ chain: chainIndex + 1, segment })));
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
  const ihh = fcJunctions.filter(({ left, right }) => matches(left.segment, { 253: 'A', 310: 'A' })
    && matches(right.segment, { 435: 'A' })).map(({ right }) => right);
  const hybrids: EngineeringReview[] = fcJunctions.flatMap(({ left, right }) => {
    if (!left.segment.eu || !right.segment.eu || isIgG4(left.segment) === isIgG4(right.segment)) return [];
    const accessions = [left.segment, right.segment].map(site => site.eu!.reference.accession.replace(/-1$/, ''));
    if (!accessions.every(accession => ['P01857', 'Y14737', 'P01859', 'P01860', 'P01861'].includes(accession))
      || !accessions.includes('P01861') || left.segment.eu.evidence?.alternate_reference || right.segment.eu.evidence?.alternate_reference) return [];
    const positions = [left.segment, right.segment].flatMap(site => site.eu!.residues.filter(residue => residue.eu === 341));
    const boundary = left.segment.origin === 'reference' && right.segment.origin === 'reference'
      ? 'The template projection includes EU G341 once.' : positions.length === 1 && positions[0]?.observed === 'G'
      ? 'Numbering shows one EU G341.' : 'Review the supplied junction for a missing or duplicated EU G341.';
    const partner = accessions.includes('P01859') ? 'IgG2' : accessions.includes('P01860') ? 'IgG3' : 'IgG1';
    return [{ code: 'HYBRID-FC-BOUNDARY', chains: [right.chain], message: `Chain ${right.chain} joins ${partner} and IgG4 Fc references. ${boundary}` }];
  });
  const enhancedAdcc = sites.some(({ segment }) => segment.domain.commentGroups.flat().some(({ key, value }) =>
    key === 'MOD' && value.trim().toUpperCase() === 'ENHANCEADCC'));
  const bonded = new Map<number, Set<number>>();
  function addBondEndpoint(chain: number, position: number): void {
    const positions = bonded.get(chain) ?? new Set<number>();
    positions.add(position);
    bonded.set(chain, positions);
  }
  for (const { arm, ch1, cl, bondPositions } of crossMabDetails(molecule, annotations)) {
    if (arm.bond !== 'annotated' || !bondPositions) continue;
    addBondEndpoint(ch1.chain, bondPositions.ch1);
    addBondEndpoint(cl.chain, bondPositions.cl);
  }
  const bonds = residueDisulfideDetails(molecule, annotations);
  for (const { bond, leftChain, leftPosition, rightChain, rightPosition } of bonds) {
    if (bond.evidence === 'predicted' || bond.left.sequence[bond.left.position - 1] !== 'C' || bond.right.sequence[bond.right.position - 1] !== 'C') continue;
    addBondEndpoint(leftChain, leftPosition);
    addBondEndpoint(rightChain, rightPosition);
  }
  return [...proteinAReview(ch3, byKind('VH'), byKind('VHH'), ihh), ...byKind('VL').map(proteinLReview),
    ...kiHReview(scopes, ch3, bonds), ...hingeReview(byKind('H'), ch3, units), ...fcRnReview(fc, ihh, enhancedAdcc),
    ...effectorReview(molecule, ch2, fc, byKind('H'), enhancedAdcc), ...hybrids, ...crossMabReview(molecule, annotations, scopes),
    ...reviewDsFv(chains), ...chains.flatMap(chain => reviewChainLiabilities(chain, bonded.get(chain.chainIndex)))];
}
