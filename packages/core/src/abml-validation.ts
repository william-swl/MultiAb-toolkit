import { pairingPlatforms, declaresSeed } from './fc-preset-rules.js';
import { ABML_PRESETS, areExclusiveAbmlPresets, hasAbmlPreset } from './abml-presets.js';
import { isDomainModifierAllowed, isPossibleGlycanDomain, supportsDomainSpecificity } from './abml-model.js';
import { ABML_COMMENT_KEYS, ABML_DOMAIN_TYPES, ABML_MODIFIERS } from './abml-model.js';
import type { AbmlDiagnostic, AbmlDomain, AbmlMolecule, AbmlSpan } from './abml-model.js';

/** Adjacent VH/VL that declared pairing partners belong to one Fv only when they point at each other. */
function isSameFv(left: Pick<AbmlDomain, 'id' | 'partners'>, right: Pick<AbmlDomain, 'id' | 'partners'>): boolean {
  if (!left.partners.length || !right.partners.length) return true;
  return left.id !== undefined && right.partners.includes(left.id) || right.id !== undefined && left.partners.includes(right.id);
}

const domainTypes = new Set<string>([...ABML_DOMAIN_TYPES, 'CH5']);
const commentKeys = new Set<string>([...ABML_COMMENT_KEYS, 'CLASS']);
const modifiersAllowed = new Set<string>(ABML_MODIFIERS);
const integer = (value: number, min: number) => Number.isSafeInteger(value) && value >= min;

const modTerms = new Set([
  'ENHANCEFCRN', 'ENHANCEADCC', 'STRANDEXCHANGE', 'DISULPHIDE', 'DISULFIDE',
  'REDUCEFCRN', 'ENHANCEFCGR', 'ENHANCEFCGR2B', 'ENHANCECDC',
  'REMDISULPHIDE', 'REMDISULFIDE', 'PI', 'HEXAMER', 'NOFCGR',
  'NOPROTEINA', 'NOOX', 'NOADCC', 'NOCDC', 'NOADCP', 'NOADCCCDC', 'NOGLYCOS',
  'NOADE', 'NOAGG', 'NOPROT', 'REMCYS', 'STABILIZATION', 'AFFINITY', 'OTHER',
]);
const extraTypes = new Set(['ZIPPER', 'FUSION', 'PAYLOAD', 'OTHER']);
const chemicalTypes = new Set(['OPDM', 'SPDP', 'SMCC', 'OTHER']);

/** Parts from one chain must cover each ordinal in 1…n exactly once. */
export function isCompleteAbmlSplit(parts: readonly AbmlDomain[]): boolean {
  return parts.length >= 2 && new Set(parts.map(({ split }) => split)).size === parts.length
    && parts.every(({ split, type, id }) => id !== undefined && id === parts[0]?.id && type === parts[0]?.type
      && split !== undefined && integer(split, 1) && split <= parts.length);
}

export function abmlDeclaredLengthMismatch(parts: readonly AbmlDomain[], sequenceLength: number): boolean {
  const lengths = parts.map(part => Number(part.commentGroups.flat().find(({ key }) => key === 'LENGTH')?.value));
  return lengths.every(length => integer(length, 1)) && lengths.reduce((sum, length) => sum + length, 0) !== sequenceLength;
}

