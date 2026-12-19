import { serializePortableAbml, ABML_PRESETS, areExclusiveAbmlPresets, assembleChains, bindDomainAnnotationsSync, crossMabDetails, describeDomainMutations,
  describePreset, fabTruncationWarnings, fcPresetCategory, getDomainLightType, groupChainSequences, hasAbmlPreset,
  haveMatchingChainDomainStructure, layoutAbml, parseAbml, renderAbmlSvg, maskedFrameworkRegions, variableRegionsForScheme, withDomainMetadata, withDomainSequences } from '@multiab/core';
import type { SpecificityDisplay, AbmlMolecule, BackendEuNumbering, ChainSequence as Chain, ChainSequenceGroup, ChainSequenceSegment as Segment,
  DiagramLayout, DomainAnnotationBinding, StructureAnnotations, VariableNumbering, VariableNumberingScheme } from '@multiab/core';
import type { BatchDisplayRow } from './batch-worker';
import type { PdfDomainMutation, SequenceReport, SequenceTextRun } from './chain-sequence-pdf';
import { pinLayout } from './editor-state';
import { moleculeFilename } from './export';
import { sequenceImportText } from './sequence-import-language';
import { ambiguousResidues } from './sequence-request';
import { storeZip } from './zip';

const templateEvidence = 'Reference and framework templates are not molecule-specific evidence.';
export const domainName = (s: Segment) => `${s.domain.type}${s.domain.id === undefined ? '' : `(${s.domain.id})`}${s.domain.split === undefined ? '' : ` part ${s.domain.split}`}`;
const chainSource = (isTemplate: boolean): string => isTemplate ? 'Template assembly' : '';
export function groupMembers(group: ChainSequenceGroup): string {
  return `Chains ${group.chains.map(chain => chain.chainIndex + 1).join(', ')} / ${group.chains.length} ${group.chains.length === 1 ? 'copy' : 'copies'}`;
}
export const structureWarning = 'These chains have different domain boundaries or types. Switch to All chains to edit them individually.';

type Change = Segment['changes'][number];
export function changeSignature(change: Change, segment: Segment): string | null {
  if (change.eu === null) return null;
  const position = segment.eu?.residues.find(site => site.eu === change.eu)?.position ?? change.eu;
  return `${change.from}${position}${change.to || 'del'}`;
}
type Regions = ReturnType<typeof variableRegionsForScheme>;

export function projectResidues(chain: Chain, scheme?: VariableNumberingScheme) {
  let chainOffset: number | null = 0;
  return chain.segments.map(segment => {
    const { id, split } = segment.domain;
    const partOffset = split === undefined ? 0 : chain.segments.reduce((offset, part) =>
      part.domain.id === id && part.domain.split !== undefined && part.domain.split < split ? offset + (part.length ?? 0) : offset, 0);
    const maps = new Map(segment.variableNumbering?.maps.map(map => [map.scheme, map]));
    const length = segment.sequence?.length ?? 0;
    const changes = new Map<number, Change[]>();
    for (const change of segment.changes) {
      // A deletion has no glyph. Inspect it on the next surviving residue, or the last one for K447del.
      const index = change.to ? change.index : Math.min(change.index, length - 1);
      const entries = changes.get(index);
      if (entries) entries.push(change);
      else changes.set(index, [change]);
    }
    const parts = split === undefined ? [segment] : chain.segments.filter(part => part.domain.id === id)
      .sort((a, b) => a.domain.split! - b.domain.split!);
    const full = parts.every(part => part.sequence !== null) ? parts.map(part => part.sequence).join('') : null;
    const templateRegions = maskedFrameworkRegions(segment.domain.type, full).slice(partOffset, partOffset + length);
    const projection = { chainOffset, partOffset, maps, templateRegions, regions: [] as Regions, changes };
    chainOffset = chainOffset === null || segment.length === null ? null : chainOffset + segment.length;
    return scheme ? projectNumbering(segment, projection, scheme) : projection;
  });
}
export interface Projection {
  readonly chainOffset: number | null;
  readonly partOffset: number;
  readonly maps: ReadonlyMap<VariableNumberingScheme, VariableNumbering>;
  readonly templateRegions?: Regions;
  readonly regions: Regions;
  readonly changes: ReadonlyMap<number, Change[]>;
}

