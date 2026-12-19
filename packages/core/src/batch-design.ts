import { parseAbml } from './abml-parser.js';
import { serializeStructureAbml } from './abml-serializer.js';
import { setSpecificityAntigen, updateAbmlDomains } from './abml-edit.js';
import { extractDomainSequences, withDomainSequences } from './abml-model.js';
import type { AbmlMolecule, DomainSequence } from './abml-model.js';
import { extractDomainMetadata, withDomainMetadata, setDomainMetadata } from './project-domain-metadata.js';
import type { DomainMetadataMap } from './project-domain-metadata.js';
import { getLightConstantReference, LIGHT_REFERENCES, LAMBDA_CONSTANT_REFERENCES } from './sequence-references.js';
import type { HumanLightType, LightConstantGene } from './sequence-references.js';
import { bindDomainAnnotationsSync, carryForwardDomainAnnotations } from './domain-annotations.js';
import type { DomainAnnotation } from './domain-annotations.js';
import { applyFrPreset, findFvUnits } from './fr-sequence.js';
import { ABML_PRESETS, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import { getJunctionEdit, junctionSpan } from './junction-annotations.js';
import { localEndpoints, matureClPosition, residueDisulfideDetails, validatedStructureAnnotations } from './crossmab.js';
import type { StructureAnnotations } from './crossmab.js';

export interface DesignFormat {
  abml: string;
  sequences?: readonly DomainSequence[] | undefined;
  domainMetadata?: DomainMetadataMap | undefined;
  domainAnnotations?: readonly DomainAnnotation[] | undefined;
  annotations?: StructureAnnotations | undefined;
}
export interface DesignUnit {
  vh: string;
  vl: string;
  lightType?: HumanLightType;
  clOverride?: LightConstantGene;
  heavy?: DomainAnnotation;
  light?: DomainAnnotation;
  fr?: boolean;
}
const variable = (type: string) => ['VH', 'VL', 'VHH'].includes(type);

export function formatSlotProfile(m: AbmlMolecule) {
  const profile = inspectFormatSlots(m);
  const {slots} = profile;
  const fvCount = slots.filter(x=>x.kind==='fv').length;
  const vhhCount = slots.filter(x=>x.kind==='vhh').length;
  const composition = [fvCount && 'Fv', vhhCount && 'VHH'].filter(Boolean).join(' + ');
  const valid = profile.valid && fvCount+vhhCount===slots.length && slots.every(x=>
    x.kind!=='vhh'|| !m.chains.some(c=>c.domains.some(d=>['VH','VL'].includes(d.type)&&d.specificity?.includes(x.code))));
  return {...profile, valid, total:slots.length, fvCount,vhhCount,composition,
    signature:slots.map(x=>'.'+x.code+' '+(x.kind==='fv'?'Fv':x.kind.toUpperCase())).join(' · ')};
}

export function inspectFormatSlots(m: AbmlMolecule) {
  const domains = m.chains.flatMap(c => c.domains);
  const vars = domains.filter(d => variable(d.type));
  const codes = [...new Set(vars.flatMap(d => [...(d.specificity ?? '')]))].sort();
  const commonLightDomainIds = new Set<number>();
  const slots = codes.map(code => {
    const nodes = vars.filter(d => d.specificity?.includes(code));
    const types = new Set(nodes.map(d => d.type));
    const kind = types.has('VHH') ? 'vhh' : types.size === 2 ? 'fv' : types.has('VH') ? 'vh-only' : 'vl-only';
    const lightDomainIds: number[] = [];
    for (const { domains: chain } of m.chains)
      chain.forEach((d, i) => {
        if (d.type !== 'CL' || d.id === undefined) return;
        const previous = chain
          .slice(0, i)
          .reverse()
          .find(x => x.type !== 'L');
        if (!previous || !nodes.includes(previous)) return;
        if (previous.type === 'VH' && !nodes.some(x => x.type === 'VL')) return;
        lightDomainIds.push(d.id);
        if ((previous.specificity?.length ?? 0) > 1) commonLightDomainIds.add(d.id);
      });
    return {
      code,
      kind,
      lightDomainIds,
      domainIds: nodes.flatMap(d => (d.id === undefined ? [] : [d.id])),
      antigen: nodes
        .find(d => d.specificity === code)
        ?.commentGroups.flat()
        .find(x => x.key === 'ANTI')?.value,
      usesCommonLight: nodes.some(d => d.type === 'VL' && d.specificity!.length > 1),
    };
  });
  return {
    slots,
    commonLightDomainIds: [...commonLightDomainIds],
    hasCommonLight: slots.some(s => s.usesCommonLight),
    valid: !!slots.length && vars.every(d => d.specificity && d.id !== undefined),
  };
}

export function swapFormatSpecificities(abml: string, a: string, b: string) {
  const m = parseAbml(abml).molecule;
  if (a === b) return serializeStructureAbml(m);
  const codes = inspectFormatSlots(m).slots.map(s => s.code);
  if (!codes.includes(a) || !codes.includes(b)) throw Error('INVALID_SLOT');
  return serializeStructureAbml(
    updateAbmlDomains(m, d => {
      if (!d.specificity || ![a, b].some(c => d.specificity!.includes(c))) return d;
      return {
        ...d,
        specificity: [...d.specificity]
          .map(c => (c === a ? b : c === b ? a : c))
          .sort()
          .join(''),
      };
    })
  );
}

const lightType = (u: DesignUnit) => u.lightType ?? (u.clOverride && u.clOverride !== 'IGKC' ? 'lambda' : 'kappa');
const ref = (u: DesignUnit) => getLightConstantReference(lightType(u), u.clOverride);
export function commonLightConflict(units: DesignUnit[]) {
  return units.some(u => u.vl !== units[0]!.vl || ref(u).gene !== ref(units[0]!).gene || !!u.fr !== !!units[0]!.fr);
}

export function substituteFormatSpecificities(
  format: DesignFormat,
  assignments: Record<string, DesignUnit>,
  options: { commonLightSource?: string; antigens?: Record<string, string> } = {}
) {
  const original = withDomainMetadata(
    withDomainSequences(parseAbml(format.abml).molecule, format.sequences),
    format.domainMetadata
  );
  const info = inspectFormatSlots(original);
  if (!info.valid) throw Error('INVALID_FORMAT');
  const light = new Map<number, DesignUnit>(),
    owners = new Map<number, string>(),
    replaced = new Set<number>();
  const warnings: string[] = [],
    changes: { slot: string; domainId: number; fromGene: string; toGene: string }[] = [];
  for (const s of info.slots) {
    const u = assignments[s.code];
    if (!u || !u.vh || (u.vl ? 'fv' : 'vhh') !== s.kind) throw Error('SLOT_KIND_MISMATCH');
    if (u.vl) ref(u);
    for (const id of s.lightDomainIds) {
      light.set(id, u);
      owners.set(id, s.code);
    }
  }
  for (const { domains } of original.chains)
    for (const d of domains) {
      if (d.type !== 'VL' || !d.specificity || d.specificity.length < 2) continue;
      const codes = [...d.specificity];
      const source = options.commonLightSource;
      if (commonLightConflict(codes.map(c => assignments[c]!)) && (!source || !codes.includes(source)))
        throw Error('COMMON_LIGHT_CONFLICT');
      const key = source && codes.includes(source) ? source : codes[0]!;
      const cl = domains.slice(domains.indexOf(d) + 1).find(x => x.type !== 'L');
      for (const id of [d.id, cl?.type === 'CL' ? cl.id : undefined])
        if (id !== undefined) {
          light.set(id, assignments[key]!);
          owners.set(id, key);
        }
    }
  const sequences: DomainSequence[] = [],
    records: DomainAnnotation[] = [];
  const replacements = new Map<number, string>();
  const targets = new Set(
    original.chains.flatMap(c => c.domains.flatMap(d => (variable(d.type) && d.id !== undefined ? [d.id] : [])))
  );
  let molecule = updateAbmlDomains(original, (d, address) => {
    const id = d.id;
    if (id === undefined) return d;
    const code = owners.get(id) ?? d.specificity;
    const u = light.get(id) ?? (code ? assignments[code] : undefined);
    if (!u || (!targets.has(id) && !light.has(id))) return d;
    replaced.add(id);
    const size = d.type === 'CL' ? ref(u).sequence.length : d.type === 'VL' ? u.vl.length : u.vh.length;
    d = {
      ...d,
      commentGroups: d.commentGroups.map(group => group.map(c => (c.key === 'LENGTH' ? { ...c, value: String(size) } : c))),
    };
    if (d.type === 'CL') {
      const target = ref(u),
        value = original.sequences.find(x => x.id === id && x.kind === 'ASEQ')?.value;
      const previous = original.chains[address.chain]!.domains.slice(0, address.index).reverse().find(x => x.type !== 'L');
      const edit = getJunctionEdit(d);
      const span = junctionSpan(edit);
      const custom = value && !edit && [LIGHT_REFERENCES.kappa, ...LAMBDA_CONSTANT_REFERENCES].some(x =>
        value.slice(2) === x.sequence.slice(2) && value !== x.sequence && !(previous?.type === 'VH' && value === x.sequence.replace(/^RT/, 'AS')));
      const inserted = value && !edit && [LIGHT_REFERENCES.kappa, ...LAMBDA_CONSTANT_REFERENCES].find(x =>
        value.endsWith(x.sequence) && value.length > x.sequence.length && value.length <= x.sequence.length + 2);
      if (custom && !value.endsWith(target.sequence.slice(2))) throw Error('CHECK_ELBOW');
      const sequence = custom ? value : inserted ? value!.slice(0, -inserted.sequence.length) + target.sequence
        : edit ? span.added + target.sequence.slice(span.removed)
        : previous?.type === 'VH' && target.gene === 'IGKC' ? target.sequence.replace(/^RT/, 'AS') : target.sequence;
      if (previous?.type === 'VH' && (target.gene !== 'IGKC' || custom || inserted || edit)) warnings.push('CHECK_ELBOW');
      replacements.set(id, sequence);
      const before = value
        ? [LIGHT_REFERENCES.kappa, ...LAMBDA_CONSTANT_REFERENCES].find(x => x.sequence === value || (previous?.type === 'VH' && x.sequence.replace(/^RT/, 'AS') === value))
        : LIGHT_REFERENCES[d.metadata?.lightType ?? 'kappa'];
      if (value && !before && !custom && !inserted && !edit) warnings.push('CL_MUTATION_RESET');
      if (before?.gene !== target.gene)
        changes.push({ slot: code!, domainId: id, fromGene: before?.gene ?? '?', toGene: target.gene });
      sequences.push({ id, kind: 'ASEQ', value: sequence });
      d = { ...d, commentGroups: d.commentGroups.map(group => group.map(c => c.key === 'LENGTH' ? { ...c, value: String(sequence.length) } : c)) };
      return setDomainMetadata(d, {
        lightType: lightType(u),
        libraryCL: undefined,
        junctionEdit: undefined,
        observedJunction: undefined,
      });
    }
    const vl = d.type === 'VL',
      evidence = vl ? u.light : u.heavy;
    if (
      vl &&
      original.chains[address.chain]!.domains[address.index + 1]?.type === 'CH1' &&
      (d.metadata?.lightType ?? 'kappa') !== lightType(u)
    )
      warnings.push('CHECK_ELBOW');
    sequences.push({ id, kind: 'ASEQ', value: vl ? u.vl : u.vh });
    if (evidence) records.push({ ...evidence, domain_id: id });
    let next = setDomainMetadata(d, { frEdit: undefined, ...(vl ? { lightType: lightType(u) } : {}) });
    for (const preset of ABML_PRESETS)
      if (preset.id.startsWith('DSFV-') && hasAbmlPreset(next, preset)) next = setAbmlPreset(next, preset, false);
    return { ...next, disulfides: next.disulfides.map((count, i) => (targets.has(next.partners[i]!) ? 0 : count)) };
  });
  molecule = withDomainSequences({ ...molecule, sequences: [] }, [
    ...extractDomainSequences(original).filter(s => !replaced.has(s.id)),
    ...sequences,
  ]);
  for (const { code } of info.slots)
    if (options.antigens?.[code] !== undefined) molecule = setSpecificityAntigen(molecule, code, options.antigens[code]!);
  let annotations = validatedStructureAnnotations(original, format.annotations);
  if (annotations) {
    const arms = annotations.arms.map(arm => {
      const clSequence = replacements.get(arm.cl);
      const endpoints = localEndpoints(arm);
      const cl = clSequence && matureClPosition(clSequence);
      if (!clSequence || clSequence === arm.clSequence) return arm;
      if (!endpoints && arm.bond === 'unknown') return { ...arm, clSequence };
      if (!cl || !endpoints || endpoints.cl !== matureClPosition(arm.clSequence)) throw Error('CHECK_ELBOW');
      return { ...arm, clSequence, endpoints: { ...endpoints, cl } };
    });
    const disulfides = (annotations.disulfides ?? []).filter(b =>
      ![b.left, b.right].some(s => targets.has(s.domainId))).map(bond => {
      const rebase = (site: typeof bond.left) => {
        const sequence = replacements.get(site.domainId);
        if (!sequence || sequence === site.sequence) return site;
        const position = matureClPosition(sequence);
        if (!position || site.position !== matureClPosition(site.sequence)) throw Error('CHECK_ELBOW');
        return { ...site, sequence, position };
      };
      const left = rebase(bond.left), right = rebase(bond.right);
      return left === bond.left && right === bond.right ? bond : { left, right, evidence: 'predicted' as const, source: 'Batch Design · CL 214' };
    });
    const details = residueDisulfideDetails(molecule, { version: 1, arms, disulfides });
    if (details.length !== disulfides.length) throw Error('CHECK_ELBOW');
    annotations = validatedStructureAnnotations(molecule, { version: 1, arms, disulfides: details.map(({ bond, leftPosition, rightPosition }) => ({
      ...bond, left: { ...bond.left, chainPosition: leftPosition }, right: { ...bond.right, chainPosition: rightPosition },
    })) });
    if ((annotations?.arms.length ?? 0) !== arms.length) throw Error('CHECK_ELBOW');
  }
  let domainAnnotations: readonly DomainAnnotation[] = [
    ...(format.domainAnnotations ?? []).filter(r => !replaced.has(r.domain_id)),
    ...records,
  ];
  const pending = new Set(info.slots.filter(s => assignments[s.code]?.fr).flatMap(s => s.domainIds));
  if (pending.size) {
    const bindings = bindDomainAnnotationsSync(molecule, domainAnnotations);
    for (const pair of findFvUnits(molecule)) {
      if (!pending.has(pair.vh.id)) continue;
      const edit = applyFrPreset(molecule, annotations, pair, bindings);
      if (!edit.ok) throw Error(edit.reason);
      domainAnnotations = carryForwardDomainAnnotations(molecule, edit.molecule, domainAnnotations);
      molecule = edit.molecule;
      annotations = edit.annotations;
      pending.delete(pair.vh.id);
      pending.delete(pair.vl.id);
    }
    if (pending.size) throw Error('FR_PAIR_MISSING');
  }
  return {
    abml: serializeStructureAbml(molecule),
    sequences: extractDomainSequences(molecule),
    domainMetadata: extractDomainMetadata(molecule),
    domainAnnotations,
    annotations,
    warnings,
    changes,
  };
}