// Preserve mode also supports syntax examples that reference domains outside the snippet.
export function validateAbmlSyntax(molecule: AbmlMolecule): AbmlDiagnostic[] {
  const diagnostics: AbmlDiagnostic[] = [];
  const report = (code: string, message: string, span: AbmlSpan) => {
    diagnostics.push({ code, message, span, severity: 'error' });
  };
  for (const entry of molecule.chains) {
    if (!entry.domains.length) report('empty-chain', 'A chain must contain a domain', entry.span);
    for (const domain of entry.domains) {
      const { id, split, type, span, modifiers, partners, disulfides } = domain;
      if (!domainTypes.has(type)) report('unknown-domain', `Unknown domain type: ${type}`, span);
      if (split !== undefined && !integer(split, 1)) report('invalid-split', 'Split index must be a positive safe integer', span);
      if (id !== undefined && !integer(id, 1)) report('invalid-id', 'Domain ID must be a positive safe integer', span);
      if (domain.specificity !== undefined && !/^[a-z]+$/i.test(domain.specificity)) report('invalid-specificity', 'Specificity must contain letters only', span);
      if (domain.specificity !== undefined && !supportsDomainSpecificity(type)) report('invalid-specificity', `${type} does not support specificity`, span);
      if (modifiers.some((flag) => !modifiersAllowed.has(flag))) report('invalid-modifier', 'Unknown modification symbol', span);
      if (id === undefined && partners.length) report('unnumbered-partner', 'Domains with partners require an explicit ID', span);
      if (id === undefined && disulfides.length) report('unnumbered-disulfide', 'Disulfide counts require a domain reference', span);
      if (disulfides.length && disulfides.length !== partners.length) {
        report('disulfide-count', 'The number of disulfide values must match the partner list', span);
      }
      if (partners.some((partner) => !integer(partner, 1))) report('invalid-partner', 'Partner IDs must be positive safe integers', span);
      if (disulfides.some((count) => !integer(count, 0))) report('invalid-disulfide', 'Disulfide counts must be nonnegative safe integers', span);
      for (const group of domain.commentGroups) {
        if (!group.length) report('empty-comment-group', 'A comment group must contain an entry', span);
        for (const comment of group) {
          if (!commentKeys.has(comment.key)) report('unknown-comment-key', `Unknown comment keyword: ${comment.key}`, comment.span);
          const reserved = comment.key === 'NOTE' ? /]/ : /[,\]]/;
          if (reserved.test(comment.value)) report('reserved-comment-character', `${comment.key} cannot contain ${comment.key === 'NOTE' ? ']' : ', or ]'}`, comment.span);
        }
      }
    }
  }
  for (const sequence of molecule.sequences) {
    if (sequence.kind !== 'ASEQ' && sequence.kind !== 'DSEQ') report('invalid-sequence-kind', 'Expected ASEQ or DSEQ', sequence.span);
    if (sequence.kind === 'DSEQ') {
      if (!/^[ACGTRYKMSWBDHVN]+$/i.test(sequence.value)) report('invalid-sequence', 'DSEQ must use IUPAC DNA bases', sequence.span);
    } else if (!/^[a-z]+$/i.test(sequence.value)) report('invalid-sequence', 'Sequence must contain letters only', sequence.span);
    if (!integer(sequence.id, 1)) report('invalid-sequence-id', 'Sequence ID must be a positive safe integer', sequence.span);
  }
  return diagnostics;
}

export function hasFvSpecificityMismatch(first: AbmlDomain, second: AbmlDomain): boolean {
  const fv = first.type === 'VH' && second.type === 'VL' || first.type === 'VL' && second.type === 'VH';
  const a = first.specificity?.toLowerCase();
  const b = second.specificity?.toLowerCase();
  return fv && !!a && !!b && !Array.from(a).some(letter => b.includes(letter));
}

export function groupDomainSpecificity(parts: readonly AbmlDomain[]): string | undefined {
  return [...new Set(parts.flatMap(part => [...(part.specificity?.toLowerCase() ?? '')]))].sort().join('') || undefined;
}

const reversedDomainOrders = new Set(['CH3:CH2', 'CL:VL', 'CH1:VH']);
const unusualDomainPairs = new Set(['CH3:VH', 'VH:VHH', 'VHH:VL']);
const sameInterfaceModifiers = ['>', '@', '+', '_'] as const;

