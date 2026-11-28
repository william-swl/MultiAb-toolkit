import type { AbmlDiagnostic, AbmlDomain, AbmlMolecule, AbmlSpan } from './abml-model.js';

const modTerms = new Set([
  'ENHANCEFCRN', 'ENHANCEADCC', 'STRANDEXCHANGE', 'DISULPHIDE', 'DISULFIDE',
  'REMDISULPHIDE', 'REMDISULFIDE', 'PI', 'CONJUGATION', 'HEXAMER', 'NOFCGR',
  'NOPROTEINA', 'NOOX', 'NOADCC', 'NOCDC', 'NOADCP', 'NOADCCCDC', 'NOGLYCOS',
  'NOADE', 'NOAGG', 'NOPROT', 'REMCYS', 'STABILIZATION', 'AFFINITY', 'OTHER',
]);
const extraTypes = new Set(['ZIPPER', 'FUSION', 'OTHER']);
const chemicalTypes = new Set(['OPDM', 'SPDP', 'SMCC', 'OTHER']);

export function validateAbml(molecule: AbmlMolecule): AbmlDiagnostic[] {
  const diagnostics: AbmlDiagnostic[] = [];
  const report = (code: string, message: string, span: AbmlSpan, severity: AbmlDiagnostic['severity'] = 'error') => {
    diagnostics.push({ code, message, span, severity });
  };

  const ids = new Map<number, { chain: number; parts: AbmlDomain[]; splits: Set<number> }>();
  for (const [chain, entry] of molecule.chains.entries()) {
    for (const domain of entry.domains) {
      const { id, split, type, span } = domain;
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
      if (flags.has('!') && type !== 'CH2') report('invalid-glycan-modifier', '! is only valid on CH2', span);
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
        if (id !== undefined && id !== partner && count !== undefined) {
          const pair = `${Math.min(id, partner)}:${Math.max(id, partner)}`;
          const prior = bonds.get(pair);
          if (prior === undefined) bonds.set(pair, count);
          else if (prior !== count) report('conflicting-disulfides', `Conflicting disulfide counts for domains ${pair}`, span, 'warning');
        }
      }
      for (const group of domain.commentGroups) {
        const notes = group.filter(({ key }) => key === 'NOTE').length;
        if (notes > 1) report('multiple-notes', 'A comment group can contain only one NOTE', group[0]?.span ?? span);
        for (const comment of group) {
          const reserved = comment.key === 'NOTE' ? /]/ : /[,\]]/;
          if (reserved.test(comment.value)) report('reserved-comment-character', `${comment.key} cannot contain ${comment.key === 'NOTE' ? ']' : ', or ]'}`, comment.span);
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