export function projectNumbering(segment: Segment, projection: Projection, scheme: VariableNumberingScheme): Projection {
  const map = projection.maps.get(scheme);
  if (!map) return { ...projection, regions: scheme === 'IMGT' ? projection.templateRegions ?? [] : [] };
  const { partOffset } = projection;
  // Numbering describes the full domain even when AbML splits it into physical parts.
  const localMap = partOffset ? { ...map, residues: map.residues.map(site => ({ ...site, domainPosition: site.domainPosition - partOffset })) } : map;
  return { ...projection, regions: variableRegionsForScheme(segment.domain.type, segment.sequence?.length ?? 0, localMap) };
}

export function pdfRuns(segment: Segment, projection: Projection): SequenceTextRun[] {
  if (segment.sequence === null) return [];
  const sequence = segment.sequence;
  if (segment.origin === 'unknown') return [sequence.length > 250 ? { text: '', placeholderLength: sequence.length } : { text: sequence }];
  const colors = new Map<number, Change['category']>();
  for (const [start, changes] of projection.changes) {
    const change = changes.find(change => change.to);
    if (!change) continue;
    for (let i = 0; i < change.to.length; i++) colors.set(start + i, change.category);
  }
  const runs: SequenceTextRun[] = [];
  for (let start = 0; start < sequence.length;) {
    const category = colors.get(start);
    const cdr = projection.regions[start]?.startsWith('CDR') ?? false;
    let end = start + 1;
    while (end < sequence.length && (projection.regions[end]?.startsWith('CDR') ?? false) === cdr &&
      colors.get(end) === category) end++;
    runs.push({ text: sequence.slice(start, end), ...(category && { category }), ...(cdr && { cdr }) });
    start = end;
  }
  return runs;
}

export function hingeDifference(molecule: AbmlMolecule, segment: Segment, annotations?: StructureAnnotations) {
  if (segment.domain.type !== 'H' || segment.eu?.coordinateSystem) return;
  const gaps = segment.eu?.evidence?.deletions.filter(site => !site.canonical_gap);
  if (!gaps?.length) return;
  const matches = crossMabDetails(molecule, annotations).filter(({ arm }) => arm.hinge === segment.domain.id
    && arm.upper && arm.ch1Sequence.endsWith(arm.upper) && arm.hingeSequence === segment.sequence
    && Array.from(arm.upper).every((aa, i) => gaps.some(site => !site.insertion && site.eu === 216 + i && site.reference === aa)));
  const arm = matches.length === 1 ? matches[0]!.arm : undefined;
  const moved = arm?.upper ? gaps.filter(site => !site.insertion && site.eu >= 216 && site.eu < 216 + arm.upper!.length) : [];
  const local = gaps.filter(site => !moved.includes(site) && !segment.changes.some(change => change.eu === site.eu && !change.to));
  const transfer = arm && moved.length ? `H(${arm.hinge}) → CH1(${arm.ch1}) · ${arm.upper} (EU 216–${215 + moved.length})` : '';
  return { transfer, local: local.map(site => site.name).join(', '), moved };
}