export function validateAbml(molecule: AbmlMolecule): AbmlDiagnostic[] {
  const diagnostics = validateAbmlSyntax(molecule);
  const report = (code: string, message: string, span: AbmlSpan, severity: AbmlDiagnostic['severity'] = 'error') => {
    diagnostics.push({ code, message, span, severity });
  };

  const ids = new Map<number, { chain: number; parts: AbmlDomain[]; splits: Set<number> }>();
  for (const [chain, entry] of molecule.chains.entries()) {
    for (const [index, domain] of entry.domains.entries()) {
      const { id, split, type, span } = domain;
      if (type === 'VH' && entry.domains[index + 1]?.type === 'CH1' && index >= 1 && entry.domains[index - 1]?.type === 'CH3') {
        report('unusual-domain-order', 'A Fab follows CH3 directly. Review the position of VH–CH1 and any connecting linker.', span, 'warning');
      } else if (type === 'VH' && index === 1 && entry.domains[0]?.type === 'CH3') {
        report('unusual-domain-order', 'A chain begins with CH3 immediately followed by VH. Review the domain order.', span, 'warning');
      }
      const next = entry.domains[index + 1];
      if (next && reversedDomainOrders.has(`${type}:${next.type}`)) {
        report('unusual-domain-order', `Review the N-to-C order ${type}–${next.type}.`, span, 'warning');
      }
      if (type === 'CHS' && next || type === 'J' && entry.domains.length > 1) {
        report('unusual-domain-order', type === 'CHS' ? 'CHS is expected at the C terminus.' : 'J is expected on a separate chain.', span, 'warning');
      }
      if (next && (type === 'VH' && next.type === 'VL' || type === 'VL' && next.type === 'VH') && isSameFv(domain, next)) {
        report('zero-length-fv-linker', `The ${type}–${next.type} junction has no intervening linker.`, span, 'warning');
      }
      if (split !== undefined && id === undefined) report('unnumbered-split', 'Split domains require an explicit ID', span);
      if (id === undefined) continue;
      const group = ids.get(id);
      if (!group) {
        ids.set(id, { chain, parts: [domain], splits: new Set(split === undefined ? [] : [split]) });
      } else if (group.chain === chain && group.parts[0]?.type === type && group.splits.size === group.parts.length && split !== undefined && !group.splits.has(split)) {
        group.parts.push(domain);
        group.splits.add(split);
      } else {
        report('duplicate-id', `Domain ID ${id} is already in use`, span);
      }
    }
  }

  const interactionSets = new Map<number, Set<number>>();
  for (const [id, entry] of ids) {
    const first = entry.parts[0];
    if (first && entry.splits.size === 1) report('isolated-split', `Split domain ${id} has only one fragment`, first.span, 'warning');
    else if (first && entry.splits.size > 1 && !isCompleteAbmlSplit(entry.parts)) {
      report('incomplete-split', `Split domain ${id} must have contiguous fragment indices starting at 1`, first.span, 'warning');
    }
    interactionSets.set(id, new Set(entry.parts.flatMap((part) => part.partners)));
  }
  const distinctPeers = new Map<number, Set<number>>();
  for (const [id, partners] of interactionSets) {
    for (const partner of partners) {
      if (id === partner || !ids.has(partner)) continue;
      const outgoing = distinctPeers.get(id) ?? new Set<number>();
      const incoming = distinctPeers.get(partner) ?? new Set<number>();
      outgoing.add(partner);
      incoming.add(id);
      distinctPeers.set(id, outgoing);
      distinctPeers.set(partner, incoming);
    }
  }
  for (const [id, peers] of distinctPeers) {
    const domain = ids.get(id)?.parts[0];
    if (peers.size > 1 && (domain?.type === 'CH1' || domain?.type === 'CH3')) {
      report('multiple-domain-partners', `${domain.type} ${id} has multiple partners. Review the pairing.`, domain.span, 'warning');
    }
  }
  const bonds = new Map<string, number>();
  const reviewedPairs = new Set<string>();
  const hasCH4 = molecule.chains.map(({ domains }) => domains.some(domain => domain.type === 'CH4'));
  for (const [chain, { domains }] of molecule.chains.entries()) {
    for (const domain of domains) {
      const { id, modifiers, partners, disulfides, span, type } = domain;
      const flags = new Set(modifiers);
      if (flags.size !== modifiers.length) report('duplicate-modifier', 'Duplicate modification symbol', span, 'warning');
      if ((flags.has('>') && flags.has('@')) || (flags.has('+') && flags.has('_'))) {
        report('conflicting-modifiers', 'Conflicting modification symbols', span);
      }
      for (const flag of flags) {
        if (isDomainModifierAllowed(type, flag, hasCH4[chain])) continue;
        if (flag === '!') report('invalid-glycan-modifier', '! is expected on CH2, or on H/CH1/CH3/CH4 of a non-IgG heavy chain with CH4. Confirm the isotype and glycan site.', span,
          isPossibleGlycanDomain(type) ? 'warning' : 'error');
        else report('invalid-domain-modifier', `${flag} cannot be used on ${type}`, span);
      }
      if (new Set(partners).size !== partners.length) report('duplicate-partner', 'Partner IDs must be unique', span);
      for (const [index, partner] of partners.entries()) {
        const reverse = interactionSets.get(partner);
        if (!reverse) report('dangling-partner', `Partner ${partner} does not exist`, span);
        else if (partner === id) report('self-partner', `Domain ${id} cannot pair with itself`, span);
        else if (id !== undefined && !reverse.has(id)) report('one-way-pair', `Partner ${partner} does not refer back to ${id}`, span, 'warning');
        if (id === undefined || id === partner) continue;
        const pair = `${Math.min(id, partner)}:${Math.max(id, partner)}`;
        if (reverse) {
          const count = disulfides[index] ?? 0;
          const prior = bonds.get(pair);
          if (prior === undefined) bonds.set(pair, count);
          else if (prior !== count) report('conflicting-disulfides', `Conflicting disulfide counts for domains ${pair}. Conflicting declarations are excluded from the total. Independent structural evidence still counts.`, span, 'warning');
        }
        const opposite = ids.get(partner);
        if (!opposite || reviewedPairs.has(pair)) continue;
        const ownParts = ids.get(id)!.parts;
        const peer = opposite.parts[0]!;
        reviewedPairs.add(pair);
        const pairType = [type, peer.type].sort().join(':');
        const bonded = ownParts.some(part => (part.disulfides[part.partners.indexOf(partner)] ?? 0) > 0)
          || opposite.parts.some(part => (part.disulfides[part.partners.indexOf(id)] ?? 0) > 0);
        if (unusualDomainPairs.has(pairType) || [type, peer.type].some(value => value === 'L' || value === 'C')
          || pairType === 'CH2:CH2' && bonded && !(hasCH4[chain] && hasCH4[opposite.chain])) {
          report('unusual-domain-pair', `Review the ${type}–${peer.type} ${bonded ? 'disulfide' : 'pairing'}.`, span, 'warning');
        }
        const ownSpec = groupDomainSpecificity(ownParts);
        const peerSpec = groupDomainSpecificity(opposite.parts);
        if (ownSpec && peerSpec && hasFvSpecificityMismatch({ ...domain, specificity: ownSpec }, { ...peer, specificity: peerSpec })) {
          report('fv-specificity-mismatch', `VH and VL have disjoint specificities (${ownSpec} and ${peerSpec}).`, span, 'warning');
        }
        if (pairType === 'CH3:CH3' && chain !== opposite.chain && reverse?.has(id)) {
          const platforms = (d: AbmlDomain) => {
            const names = ABML_PRESETS.filter(p => hasAbmlPreset(d, p)).map(p => p.id);
            return [...pairingPlatforms(id => names.includes(id)), ...(declaresSeed(d) ? ['SEED'] : [])];
          };
          const left = platforms(domain);
          const right = platforms(peer);
          if (left.length === 1 && right.length === 1 && left[0] !== right[0]) {
            report('fc-platform-conflict', `Review overlapping CH3 pairing designs (${left[0]} + ${right[0]}).`, span, 'warning');
          }
        }
        const sameInterface = sameInterfaceModifiers.filter(flag => ownParts.some(part => part.modifiers.includes(flag))
          && opposite.parts.some(part => part.modifiers.includes(flag)));
        if (sameInterface.length) {
          report('incompatible-interface', `Paired domains share incompatible interface modifiers (${sameInterface.join(', ')}).`, span, 'warning');
        }
      }
      const comments = domain.commentGroups.flat();
      if (type === 'CH3' && ['RF', 'IHH-AAA-CH3'].every(preset =>
        comments.some(({ key, value }) => key === 'NOTE' && value.trim() === preset))) {
        report('fc-eu435-conflict', 'EU 435 is incompatible with both IHH-AAA and RF. Remove the existing modification first.', span);
      }
      if (domain.commentGroups.length > 1 && (type === 'CH2' || type === 'CH3')) {
        const declared = ABML_PRESETS.filter(p => p.domain === type && hasAbmlPreset(domain,p));
        for (const [index,first] of declared.entries()) {
          const other = declared.slice(index+1).find(p=>areExclusiveAbmlPresets(first.id,p.id));
          if (other && ![first.id,other.id].includes('RF')) {
            report('fc-preset-conflict', `Conflicting presets on one domain: ${first.id} / ${other.id}.`,span,'warning');
          }
        }
      }
      for (const comment of comments) {
        const value = comment.value.trim().toUpperCase();
        if (comment.key === 'MOD' && !modTerms.has(value)) report('unknown-mod-term', `Unknown MOD value: ${value}`, comment.span, 'warning');
        if (comment.key === 'TYPE' && !(type === 'X' ? extraTypes.has(value) : type === 'C' && chemicalTypes.has(value))) {
          report('invalid-type-term', `Invalid TYPE value for ${type}: ${value}`, comment.span, 'warning');
        }
        if (comment.key === 'LENGTH' && (!/^\d+$/.test(value) || !integer(Number(value), 1))) {
          report('invalid-length', 'LENGTH must be a positive integer', comment.span);
        }
      }
    }
  }
  const sequenceKeys = new Set<string>();
  for (const sequence of molecule.sequences) {
    const key = `${sequence.kind}:${sequence.id}`;
    const parts = ids.get(sequence.id)?.parts;
    const owner = parts?.[0];
    if (!owner) report('dangling-sequence', `Sequence domain ${sequence.id} does not exist`, sequence.span);
    else if (owner.type === 'C') {
      report(`chemical-linker-${sequence.kind.toLowerCase()}`, 'A chemical crosslinker (C) cannot have a sequence.', sequence.span);
    } else if (sequence.kind === 'ASEQ' && parts) {
      if (abmlDeclaredLengthMismatch(parts, sequence.value.length)) {
        report('aseqlength-mismatch', `Declared LENGTH differs from ASEQ(${sequence.id}).`, sequence.span, 'warning');
      }
    }
    if (sequenceKeys.has(key)) report('duplicate-sequence', `Duplicate ${sequence.kind} for domain ${sequence.id}`, sequence.span);
    sequenceKeys.add(key);
  }
  return diagnostics;
}
