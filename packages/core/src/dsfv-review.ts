import { newAbmlComment } from './abml-edit.js';
import type { AbmlDomain } from './abml-model.js';
import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';
import type { EngineeringReview } from './sequence-liabilities.js';

const key = '@MultiAb:dsFv=';
const design = `${key}Kabat-VH44/VL100`;
const declarations = (domain: AbmlDomain) => domain.commentGroups.flat().filter(({ key: kind, value }) => kind === 'NOTE' && value.trim().startsWith(key));

type Site = { segment: ChainSequenceSegment; chain: number };

export function hasDsFvReview(domain: AbmlDomain): boolean {
  const notes = declarations(domain);
  return notes.length === 1 && notes[0]?.value.trim() === design;
}

export function setDsFvReview(domain: AbmlDomain, enabled: boolean): AbmlDomain {
  if (domain.type !== 'VH' || domain.split !== undefined) throw new Error('Select an unsplit VH to enable dsFv review.');
  const commentGroups = domain.commentGroups.map(group => group.filter(note => note.key !== 'NOTE' || !note.value.trim().startsWith(key)))
    .filter(group => group.length);
  if (enabled) commentGroups.push([newAbmlComment('NOTE', design)]);
  return { ...domain, commentGroups };
}

/** Require a unique, reciprocal VH/VL interaction. Inspect incoming references too
 * so a common-light or one-way competing assignment cannot be mistaken for a pair. */
function variablePartners(site: Site, sites: readonly Site[], kind: 'VH' | 'VL'): Site[] {
  const { id, partners } = site.segment.domain;
  return sites.filter(({ segment }) => segment.domain.type === kind && (
    (segment.domain.id !== undefined && partners.includes(segment.domain.id)) ||
    (id !== undefined && segment.domain.partners.includes(id))));
}

function resolvedPartner(site: Site, sites: readonly Site[], counts: ReadonlyMap<number, number>): Site | undefined {
  const vh = site.segment.domain;
  const [candidate, competitor] = variablePartners(site, sites, 'VL');
  if (!candidate || competitor) return;
  const vl = candidate.segment.domain;
  if (vh.id === undefined || vl.id === undefined || vh.split !== undefined || vl.split !== undefined ||
    !vh.partners.includes(vl.id) || !vl.partners.includes(vh.id) || variablePartners(candidate, sites, 'VH').length !== 1) return;
  if ([vh.id, vl.id, ...vh.partners, ...vl.partners].some(id => counts.get(id) !== 1)) return;
  return candidate;
}

function checkSite({ segment, chain }: Site, position: number): { label: string; cysteine: boolean } {
  const { type } = segment.domain;
  const map = segment.variableNumbering?.maps.find(value => value.scheme === 'Kabat');
  const site = map?.residues.find(residue => residue.position === position && residue.insertion === '');
  const label = `Chain ${chain} ${type} Kabat ${position}`;
  if (!site || !map) return { label: `${label}: no valid exact-site declaration.`, cysteine: false };
  const location = site.chainPosition === null ? 'chain position unresolved' : `chain residue ${site.chainPosition}`;
  const original = site.original === undefined ? 'original residue not declared'
    : site.original === 'C' ? 'original residue declared as C; no Cys substitution shown' : `original ${site.original} declared`;
  return { label: `${label}: ${site.observed} (domain residue ${site.domainPosition}, ${location}; ${original}; source: ${map.source}).`,
    cysteine: site.observed === 'C' };
}

export function reviewDsFv(chains: readonly ChainSequence[]): EngineeringReview[] {
  const sites = chains.flatMap(({ chainIndex, segments }) => segments.map(segment => ({ segment, chain: chainIndex + 1 })));
  const counts = new Map<number, number>();
  for (const { segment: { domain: { id } } } of sites) if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1);
  const results: EngineeringReview[] = [];
  for (const site of sites) {
    const { domain } = site.segment;
    if (!declarations(domain).length) continue;
    const vl = hasDsFvReview(domain) && domain.type === 'VH' ? resolvedPartner(site, sites, counts) : undefined;
    const scope = `Chain ${site.chain} ${domain.type}${domain.id === undefined ? '' : `(${domain.id})`} dsFv review`;
    if (!vl) {
      results.push({ code: 'DSFV-SITES', chains: [site.chain],
        message: `${scope}: requires a single supported design declaration on a uniquely and reciprocally paired unsplit VH/VL.` });
      continue;
    }
    const endpoints = [checkSite(site, 44), checkSite(vl, 100)];
    const status = endpoints.every(endpoint => endpoint.cysteine) ? 'Both specified cysteines are present.' : 'The specified cysteine pair is not verified.';
    results.push({ code: 'DSFV-SITES', chains: [...new Set([site.chain, vl.chain])].sort((a, b) => a - b),
      message: `${scope}. ${endpoints.map(endpoint => endpoint.label).join(' ')} ${status} Connectivity is unconfirmed.` });
  }
  return results;
}
