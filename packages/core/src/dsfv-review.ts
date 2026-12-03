import { newAbmlComment } from './abml-edit.js';
import type { AbmlDomain } from './abml-model.js';
import { ABML_PRESETS, hasAbmlPreset } from './abml-presets.js';
import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import { findFvUnits } from './fr-sequence.js';
import type { EngineeringReview } from './sequence-liabilities.js';

const key = '@MultiAb:dsFv=';
const designs = { 'Kabat-VH44/VL100': [44, 100], 'Kabat-VH105/VL43': [105, 43] } as const;
const defaultDesign = 'Kabat-VH44/VL100';
function declaredDesign(domain: AbmlDomain): keyof typeof designs | undefined {
  const notes = declarations(domain);
  const design = notes.length === 1 ? notes[0]?.value.trim().slice(key.length) : undefined;
  return design && Object.hasOwn(designs, design) ? design as keyof typeof designs : undefined;
}
const declarations = (domain: AbmlDomain) => domain.commentGroups.flat().filter(({ key: kind, value }) => kind === 'NOTE' && value.trim().startsWith(key));
const presetFor = (domain: AbmlDomain) => ABML_PRESETS.find(preset => preset.domain === domain.type && preset.id.startsWith('DSFV-'));
const hasManagedDesign = (domain: AbmlDomain): boolean => {
  const preset = presetFor(domain);
  return !!preset && hasAbmlPreset(domain, preset);
};

type Site = { segment: ChainSequenceSegment; chain: number; offset: number | null };

export function hasDsFvReview(domain: AbmlDomain): boolean {
  return hasManagedDesign(domain) || declaredDesign(domain) !== undefined;
}

export function setDsFvReview(domain: AbmlDomain, enabled: boolean): AbmlDomain {
  if (domain.type !== 'VH' || domain.split !== undefined) throw new Error('Select an unsplit VH to enable dsFv review.');
  const commentGroups = domain.commentGroups.map(group => group.filter(note => note.key !== 'NOTE' || !note.value.trim().startsWith(key)))
    .filter(group => group.length);
  if (enabled) commentGroups.push([newAbmlComment('NOTE', key + defaultDesign)]);
  return { ...domain, commentGroups };
}

function checkSite({ segment, chain, offset }: Site, position: number): { label: string; cysteine: boolean; resolved?: boolean } {
  const { domain, sequence } = segment;
  const label = `Chain ${chain} ${domain.type} Kabat ${position}`;
  const preset = presetFor(domain);
  const change = preset && hasManagedDesign(domain)
    && segment.changes.find(candidate => candidate.presetId === preset.id && 'kabat' in candidate
      && candidate.kabat === position && sequence?.[candidate.index] === 'C');
  if (change) {
    const location = offset === null ? 'chain position unresolved' : `chain residue ${offset + change.index + 1}`;
    const provenance = change.origin === 'engineered' ? `managed FR change from ${change.from}` : 'observed cysteine';
    return { label: `${label}: C (domain residue ${change.index + 1}, ${location}; ${provenance}).`, cysteine: true, resolved: true };
  }
  const map = segment.variableNumbering?.maps.find(value => value.scheme === 'Kabat');
  const site = map?.residues.find(residue => residue.position === position && residue.insertion === '');
  if (!site || !map) return { label: `${label}: no valid exact-site declaration.`, cysteine: false };
  const location = site.chainPosition === null ? 'chain position unresolved' : `chain residue ${site.chainPosition}`;
  return { label: `${label}: ${site.observed} (domain residue ${site.domainPosition}, ${location}; original residue not declared; source: ${map.source}).`,
    cysteine: site.observed === 'C', resolved: true };
}

export function reviewDsFv(chains: readonly ChainSequence[]): EngineeringReview[] {
  const sites = chains.map(({ chainIndex, segments }) => {
    let offset: number | null = 0;
    return segments.map((segment): Site => {
      const site = { segment, chain: chainIndex + 1, offset };
      offset = offset === null || segment.length === null ? null : offset + segment.length;
      return site;
    });
  });
  const pairs = new Map<Site, readonly [Site, Site]>();
  for (const { vh, vl } of findFvUnits({ chains: chains.map(chain => ({ domains: chain.segments.map(segment => segment.domain) })) })) {
    const h = sites[vh.chain]![vh.index]!;
    const l = sites[vl.chain]![vl.index]!;
    const pair = [h, l] as const;
    pairs.set(h, pair);
    pairs.set(l, pair);
  }
  const results: EngineeringReview[] = [];
  const reviewed = new Set<Site>();
  for (const site of sites.flat()) {
    const { domain } = site.segment;
    if (reviewed.has(site) || (!declarations(domain).length && !hasManagedDesign(domain))) continue;
    const pair = hasManagedDesign(domain) || (hasDsFvReview(domain) && domain.type === 'VH') ? pairs.get(site) : undefined;
    const [vh, vl] = pair ?? [];
    const source = vh ?? site;
    const selected = source.segment.domain;
    const scope = `Chain ${source.chain} ${selected.type}${selected.id === undefined ? '' : `(${selected.id})`} dsFv review`;
    if (!vh || !vl) {
      results.push({ code: 'DSFV-SITES', chains: [site.chain],
        message: `${scope}: requires a single supported design declaration on a uniquely and reciprocally paired unsplit VH/VL.` });
      continue;
    }
    reviewed.add(vh);
    reviewed.add(vl);
    const [heavy, light] = designs[declaredDesign(vh.segment.domain) ?? declaredDesign(vl.segment.domain) ?? defaultDesign];
    const endpoints = [checkSite(vh, heavy), checkSite(vl, light)];
    const status = endpoints.every(endpoint => endpoint.cysteine) ? 'Both specified cysteines are present.' : 'The specified cysteine pair is not verified.';
    const h = vh.segment.domain;
    const l = vl.segment.domain;
    const declared = (h.disulfides[h.partners.indexOf(l.id!)] ?? 0) > 0 || (l.disulfides[l.partners.indexOf(h.id!)] ?? 0) > 0;
    const connectivity = declared ? 'A VH–VL disulfide is declared in AbML. Experimental connectivity is unconfirmed.'
      : 'No VH–VL disulfide is declared in AbML. Connectivity is unconfirmed.';
    const conserved = [checkSite(vh, 22), checkSite(vh, 92), checkSite(vl, 23), checkSite(vl, 88)];
    const missing = conserved.filter(site => site.resolved && !site.cysteine);
    const canonical = missing.length ? ` Conserved domain cysteine missing. ${missing.map(site => site.label).join(' ')}`
      : conserved.every(site => site.cysteine) ? ' Conserved domain cysteines verified.' : ' Conserved domain cysteines could not all be verified.';
    results.push({ code: 'DSFV-SITES', chains: [...new Set([vh.chain, vl.chain])].sort((a, b) => a - b),
      message: `${scope}. ${endpoints.map(endpoint => endpoint.label).join(' ')} ${status} ${connectivity}${canonical}` });
  }
  return results;
}
