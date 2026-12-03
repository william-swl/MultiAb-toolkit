import { isDomainModifierAllowed } from './abml-model.js';
import { ABML_COMMENT_KEYS, ABML_DOMAIN_TYPES, ABML_MODIFIERS } from './abml-model.js';
import type { AbmlDiagnostic, AbmlDomain, AbmlMolecule, AbmlSpan } from './abml-model.js';

const domainTypes = new Set<string>([...ABML_DOMAIN_TYPES, 'CH5']);
const commentKeys = new Set<string>([...ABML_COMMENT_KEYS, 'CLASS']);
const modifiersAllowed = new Set<string>(ABML_MODIFIERS);
const integer = (value: number, min: number) => Number.isSafeInteger(value) && value >= min;

const modTerms = new Set([
  'ENHANCEFCRN', 'ENHANCEADCC', 'STRANDEXCHANGE', 'DISULPHIDE', 'DISULFIDE',
  'REMDISULPHIDE', 'REMDISULFIDE', 'PI', 'HEXAMER', 'NOFCGR',
  'NOPROTEINA', 'NOOX', 'NOADCC', 'NOCDC', 'NOADCP', 'NOADCCCDC', 'NOGLYCOS',
  'NOADE', 'NOAGG', 'NOPROT', 'REMCYS', 'STABILIZATION', 'AFFINITY', 'OTHER',
]);
const extraTypes = new Set(['ZIPPER', 'FUSION', 'PAYLOAD', 'OTHER']);
const chemicalTypes = new Set(['OPDM', 'SPDP', 'SMCC', 'OTHER']);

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
      if (modifiers.some((flag) => !modifiersAllowed.has(flag))) report('invalid-modifier', 'Unknown modification symbol', span);
      if (id === undefined && partners.length) report('unnumbered-partner', 'Domains with partners require an explicit ID', span);
      if (partners.some((partner) => !integer(partner, 1))) report('invalid-partner', 'Partner IDs must be positive safe integers', span);
      if (disulfides.some((count) => !integer(count, 0))) report('invalid-disulfide', 'Disulfide counts must be nonnegative safe integers', span);
      for (const group of domain.commentGroups) {
        if (!group.length) report('empty-comment-group', 'A comment group must contain an entry', span);
        const notes = group.filter(({ key }) => key === 'NOTE').length;
        if (notes > 1) report('multiple-notes', 'A comment group can contain only one NOTE', group[0]?.span ?? span);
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
    interactionSets.set(id, new Set(entry.parts.flatMap((part) => part.partners)));
  }
  const bonds = new Map<string, number>();
  for (const { domains } of molecule.chains) {
    for (const domain of domains) {
      const { id, modifiers, partners, disulfides, span, type } = domain;
      const flags = new Set(modifiers);
      if (flags.size !== modifiers.length) report('duplicate-modifier', 'Duplicate modification symbol', span, 'warning');
      if ((flags.has('>') && flags.has('@')) || (flags.has('+') && flags.has('_'))) {
        report('conflicting-modifiers', 'Conflicting modification symbols', span);
      }
      for (const flag of flags) {
        if (isDomainModifierAllowed(type, flag)) continue;
        if (flag === '!') report('invalid-glycan-modifier', '! is only valid on CH2', span);
        else report('invalid-domain-modifier', `${flag} cannot be used on ${type}`, span);
      }
      if (disulfides.length > 0 && disulfides.length !== partners.length) {
        report('disulfide-count', 'The number of disulfide values must match the partner list', span);
      }
      if (new Set(partners).size !== partners.length) report('duplicate-partner', 'Partner IDs must be unique', span);
      for (const [index, partner] of partners.entries()) {
        const reverse = interactionSets.get(partner);
        if (!reverse) report('dangling-partner', `Partner ${partner} does not exist`, span);
        else if (partner === id) report('self-partner', `Domain ${id} cannot pair with itself`, span);
        else if (id !== undefined && !reverse.has(id)) report('one-way-pair', `Partner ${partner} does not refer back to ${id}`, span, 'warning');
        const count = disulfides[index];
        const peerType = ids.get(partner)?.parts[0]?.type;
        if ((type === 'VH' && peerType === 'CH3') || (type === 'CH3' && peerType === 'VH') ||
            (type === 'CH2' && peerType === 'CH2' && (count ?? 0) > 0)) {
          report('unusual-domain-pair', `Review the ${type}–${peerType} ${count ? 'disulfide' : 'pairing'}.`, span, 'warning');
        }
        if (id !== undefined && id !== partner && count !== undefined) {
          const pair = `${Math.min(id, partner)}:${Math.max(id, partner)}`;
          const prior = bonds.get(pair);
          if (prior === undefined) bonds.set(pair, count);
          else if (prior !== count) report('conflicting-disulfides', `Conflicting disulfide counts for domains ${pair}`, span, 'warning');
        }
      }
      for (const comment of domain.commentGroups.flat()) {
        const value = comment.value.trim().toUpperCase();
        if (comment.key === 'MOD' && !modTerms.has(value)) report('unknown-mod-term', `Unknown MOD value: ${value}`, comment.span, 'warning');
        if (comment.key === 'TYPE' && !(type === 'X' ? extraTypes.has(value) : type === 'C' && chemicalTypes.has(value))) {
          report('invalid-type-term', `Invalid TYPE value for ${type}: ${value}`, comment.span, 'warning');
        }
        if (comment.key === 'LENGTH' && !/^\d+$/.test(value)) {
          report('invalid-length', 'LENGTH must be an unsigned integer', comment.span, 'warning');
        }
      }
    }
  }
  const sequenceKeys = new Set<string>();
  for (const sequence of molecule.sequences) {
    const key = `${sequence.kind}:${sequence.id}`;
    if (!ids.has(sequence.id)) report('dangling-sequence', `Sequence domain ${sequence.id} does not exist`, sequence.span);
    if (sequenceKeys.has(key)) report('duplicate-sequence', `Duplicate ${sequence.kind} for domain ${sequence.id}`, sequence.span);
    sequenceKeys.add(key);
  }
  return diagnostics;
}