export function pdfDomainMutations(molecule: AbmlMolecule, chain: Chain, segment: Segment,
  euByDomain?: ReadonlyMap<number, BackendEuNumbering>, annotations?: StructureAnnotations): PdfDomainMutation[] {
  const presets = new Map(describeDomainMutations(molecule, chain.chainIndex, segment.domainIndex, euByDomain).map(preset => [preset.id, preset]));
  const changedPresets = new Map<string, Change['category']>();
  for (const change of segment.changes) {
    if (change.presetId === null) continue;
    changedPresets.set(change.presetId, change.category);
    const combined = presets.has('LALAPG') && (change.presetId === 'LALA' || change.presetId === 'P329G');
    if (!combined && !presets.has(change.presetId)) presets.set(change.presetId, { id: change.presetId, ...describePreset(change.presetId) });
  }
  // Legacy charge labels carry no residue edits and can also be attached to supplied ASEQ.
  for (const preset of ABML_PRESETS) {
    if ((preset.id === 'charge-positive' || preset.id === 'charge-negative') && hasAbmlPreset(segment.domain, preset)
      && !presets.has(preset.id) && ![...presets.keys()].some(id => areExclusiveAbmlPresets(id, preset.id))) {
      presets.set(preset.id, { id: preset.id, ...describePreset(preset.id) });
    }
  }
  const entries = new Map<string, PdfDomainMutation>();
  const scheme = segment.eu?.coordinateSystem ?? 'EU';
  const coveredSites = new Set<string>();
  function add(label: string, category?: Change['category']): void {
    if (!entries.has(label)) entries.set(label, { label, ...(category && { category }) });
  }
  for (const { id, name, sites } of presets.values()) {
    const siteList = sites.replace(/ \((EU|Kabat)\)$/, '');
    const siteScheme = sites === siteList ? '' : sites.slice(siteList.length + 2, -1);
    if (siteScheme) for (const site of siteList.split(' / ')) coveredSites.add(`${site} (${siteScheme})`);
    const label = !sites || name === sites ? name : name === siteList ? sites
      : `${name} (${siteList.replaceAll(' / ', '/')}${siteScheme ? `, ${siteScheme}` : ''})`;
    add(label, changedPresets.get(id) ?? fcPresetCategory(id));
  }
  const unassigned = segment.changes.filter(change => !change.junction && !presets.has(change.presetId ?? ''));
  for (const change of unassigned.filter(change => change.to)) {
    const site = segment.eu?.residues.find(site => site.domainPosition === change.index + 1);
    const label = site ? `${change.from}${site.position}${change.to} (${scheme})` : `${change.from}->${change.to} (domain pos ${change.index + 1})`;
    if (!coveredSites.has(label)) add(label, change.category);
  }
  for (const change of unassigned.filter(change => !change.to)) {
    // The deleted residue is absent from the coordinate row for the next surviving residue.
    const signature = changeSignature(change, segment);
    const label = signature ? `${signature} (${scheme})` : `${change.from}del (domain pos ${change.index + 1})`;
    if (!coveredSites.has(label)) add(label, change.category);
  }
  const difference = hingeDifference(molecule, segment, annotations);
  for (const site of segment.eu?.evidence?.deletions ?? []) {
    if (difference?.moved.includes(site)) continue;
    const label = `${site.name} (${scheme})`;
    if (!site.canonical_gap && !coveredSites.has(label) && !entries.has(label)) add(difference ? 'Local reference difference: ' + label : label, 'other');
  }
  for (const { from, to, category } of segment.changes.filter(change => change.junction)) {
    add(!from ? `Junction insertion +${to}` : !to ? `Junction deletion -${from}` : `Junction substitution ${from}->${to}`, category);
  }
  return [...entries.values()];
}

export function pdfGroupMutations(molecule: AbmlMolecule, members: readonly Chain[], domainIndex: number,
  euByDomain?: ReadonlyMap<number, BackendEuNumbering>, annotations?: StructureAnnotations): PdfDomainMutation[] {
  const lists = members.map(chain => pdfDomainMutations(molecule, chain, chain.segments[domainIndex]!, euByDomain, annotations));
  const [first = []] = lists;
  const signature = (items: PdfDomainMutation[]) => items.map(({ label, category }) => JSON.stringify([label, category])).sort().join('\n');
  const firstSignature = signature(first);
  if (lists.every(items => signature(items) === firstSignature)) return first;
  return lists.flatMap((items, index) => items.map((item, itemIndex) => itemIndex ? item : { ...item, chain: members[index]!.chainIndex + 1 }));
}

