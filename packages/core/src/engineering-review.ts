import { ABML_PRESETS, hasAbmlPreset } from './abml-presets.js';
import type { AbmlMolecule } from './abml-model.js';
import { assembleChains, getDomainLightType, getDomainSubclass } from './chain-sequences.js';
import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import { crossMabDetails } from './crossmab.js';
import type { StructureAnnotations } from './crossmab.js';
import { reviewChainLiabilities } from './sequence-liabilities.js';
import { reviewDsFv } from './dsfv-review.js';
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

function proteinAReview(ch3: readonly LocatedSegment[], vhs: readonly LocatedSegment[]): EngineeringReview[] {
  const rf = ch3.filter(({ segment }) => euResidue(segment, 435) === 'R' && euResidue(segment, 436) === 'F');
  const unverified = ch3.filter(({ segment }) => hasAbmlPreset(segment.domain, rfPreset) && !rf.some(site => site.segment === segment));
  const cautions: EngineeringReview[] = unverified.map(({ chain }) => ({ code: 'RF-UNVERIFIED', chains: [chain],
    message: `Chain ${chain} has an RF annotation. EU H435R/Y436F has not been verified for this CH3 sequence.` }));
  if (!rf.length) return cautions;
  const other = ch3.filter(site => !rf.includes(site) && rf.some(rfSite => rfSite.chain !== site.chain));
  const native = other.filter(({ segment }) => euResidue(segment, 435) === 'H' && euResidue(segment, 436) === 'Y');
  const vh3 = vhs.filter(({ segment }) => family(segment) === 'IGHV3');
  const unknown = vhs.filter(({ segment }) => !family(segment)?.startsWith('IGHV'));
  const chains = [...new Set([...rf, ...other, ...vh3, ...unknown].map(site => site.chain))].sort((a, b) => a - b);
  const describe = ({ chain, segment }: LocatedSegment): string => `chain ${chain} (${evidence(segment)})`;
  const components = [
    `RF at Fc EU 435/436 on ${rf.map(describe).join(', ')}.`,
    native.length ? `H435/Y436 on ${native.map(describe).join(', ')} may retain Fc binding.` : '',
    rf.some(site => !ch3.some(candidate => candidate.chain !== site.chain)) || other.length > native.length
      ? 'Protein A contribution from other Fc chains is unresolved.' : '',
    vh3.length ? `Declared VH3 on ${vh3.map(({ chain }) => `chain ${chain}`).join(', ')} may support variable-domain binding.` : '',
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

function kiHReview(ch3: readonly LocatedSegment[]): EngineeringReview[] {
  const requested = ch3.filter(({ segment }) => uniqueNote(segment, '@MultiAb:kihDisulfide=') === 'S354C/Y349C');
  if (!requested.length) return [];
  const knobs = ch3.filter(({ segment }) => euResidue(segment, 366) === 'W' && euResidue(segment, 354) === 'C');
  const holes = ch3.filter(({ segment }) => euResidue(segment, 366) === 'S' && euResidue(segment, 368) === 'A' &&
    euResidue(segment, 407) === 'V' && euResidue(segment, 349) === 'C');
  const pair = knobs.length === 1 && holes.length === 1 && knobs[0]!.chain !== holes[0]!.chain &&
    requested.every(site => site === knobs[0] || site === holes[0]);
  const chains = [...new Set([...(pair ? [...knobs, ...holes] : requested)].map(site => site.chain))];
  const message = pair ? 'Both cysteine sites of the selected KiH design are present on distinct chains. Connectivity is unconfirmed.'
    : 'The selected KiH disulfide design lacks a uniquely resolved S354C knob and Y349C hole on distinct chains.';
  return [{ code: 'KIH-DISULFIDE', chains, message, sourceUrl: referenceUrls.enhancedKiH }];
}

function hingeReview(hinges: readonly LocatedSegment[]): EngineeringReview[] {
  return hinges.flatMap(({ segment, chain }) => {
    if (getDomainSubclass(segment.domain) !== 'IgG4') return [];
    const residue = euResidue(segment, 228);
    if (residue !== 'S' && residue !== 'P') return [];
    const note = residue === 'P' ? 'EU P228 replaces the reference serine with proline. The hinge disulfide count requires connectivity evidence.'
      : 'EU S228 is present. Review Fab-arm exchange where the product requires stable arm pairing.';
    const message = `Chain ${chain} IgG4 hinge (${evidence(segment)}). ${note}`;
    return [{ code: 'IGG4-HINGE', chains: [chain], message, sourceUrl: referenceUrls.subclasses }];
  });
}

function fcRnReview(sites: readonly LocatedSegment[], enhanceAdcc: boolean): EngineeringReview[] {
  const reviews: EngineeringReview[] = [];
  for (const { segment, chain } of sites) {
    for (const id of ['YTE', 'LS'] as const) {
      if (!segment.changes.some(change => change.presetId === id) || !segment.eu?.residues.length) continue;
      const sites = segment.changes.filter(change => change.presetId === id).map(({ from, eu, to }) => `${from}${eu}${to}`).join('/');
      const effector = enhanceAdcc ? ' An enhanced ADCC goal is declared. Measure effector activity in this construct.' : '';
      reviews.push({ code: 'FCRN-DESIGN', chains: [chain], sourceUrl: referenceUrls[id],
        message: `Chain ${chain} ${id}, EU ${sites} (${evidence(segment)}). This signature is used to modify FcRn binding. ADCC, thermal stability, and half-life require construct-specific evidence.${effector}` });
    }
  }
  return reviews;
}

/** Read-only annotations for assembled chains and supplied evidence. */
export function reviewAntibodyEngineering(molecule: AbmlMolecule, annotations?: StructureAnnotations,
  chains: readonly ChainSequence[] = assembleChains(molecule)): EngineeringReview[] {
  const sites = chains.flatMap(({ chainIndex, segments }) => segments.map(segment => ({ chain: chainIndex + 1, segment })));
  const byKind = (kind: string): LocatedSegment[] => sites.filter(({ segment }) => segment.domain.type === kind && segment.domain.split === undefined);
  const ch3 = byKind('CH3');
  const enhancedAdcc = sites.some(({ segment }) => segment.domain.commentGroups.flat().some(({ key, value }) =>
    key === 'MOD' && value.trim().toUpperCase() === 'ENHANCEADCC'));
  const bonded = new Map<number, Set<number>>();
  for (const { arm, ch1, cl, bondPositions } of crossMabDetails(molecule, annotations)) {
    if (arm.bond !== 'annotated' || !bondPositions) continue;
    for (const [chain, position] of [[ch1.chain, bondPositions.ch1], [cl.chain, bondPositions.cl]] as const) {
      const positions = bonded.get(chain) ?? new Set<number>();
      positions.add(position);
      bonded.set(chain, positions);
    }
  }
  return [...proteinAReview(ch3, byKind('VH')), ...byKind('VL').map(proteinLReview), ...kiHReview(ch3), ...hingeReview(byKind('H')),
    ...fcRnReview([...byKind('CH2'), ...ch3], enhancedAdcc), ...reviewDsFv(chains),
    ...chains.flatMap(chain => reviewChainLiabilities(chain, bonded.get(chain.chainIndex)))];
}
