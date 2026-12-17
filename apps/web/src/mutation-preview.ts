import { assembleChains, type AbmlMolecule, type ChainSequenceSegment } from '@multiab/core';
import type { useWorkbenchText } from './sequence-import-language';

export function segmentChanges(segment: ChainSequenceSegment, next: string | null, local: string, swap = false) {
  const { sequence, domain, eu, variableNumbering } = segment;
  if (!sequence || next === null || sequence === next) return [];
  if (sequence.length !== next.length) {
    let start = 0, end = sequence.length, target = next.length;
    while (start < Math.min(end, target) && sequence[start] === next[start]) start++;
    while (end > start && target > start && sequence[end - 1] === next[target - 1]) { end--; target--; }
    const range = end > start + 1 ? '–' + end : '';
    return [`${domain.type} · ${local} ${start + 1}${range} · ${sequence.slice(start, end) || '∅'} → ${next.slice(start, target) || '∅'}`];
  }
  const variable = domain.type === 'VH' || domain.type === 'VL';
  const maps = variableNumbering?.maps.filter(map => map.scheme === 'Kabat') ?? [];
  const changes: string[] = [];
  let completeSignature = swap;
  const left: string[] = [];
  const right: string[] = [];
  Array.from(sequence).forEach((aa, index) => {
    const target = next[index]!;
    if (aa === target) return;
    const hits = (variable ? maps.length === 1 ? maps[0]!.residues : [] : eu?.residues ?? [])
      .filter(site => site.domainPosition === index + 1);
    const site = hits.length === 1 && hits[0]!.observed === aa ? hits[0] : undefined;
    const pos = site && ('insertion' in site ? site.position + site.insertion : site.position);
    if (swap && site && 'reference' in site && pos && /^[A-Z]$/.test(site.reference)) {
      if (site.reference !== aa) left.push(site.reference + pos + aa);
      if (site.reference !== target) right.push(site.reference + pos + target);
    } else completeSignature = false;
    const prefix = !pos ? `${domain.type} · ${local} ` : variable ? domain.type + ': ' : '';
    const number = pos || index + 1;
    changes.push(`${prefix}${aa}${number} → ${target}${number}`);
  });
  return completeSignature && left.length && right.length
    ? [left.join('/') + ' → ' + right.join('/')] : changes;
}

export function mutationPreview(before: AbmlMolecule, after: AbmlMolecule, t: ReturnType<typeof useWorkbenchText>,
  bindings: Parameters<typeof assembleChains>[1], swap = false) {
  const result = assembleChains(after);
  return assembleChains(before, bindings).flatMap(({ segments, chainIndex }) => {
    const changes = segments.flatMap(segment => segmentChanges(segment,
      result[chainIndex]!.segments[segment.domainIndex]!.sequence, t('localPosition'), swap));
    return changes.length ? [t('chainNumber', { number: chainIndex + 1 }) + ': ' + changes.join(', ')] : [];
  });
}
