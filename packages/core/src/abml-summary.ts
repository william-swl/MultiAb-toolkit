import type { AbmlDomain, AbmlMolecule } from './abml-model.js';

const variable = new Set(['VH', 'VL', 'VHH', 'VA', 'VB', 'VG', 'VD']);
const complementary = new Map<string, string>([['VH', 'VL'], ['VL', 'VH'], ['VA', 'VB'], ['VB', 'VA'], ['VG', 'VD'], ['VD', 'VG']]);
const compareText = (a: string, b: string) => a < b ? -1 : Number(a > b);

export interface AbmlBindingSite {
  readonly domains: readonly AbmlDomain[];
  readonly specificities: readonly string[];
  readonly targets: readonly string[];
}

export interface AbmlSummary {
  readonly chainCount: number;
  readonly domainCount: number;
  readonly domainPartCount: number;
  readonly bindingSites: readonly AbmlBindingSite[];
  readonly unresolvedVariableDomains: readonly AbmlDomain[];
  readonly valency: number | null;
  readonly specificityValency: Readonly<Record<string, number>>;
  readonly disulfideCount: number;
  readonly conflictingDisulfidePairs: number;
  readonly payloadSites: number;
  readonly nonspecificAdc: boolean;
  readonly modifiedDomains: readonly AbmlDomain[];
}

export function summarizeAbml(molecule: AbmlMolecule): AbmlSummary {
  const all = molecule.chains.flatMap(({ domains }) => domains);
  const groups: AbmlDomain[][] = [];
  const ids = new Map<number, number>();
  for (const { domains } of molecule.chains) {
    const splits = new Map<string, AbmlDomain[]>();
    for (const domain of domains) {
      const key = domain.split !== undefined && domain.id !== undefined ? `${domain.type}:${domain.id}` : undefined;
      const parts = key === undefined ? undefined : splits.get(key);
      if (parts) {
        parts.push(domain);
        continue;
      }
      const group = [domain];
      if (domain.id !== undefined && !ids.has(domain.id)) ids.set(domain.id, groups.length);
      if (key !== undefined) splits.set(key, group);
      groups.push(group);
    }
  }

  const pairBonds = new Map<string, Set<number>>();
  const candidates = groups.map(() => new Set<number>());
  const types = groups.map((parts) => parts[0]?.type ?? '');
  for (const [i, parts] of groups.entries()) {
    for (const domain of parts) {
      for (const [index, id] of domain.partners.entries()) {
        const j = ids.get(id);
        if (j === undefined || i === j) continue;
        if (complementary.get(domain.type) === types[j]) {
          candidates[i]?.add(j);
          candidates[j]?.add(i);
        }
        const count = domain.disulfides[index];
        if (count === undefined) continue;
        const key = `${Math.min(i, j)}:${Math.max(i, j)}`;
        const declared = pairBonds.get(key) ?? new Set<number>();
        declared.add(count);
        pairBonds.set(key, declared);
      }
    }
  }

  const bindingSites: AbmlBindingSite[] = [];
  const unresolvedVariableDomains: AbmlDomain[] = [];
  const seen = new Set<number>();
  const specificityValency: Record<string, number> = {};
  for (const [i, parts] of groups.entries()) {
    const first = parts[0];
    if (!first || !variable.has(first.type) || seen.has(i)) continue;
    seen.add(i);
    let site = parts;
    if (first.type !== 'VHH') {
      const partners = candidates[i];
      const j = partners?.values().next().value;
      const partner = j === undefined ? undefined : groups[j];
      if (j === undefined || !partner || partners?.size !== 1 || candidates[j]?.size !== 1) {
        unresolvedVariableDomains.push(first);
        continue;
      }
      seen.add(j);
      site = [...parts, ...partner];
    }
    const specificities = [...new Set(site.flatMap(({ specificity }) => [...(specificity ?? '')]))].sort(compareText);
    const targets = [...new Set(site.flatMap(({ commentGroups }) => commentGroups.flat()
      .filter(({ key }) => key === 'ANTI').map(({ value }) => value.trim()).filter(Boolean)))].sort(compareText);
    for (const specificity of specificities) specificityValency[specificity] = (specificityValency[specificity] ?? 0) + 1;
    bindingSites.push({ domains: site, specificities, targets });
  }

  let disulfideCount = 0;
  let conflictingDisulfidePairs = 0;
  for (const counts of pairBonds.values()) {
    if (counts.size === 1) disulfideCount += counts.values().next().value ?? 0;
    else conflictingDisulfidePairs++;
  }
  return {
    chainCount: molecule.chains.length,
    domainCount: groups.length,
    domainPartCount: all.length,
    bindingSites,
    unresolvedVariableDomains,
    valency: unresolvedVariableDomains.length === 0 ? bindingSites.length : null,
    specificityValency,
    disulfideCount,
    conflictingDisulfidePairs,
    payloadSites: groups.filter((parts) => parts.some(({ modifiers }) => modifiers.includes('^'))).length,
    nonspecificAdc: molecule.adc,
    modifiedDomains: all.filter(({ modifiers, commentGroups }) => modifiers.length > 0 || commentGroups.flat().some(({ key }) => key === 'MOD')),
  };
}