export function lightTypeWarnings(chains: readonly Chain[], molecule: AbmlMolecule, annotations?: StructureAnnotations): ReadonlyMap<string, string> {
  const warnings = new Map<string, string>();
  function variableBefore(segments: readonly Segment[], index: number): Segment | undefined {
    const prior = segments[index - 1];
    return prior?.domain.type === 'L' && (prior.length === 1 || prior.length === 2) ? segments[index - 2] : prior;
  }
  function compare(v: Segment | undefined, c: Segment | undefined, clChain: number, vlChain: number, crossed = false): void {
    if (v?.domain.type !== 'VL' || c?.domain.type !== 'CL' || v.domain.split !== undefined || c.domain.split !== undefined) return;
    const vl = getDomainLightType(v.domain);
    const cl = getDomainLightType(c.domain);
    if (vl && cl && vl !== cl) warnings.set(`${clChain}:${c.domainIndex}`,
      `${crossed ? 'Light chain design note' : 'Light type mismatch'}: ${domainName(v)} on chain ${vlChain + 1} is ${vl}, while ${domainName(c)} on chain ${clChain + 1} is ${cl}.`);
  }
  for (const chain of chains) for (const c of chain.segments) compare(chain.segments[c.domainIndex - 1], c, chain.chainIndex, chain.chainIndex);
  const crossed = crossMabDetails(molecule, annotations).filter(arm => arm.crossed);
  for (const { ch1, cl } of crossed) {
    if (crossed.filter(arm => arm.ch1.domain.id === ch1.domain.id || arm.cl.domain.id === cl.domain.id).length !== 1) continue;
    if (molecule.chains[cl.chain]?.domains[cl.index - 1]?.type !== 'VH') continue;
    const prior = chains[ch1.chain]?.segments[ch1.index - 1];
    compare(prior?.domain.type === 'L' ? chains[ch1.chain]?.segments[ch1.index - 2] : prior,
      chains[cl.chain]?.segments[cl.index], cl.chain, ch1.chain, true);
  }
  const domainsById = new Map<number, { chain: number; segment: Segment } | null>();
  for (const chain of chains) for (const segment of chain.segments) {
    const { id, split } = segment.domain;
    if (id !== undefined) domainsById.set(id, split !== undefined || domainsById.has(id) ? null : { chain: chain.chainIndex, segment });
  }
  function uniquePartner(segment: Segment, expected: string): { chain: number; segment: Segment } | undefined {
    const { id, partners } = segment.domain;
    if (id === undefined || !domainsById.get(id)) return;
    const matches = [...new Set(partners)].map(partner => domainsById.get(partner));
    if (matches.some(match => !match)) return;
    const typed = matches.filter(match => match?.segment.domain.type === expected);
    const target = typed[0];
    if (typed.length === 1 && target?.segment.domain.partners.includes(id)) return target;
  }
  for (const chain of chains) for (const c of chain.segments) {
    const vh = variableBefore(chain.segments, c.domainIndex);
    if (c.domain.type !== 'CL' || vh?.domain.type !== 'VH' || warnings.has(`${chain.chainIndex}:${c.domainIndex}`)) continue;
    const pairedCh1 = uniquePartner(c, 'CH1');
    const pairedVl = uniquePartner(vh, 'VL');
    if (!pairedCh1 || !pairedVl || pairedCh1.chain === chain.chainIndex || pairedVl.chain !== pairedCh1.chain
        || variableBefore(chains[pairedCh1.chain]!.segments, pairedCh1.segment.domainIndex) !== pairedVl.segment
        || uniquePartner(pairedCh1.segment, 'CL')?.segment !== c || uniquePartner(pairedVl.segment, 'VH')?.segment !== vh) continue;
    compare(pairedVl.segment, c, chain.chainIndex, pairedVl.chain, true);
  }
  return warnings;
}

