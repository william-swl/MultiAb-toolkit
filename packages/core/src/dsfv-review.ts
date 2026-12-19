import { englishReviewText } from './engineering-review-text.js';
import type { EngineeringReviewText } from './engineering-review-text.js';
import type { AbmlDomain } from './abml-model.js';
import { ABML_PRESETS, hasAbmlPreset } from './abml-presets.js';
import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import { findFvUnits } from './fr-sequence.js';
import type { EngineeringReview } from './engineering-review.js';

const presetFor = (domain: AbmlDomain) => ABML_PRESETS.find(preset => preset.domain === domain.type && preset.id.startsWith('DSFV-'));
const hasManagedDesign = (domain: AbmlDomain): boolean => {
  const preset = presetFor(domain);
  return !!preset && hasAbmlPreset(domain, preset);
};

type Site = { segment: ChainSequenceSegment; chain: number; offset: number | null };

function checkSite({ segment, chain, offset }: Site, position: number, text: EngineeringReviewText): { label: string; cysteine: boolean; resolved?: boolean } {
  const { domain, sequence } = segment;
  const label = text('reviewDsFvSite', "Chain {{0}} {{1}} Kabat {{2}}", chain, domain.type, position);
  const preset = presetFor(domain);
  const change = preset && hasManagedDesign(domain)
    && segment.changes.find(candidate => candidate.presetId === preset.id && 'kabat' in candidate
      && candidate.kabat === position && sequence?.[candidate.index] === 'C');
  if (change) {
    const location = offset === null ? text('reviewChainPositionUnknown', 'chain position unresolved') : text('reviewChainResidue', "chain residue {{0}}", offset + change.index + 1);
    const provenance = change.origin === 'engineered' ? text('reviewManagedFr', "managed FR change from {{0}}", change.from) : text('reviewObservedCys', 'observed cysteine');
    return { label: text('reviewDsFvManagedSite', "{{0}}: C (domain residue {{1}}, {{2}}; {{3}}).", label, change.index + 1, location, provenance), cysteine: true, resolved: true };
  }
  const map = segment.variableNumbering?.maps.find(value => value.scheme === 'Kabat');
  const site = map?.residues.find(residue => residue.position === position && residue.insertion === '');
  if (!site || !map) return { label: text('reviewDsFvExactSite', "{{0}}: no valid exact-site declaration.", label), cysteine: false };
  const location = site.chainPosition === null ? text('reviewChainPositionUnknown', 'chain position unresolved') : text('reviewChainResidue', "chain residue {{0}}", site.chainPosition);
  return { label: text('reviewDsFvDeclaredSite', "{{0}}: {{1}} (domain residue {{2}}, {{3}}; original residue not declared; source: {{4}}).", label, site.observed, site.domainPosition, location, map.source),
    cysteine: site.observed === 'C', resolved: true };
}

export function reviewDsFv(chains: readonly ChainSequence[], text: EngineeringReviewText = englishReviewText, paired = new Set<string>()): EngineeringReview[] {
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
    if (reviewed.has(site)) continue;
    const pair = pairs.get(site);
    const [vh, vl] = pair ?? [];
    const managed = hasManagedDesign(domain) || !!pair?.some(item => hasManagedDesign(item.segment.domain));
    const signatures = [[44, 100], [105, 43], [100, 50]] as const;
    const candidates = vh && vl ? signatures.map(([h, l]) => [checkSite(vh, h, text), checkSite(vl, l, text)]) : [];
    const matches = candidates.filter((row, index) => {
      if (!vh || !vl || !row.every(endpoint => endpoint.cysteine)) return false;
      if (index === 2) return true;
      for (const [i, side] of [vh, vl].entries()) {
        const site = side.segment.variableNumbering?.maps.find(m => m.scheme === 'Kabat')?.residues
          .find(r => r.position === signatures[index]![i] && !r.insertion);
        if (site) paired.add(`${side.chain}:${side.segment.domainIndex}:${site.domainPosition}`);
      }
      return true;
    });
    if (!managed && !matches.length) continue;
    const source = vh ?? site;
    const selected = source.segment.domain;
    const scope = text('reviewDsFvScope', "Chain {{0}} {{1}}{{2}} dsFv review", source.chain, selected.type, selected.id === undefined ? '' : `(${selected.id})`);
    if (!vh || !vl) {
      results.push({ code: 'DSFV-SITES', chains: [site.chain],
        message: text('reviewDsFvUnpaired', "{{0}}: requires a uniquely and reciprocally paired unsplit VH/VL.", scope) });
      continue;
    }
    reviewed.add(vh);
    reviewed.add(vl);
    const endpoints = [...new Set([...(managed ? [candidates[0]!] : []), ...matches])].flat();
    const status = matches.includes(candidates[2]!) ? text('reviewCdrCandidate', 'VH100C / VL50C is a CDR-adjacent candidate only.') : endpoints.every(endpoint => endpoint.cysteine) ? text('reviewDsFvCysPresent', 'Both specified cysteines are present.') : text('reviewDsFvCysUnverified', 'The specified cysteine pair is not verified.');
    const h = vh.segment.domain;
    const l = vl.segment.domain;
    const declared = (h.disulfides[h.partners.indexOf(l.id!)] ?? 0) > 0 || (l.disulfides[l.partners.indexOf(h.id!)] ?? 0) > 0;
    const connectivity = declared ? text('reviewDsFvDeclared', 'A VH–VL disulfide is declared in AbML. Experimental connectivity is unconfirmed.')
      : text('reviewDsFvUndeclared', 'No VH–VL disulfide is declared in AbML. Connectivity is unconfirmed.');
    const conserved = [checkSite(vh, 22, text), checkSite(vh, 92, text), checkSite(vl, 23, text), checkSite(vl, 88, text)];
    const missing = conserved.filter(site => site.resolved && !site.cysteine);
    const canonical = missing.length ? text('reviewDsFvCanonicalMissing', " Conserved domain cysteine missing. {{0}}", missing.map(site => site.label).join(' '))
      : conserved.every(site => site.cysteine) ? text('reviewDsFvCanonicalVerified', ' Conserved domain cysteines verified.') : text('reviewDsFvCanonicalUnknown', ' Conserved domain cysteines could not all be verified.');
    results.push({ code: 'DSFV-SITES', chains: [...new Set([vh.chain, vl.chain])].sort((a, b) => a - b),
      message: `${scope}. ${endpoints.map(endpoint => endpoint.label).join(' ')} ${status} ${connectivity}${canonical}` });
  }
  return results;
}
