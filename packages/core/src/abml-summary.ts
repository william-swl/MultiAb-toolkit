import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { crossMabDetails, designedDisulfides, disulfideKey } from './crossmab.js';
import type { StructureAnnotations } from './crossmab.js';
import { referenceDisulfides } from './reference-disulfides.js';

const variable = new Set(['VH', 'VL', 'VHH', 'VA', 'VB', 'VG', 'VD']);
const complementary = new Map<string, string>([['VH', 'VL'], ['VL', 'VH'], ['VA', 'VB'], ['VB', 'VA'], ['VG', 'VD'], ['VD', 'VG']]);
const compareText = (a: string, b: string) => a < b ? -1 : Number(a > b);

export interface AbmlBindingSite {
  readonly domains: readonly AbmlDomain[];
  readonly specificities: readonly string[];
  readonly targets: readonly string[];
  readonly inference: 'common-light' | null;
}

export interface AbmlSummary {
  /** Number of chain entries written in AbML, not an inferred physical copy count. */
  readonly chainCount: number;
  readonly domainCount: number;
  readonly domainPartCount: number;
  readonly bindingSites: readonly AbmlBindingSite[];
  readonly inferredBindingSiteCount: number;
  /** Shared domain definitions whose physical copies must be reviewed separately. */
  readonly commonLightReviews: readonly {
    readonly lightDomain: AbmlDomain;
    readonly heavyDomains: readonly AbmlDomain[];
  }[];
  readonly unresolvedVariableDomains: readonly AbmlDomain[];
  /** Number of resolved sites, including inferences, or null when pairing is unresolved. */
  readonly valency: number | null;
  readonly specificityValency: Readonly<Record<string, number>>;
  readonly disulfideCount: number;
  /** Expected bonds in the selected template, not sample observations. */
  readonly referenceDisulfideCount: number;
  readonly conflictingDisulfidePairs: number;
  readonly payloadSites: number;
  readonly nonspecificAdc: boolean;
  readonly modifiedDomains: readonly AbmlDomain[];
}

export function summarizeAbml(molecule: AbmlMolecule, annotations?: StructureAnnotations): AbmlSummary {
  const all = molecule.chains.flatMap(({ domains }) => domains);
  const groups: AbmlDomain[][] = [];
  const chainOfGroup: number[] = [];
  const ids = new Map<number, number>();
  const duplicateIds = new Set<number>();
  for (const [chain, { domains }] of molecule.chains.entries()) {
    const splits = new Map<string, AbmlDomain[]>();
    for (const domain of domains) {
      const key = domain.split !== undefined && domain.id !== undefined ? `${domain.type}:${domain.id}` : undefined;
      const parts = key === undefined ? undefined : splits.get(key);
      if (parts) {
        parts.push(domain);
        continue;
      }
      const group = [domain];
      if (domain.id !== undefined) {
        if (ids.has(domain.id)) duplicateIds.add(domain.id);
        else ids.set(domain.id, groups.length);
      }
      if (key !== undefined) splits.set(key, group);
      groups.push(group);
      chainOfGroup.push(chain);
    }
  }

  const pairBonds = new Map<string, Set<number>>();
  const candidates = groups.map(() => new Set<number>());
  const directed = groups.map(() => new Set<number>());
  const types = groups.map((parts) => parts[0]?.type ?? '');
  for (const [i, parts] of groups.entries()) {
    for (const domain of parts) {
      for (const [index, id] of domain.partners.entries()) {
        const j = ids.get(id);
        if (j === undefined || i === j) continue;
        if (complementary.get(domain.type) === types[j]) {
          candidates[i]?.add(j);
          candidates[j]?.add(i);
          directed[i]?.add(j);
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

  // Reusing a VL domain definition in the summary does not create physical chains.
  // Accept a shared-light pattern only when at least two arms independently qualify.
  const inferredLights = new Map<number, AbmlDomain[]>();
  const sharedLights = new Set<number>();
  const commonLightReviews: AbmlSummary['commonLightReviews'][number][] = [];
  for (const [light, parts] of groups.entries()) {
    const lightDomain = parts[0];
    if (lightDomain?.type !== 'VL' || lightDomain.id === undefined || duplicateIds.has(lightDomain.id)) continue;
    const arms = [...(directed[light] ?? [])].sort((a, b) => a - b).flatMap((heavy) => {
      const heavyDomain = groups[heavy]?.[0];
      return heavyDomain?.type === 'VH' && heavyDomain.id !== undefined && !duplicateIds.has(heavyDomain.id) &&
        chainOfGroup[heavy] !== chainOfGroup[light] && candidates[heavy]?.size === 1 && directed[heavy]?.has(light)
        ? [{ heavy, heavyDomain }] : [];
    });
    if (arms.length < 2) continue;
    sharedLights.add(light);
    for (const { heavy } of arms) inferredLights.set(heavy, parts);
    commonLightReviews.push({ lightDomain, heavyDomains: arms.map(({ heavyDomain }) => heavyDomain) });
  }

  const bindingSites: AbmlBindingSite[] = [];
  const unresolvedVariableDomains: AbmlDomain[] = [];
  const seen = new Set<number>();
  const specificityValency: Record<string, number> = {};
  for (const [i, parts] of groups.entries()) {
    const first = parts[0];
    if (!first || !variable.has(first.type) || seen.has(i) || sharedLights.has(i)) continue;
    seen.add(i);
    const inferredLight = inferredLights.get(i);
    const standaloneVh = first.type === 'VH' && candidates[i]?.size === 0 && first.commentGroups.some((group) =>
      group.some(({ key, value }) => key === 'NOTE' && value === '@MultiAb:standaloneVH'));
    let site = parts;
    if (inferredLight) site = [...parts, ...inferredLight];
    else if (first.type !== 'VHH' && !standaloneVh) {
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
    bindingSites.push({ domains: site, specificities, targets, inference: inferredLight ? 'common-light' : null });
  }

  for (const { arm } of crossMabDetails(molecule, annotations)) {
    if (arm.bond !== 'annotated') continue;
    const ch1 = ids.get(arm.ch1);
    const cl = ids.get(arm.cl);
    if (ch1 === undefined || cl === undefined) continue;
    const key = `${Math.min(ch1, cl)}:${Math.max(ch1, cl)}`;
    const declared = pairBonds.get(key);
    if (!declared || (declared.size === 1 && declared.has(0))) pairBonds.set(key, new Set([1]));
  }
  for (const { from, to } of designedDisulfides(molecule, annotations)) {
    const a = ids.get(from);
    const b = ids.get(to);
    if (a !== undefined && b !== undefined) pairBonds.delete(disulfideKey(a, b));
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
    inferredBindingSiteCount: inferredLights.size,
    commonLightReviews,
    unresolvedVariableDomains,
    valency: unresolvedVariableDomains.length === 0 ? bindingSites.length : null,
    specificityValency,
    disulfideCount,
    referenceDisulfideCount: referenceDisulfides(molecule).reduce((total, { count }) => total + count, 0),
    conflictingDisulfidePairs,
    payloadSites: groups.filter((parts) => parts.some(({ modifiers }) => modifiers.includes('^'))).length,
    nonspecificAdc: molecule.adc,
    modifiedDomains: all.filter(({ modifiers, commentGroups }) => modifiers.length > 0 || commentGroups.flat().some(({ key }) => key === 'MOD')),
  };
}