export function sequenceWarnings(lightWarnings: ReadonlyMap<string, string>, chain: Chain, segment: Segment): string[] {
  return [lightWarnings.get(`${chain.chainIndex}:${segment.domainIndex}`), ...segment.mutationWarnings,
    ...segment.numbering?.warnings ?? [], ...segment.variableNumbering?.warnings ?? [],
  ].filter((note): note is string => !!note);
}

export function sequenceReportDiagram(molecule: AbmlMolecule, layout: DiagramLayout, automaticLayout: DiagramLayout,
  annotations?: StructureAnnotations, bindings?: ReadonlyMap<number, DomainAnnotationBinding>, specificityDisplay?: SpecificityDisplay): string {
  return renderAbmlSvg(molecule, {
    layout, automaticLayout, comments: false, chainLabels: true, ...(specificityDisplay ? { specificityDisplay } : {}),
    ...(annotations ? { annotations } : {}), ...(bindings ? { bindings } : {}),
  });
}

export function buildChainSequenceReport({ molecule, moleculeName, formatSvg, annotations, bindings, unique = false, scheme = 'IMGT', status }: {
  molecule?: AbmlMolecule | undefined;
  moleculeName?: string | undefined;
  formatSvg?: string | undefined;
  annotations?: StructureAnnotations | undefined;
  bindings?: ReadonlyMap<number, DomainAnnotationBinding> | undefined;
  unique?: boolean;
  scheme?: VariableNumberingScheme;
  status?: string | undefined;
}): SequenceReport {
  const legend = [templateEvidence, 'X: unknown residue, not a predicted amino acid.'];
  if (unique) legend.push('Each group shows its first physical chain and sequence notes from all members.');
  if (!molecule || !formatSvg) {
    return { moleculeName, formatCaption: status || 'Structure and sequences unavailable.', chains: [], legend, cdrScheme: scheme };
  }
  const chains = assembleChains(molecule, bindings);
  const euByDomain = bindings && new Map([...bindings].flatMap(([id, { eu }]) => eu ? [[id, eu] as const] : []));
  const selections = unique ? groupChainSequences(chains).map((group, index) => ({
    chain: group.representative, members: group.chains, aligned: haveMatchingChainDomainStructure(group.chains),
    name: `Unique ${index + 1}`, source: [groupMembers(group), chainSource(group.isTemplate)].filter(Boolean).join(' / '), isTemplate: group.isTemplate,
  })) : chains.map(chain => ({
    chain, members: [chain], aligned: true, name: `Chain ${chain.chainIndex + 1}`, source: chainSource(chain.isTemplate), isTemplate: chain.isTemplate,
  }));
  const pdfChains = selections.map(({ chain, members, aligned, name, source, isTemplate }) => {
    const chainNotes = members.flatMap(member => fabTruncationWarnings(molecule, member.chainIndex));
    if (!aligned) chainNotes.push(`${name}: ${structureWarning}`);
    const fullRuns: SequenceTextRun[] = [];
    const projections = projectResidues(chain, scheme);
    let offset: number | null = 0;
    const domains = chain.segments.map(segment => {
      const length = segment.length;
      const start: number | null = offset === null || length === null ? null : offset + 1;
      offset = start === null || length === null ? null : start + length - 1;
      const runs = pdfRuns(segment, projections[segment.domainIndex]!);
      fullRuns.push(...runs);
      const selected = aligned ? members : [chain];
      const warnings: string[] = [];
      for (const member of selected) {
        const transfer = hingeDifference(molecule, member.segments[segment.domainIndex]!, annotations)?.transfer;
        if (transfer) warnings.push('Upper hinge transfer: ' + transfer.replace('→', '->').replace('–', '-'));
      }
      const range = length === null ? 'Length unresolved' : !length ? '0 aa'
        : start === null ? `${length} aa / chain position unresolved` : `Residues ${start}-${offset} / ${length} aa`;
      return {
        name: domainName(segment), range, notes: [...new Set(warnings)], runs,
        mutations: pdfGroupMutations(molecule, selected, segment.domainIndex, euByDomain, annotations),
      };
    });
    return { name, source, isTemplate, sequenceLength: chain.length, notes: [...new Set(chainNotes)], fullRuns: chain.sequence === null ? [] : fullRuns, domains };
  });
  const physicalChains = `${chains.length} physical ${chains.length === 1 ? 'chain' : 'chains'}`;
  return {
    abml:serializePortableAbml(molecule),moleculeName, formatSvg, formatCaption: status ?? (unique ? `${physicalChains} / ${pdfChains.length} unique sequence groups` : physicalChains),
    chains: pdfChains, legend, cdrScheme: scheme,
  };
}

