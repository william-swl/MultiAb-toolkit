import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { abmlDeclaredLengthMismatch, groupDomainSpecificity, isCompleteAbmlSplit } from './abml-validation.js';
import { diagramCrossMabArms } from './crossmab.js';
import type { StructureAnnotations } from './crossmab.js';

const variable = new Set(['VH', 'VL', 'VHH']);
const complementary = new Map<string, string>([['VH', 'VL'], ['VL', 'VH']]);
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
  /** Number of resolved sites, including inferences, or null for ambiguous pairing. */
  readonly valency: number | null;
  readonly specificityValency: Readonly<Record<string, number>>;
  readonly disulfideCount: number;
  readonly conflictingDisulfidePairs: number;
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
      if (parts && !parts.some(part => part.split === domain.split)) {
        parts.push(domain);
        continue;
      }
      const group = [domain];
      if (domain.id !== undefined) {
        if (ids.has(domain.id)) duplicateIds.add(domain.id);
        else ids.set(domain.id, groups.length);
      }
      if (key !== undefined && !parts) splits.set(key, group);
      groups.push(group);
      chainOfGroup.push(chain);
    }
  }

  const pairBonds = new Map<string, Set<number>>();
  const candidates = groups.map(() => new Set<number>());
  const directed = groups.map(() => new Set<number>());
  const types = groups.map((parts) => parts[0]?.type ?? '');
  const groupSpecs = groups.map(groupDomainSpecificity);
  const lengths = new Map(molecule.sequences.filter(({ kind }) => kind === 'ASEQ').map(({ id, value }) => [id, value.length]));
  const invalidSplits = new Set(groups.flatMap((parts, index) => {
    const first = parts[0];
    if (first?.split === undefined) return [];
    const length = first.id === undefined ? undefined : lengths.get(first.id);
    return !isCompleteAbmlSplit(parts) || duplicateIds.has(first.id!) ||
      (length !== undefined && abmlDeclaredLengthMismatch(parts, length)) ? [index] : [];
  }));
  const compatible = (a: number, b: number) => {
    const first = groupSpecs[a];
    const second = groupSpecs[b];
    return !first || !second || Array.from(first).some(letter => second.includes(letter));
  };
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
        const count = domain.disulfides[index] ?? 0;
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
    if (lightDomain?.type !== 'VL' || lightDomain.id === undefined || duplicateIds.has(lightDomain.id) || invalidSplits.has(light)) continue;
    const arms = [...(directed[light] ?? [])].sort((a, b) => a - b).flatMap((heavy) => {
      const heavyDomain = groups[heavy]?.[0];
      return heavyDomain?.type === 'VH' && heavyDomain.id !== undefined && !duplicateIds.has(heavyDomain.id) && !invalidSplits.has(heavy) &&
        chainOfGroup[heavy] !== chainOfGroup[light] && candidates[heavy]?.size === 1 && directed[heavy]?.has(light) &&
        compatible(heavy, light)
        ? [{ heavy, heavyDomain }] : [];
    });
    if (arms.length < 2) continue;
    sharedLights.add(light);
    for (const { heavy } of arms) inferredLights.set(heavy, parts);
    commonLightReviews.push({ lightDomain, heavyDomains: arms.map(({ heavyDomain }) => heavyDomain) });
  }

  const bindingSites: AbmlBindingSite[] = [];
  const unresolvedVariableDomains: AbmlDomain[] = [];
  let ambiguousPairing = false;
  const seen = new Set<number>();
  const specificityValency: Record<string, number> = {};
  for (const [i, parts] of groups.entries()) {
    const first = parts[0];
    if (!first || seen.has(i) || sharedLights.has(i)) continue;
    const labelledExtra = first.type === 'X' && parts.some(({ specificity, commentGroups }) =>
      specificity || commentGroups.flat().some(({ key, value }) => key === 'ANTI' && value.trim()));
    if (!variable.has(first.type) && !labelledExtra) continue;
    seen.add(i);
    if (invalidSplits.has(i)) {
      unresolvedVariableDomains.push(first);
      continue;
    }
    const inferredLight = inferredLights.get(i);
    const standaloneVh = first.type === 'VH' && candidates[i]?.size === 0 && first.commentGroups.some((group) =>
      group.some(({ key, value }) => key === 'NOTE' && value.trim().toLowerCase() === '@multiab:standalonevh'));
    let site = parts;
    let peer = -1;
    if (inferredLight) site = [...parts, ...inferredLight];
    else if (first.type !== 'VHH' && !standaloneVh && !labelledExtra) {
      const partners = candidates[i];
      const j = partners?.values().next().value;
      const partner = j === undefined ? undefined : groups[j];
      if (j === undefined || !partner || partners?.size !== 1 || candidates[j]?.size !== 1 || invalidSplits.has(j)) {
        unresolvedVariableDomains.push(first);
        if (j === undefined || !invalidSplits.has(j) || partners?.size !== 1) ambiguousPairing = true;
        continue;
      }
      if (!compatible(i, j)) {
        unresolvedVariableDomains.push(first);
        ambiguousPairing = true;
        continue;
      }
      seen.add(j);
      peer = j;
      site = [...parts, ...partner];
    }
    const own = groupSpecs[i];
    const other = inferredLight ? groupDomainSpecificity(inferredLight) : groupSpecs[peer];
    const specificities = [...(own && other ? [...own].filter(letter => other.includes(letter)) : (own ?? other ?? ''))];
    const targets = [...new Map(site.flatMap(({ commentGroups }) => commentGroups.flat()
      .filter(({ key, value }) => key === 'ANTI' && value.trim()).map(({ value }) => [value.trim().toLowerCase(), value.trim()] as const))).values()].sort(compareText);
    for (const specificity of specificities) specificityValency[specificity] = (specificityValency[specificity] ?? 0) + 1;
    bindingSites.push({ domains: site, specificities, targets, inference: inferredLight ? 'common-light' : null });
  }

  const explicit = new Map<string, number>();
  for (const { left, right } of annotations?.disulfides ?? []) {
    const a = ids.get(left.domainId);
    const b = ids.get(right.domainId);
    if (a === undefined || b === undefined || a === b || duplicateIds.has(left.domainId) || duplicateIds.has(right.domainId)) continue;
    const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
    explicit.set(key, (explicit.get(key) ?? 0) + 1);
  }
  for (const { arm } of diagramCrossMabArms(molecule, annotations)) {
    if (arm.bond !== 'annotated') continue;
    const ch1 = ids.get(arm.ch1);
    const cl = ids.get(arm.cl);
    if (ch1 === undefined || cl === undefined) continue;
    const key = `${Math.min(ch1, cl)}:${Math.max(ch1, cl)}`;
    if (!explicit.has(key)) explicit.set(key, 1);
  }
  let disulfideCount = 0;
  let conflictingDisulfidePairs = 0;
  for (const key of new Set([...pairBonds.keys(), ...explicit.keys()])) {
    const counts = pairBonds.get(key);
    if (counts && counts.size > 1) conflictingDisulfidePairs++;
    disulfideCount += Math.max(counts?.size === 1 ? (counts.values().next().value ?? 0) : 0, explicit.get(key) ?? 0);
  }
  return {
    chainCount: molecule.chains.length,
    domainCount: groups.length,
    domainPartCount: all.length,
    bindingSites,
    inferredBindingSiteCount: inferredLights.size,
    commonLightReviews,
    unresolvedVariableDomains,
    valency: ambiguousPairing ? null : bindingSites.length,
    specificityValency,
    disulfideCount,
    conflictingDisulfidePairs,
    modifiedDomains: all.filter(({ modifiers, commentGroups }) => modifiers.length > 0 || commentGroups.flat().some(({ key }) => key === 'MOD')),
  };
}

export function formatValency({ valency, bindingSites, specificityValency }: AbmlSummary): string | null {
  if (valency === null) return null;
  const counts = Object.keys(specificityValency).sort().map(k => specificityValency[k]!).filter(n => n > 0);
  return counts.length > 1 && bindingSites.every(site => site.specificities.length)
    ? counts.join('+') : String(valency);
}