export function batchRowPdfStructure(row: BatchDisplayRow) {
  if (!row.svg) return {};
  const molecule = withDomainMetadata(withDomainSequences(parseAbml(row.source).molecule, row.sequences), row.domainMetadata);
  const bindings = bindDomainAnnotationsSync(molecule, row.domainAnnotations);
  const automatic = layoutAbml(molecule, false, bindings);
  const layout = row.pins && Object.keys(row.pins).length ? pinLayout(automatic, row.pins) : automatic;
  return { molecule, bindings, formatSvg: sequenceReportDiagram(molecule, layout, automatic, row.annotations, bindings, row.specificityDisplay) };
}

export function batchPdfCaution(row: BatchDisplayRow): boolean {
  if (!row.svg) return false;
  const molecule = withDomainMetadata(withDomainSequences(parseAbml(row.source).molecule, row.sequences), row.domainMetadata);
  return assembleChains(molecule, bindDomainAnnotationsSync(molecule, row.domainAnnotations))
    .some(chain => chain.isTemplate || Boolean(ambiguousResidues(chain.sequence)));
}

export async function batchRowSequencePdf(row: BatchDisplayRow, t = sequenceImportText('en'), signal?: AbortSignal): Promise<Blob> {
  const { chainSequencePdf } = await import('./chain-sequence-pdf');
  const status = !row.svg ? row.statusReasons[0] ?? row.warnings[0]
    : row.classificationReviews.length ? t('vhhReviewTitle') : undefined;
  return chainSequencePdf(buildChainSequenceReport({
    ...batchRowPdfStructure(row), status: status?.split(/\r?\n/)[0], moleculeName: row.moleculeName ?? row.id, annotations: row.annotations,
  }), signal);
}

export function batchRowPdfFilename(row: Pick<BatchDisplayRow, 'id' | 'moleculeName'>): string {
  return moleculeFilename(row.moleculeName ?? row.id, 'molecule', '.pdf');
}

export async function batchSequencePdfZip(rows: readonly BatchDisplayRow[], progress: (done: number) => void, t = sequenceImportText('en'), signal?: AbortSignal): Promise<Blob> {
  const names = rows.map(batchRowPdfFilename);
  const nameKey = (name: string) => name.normalize('NFC').toLowerCase();
  const counts = new Map<string, number>();
  for (const name of names) counts.set(nameKey(name), (counts.get(nameKey(name)) ?? 0) + 1);
  const files = [];
  for (const [index, row] of rows.entries()) {
    signal?.throwIfAborted();
    const data = await batchRowSequencePdf(row, t, signal);
    const name = names[index]!;
    files.push({ name: counts.get(nameKey(name)) === 1 ? name : `row-${row.index + 1}/${name}`, data });
    progress(index + 1);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return storeZip(files, signal);
}
