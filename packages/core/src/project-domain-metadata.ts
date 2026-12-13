import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import type { DisulfideEndpoint, ResidueDisulfide } from './residue-disulfide-evidence.js';
import type { JunctionEdit } from './junction-annotations.js';
import type { HumanLightType, HumanSubclass } from './sequence-references.js';
import { HUMAN_SUBCLASSES } from './sequence-references.js';

export interface RemovedFab {
  readonly hinge: number;
  readonly cl: number;
  readonly clSequence: string;
  readonly bonds: readonly ResidueDisulfide[];
}

export interface FcEditMetadata {
  readonly removedFab?: readonly RemovedFab[];
  readonly preset: string;
  readonly subclass: HumanSubclass;
  readonly mode: 'aseq' | 'ref';
  readonly owned: readonly number[];
  readonly combination?: string;
  readonly fromChars: string;
  readonly annotation: boolean;
}

export interface FrEditMetadata {
  readonly mode: 'aseq' | 'ref';
  readonly from: string;
  readonly annotation: boolean;
  readonly bond: boolean;
  readonly index: number;
  readonly signature: string;
}

export interface JunctionEditMetadata {
  readonly edit: JunctionEdit;
  readonly v: 'VH' | 'VL';
  readonly c: 'CH1' | 'CL';
  readonly source: string;
  readonly size: number;
  readonly prefix: string;
}

export interface JunctionObservation {
  readonly placement: 'constant' | 'linker';
  readonly operation: 'substitute' | 'insert';
  readonly reference: string;
  readonly observed: string;
}

export interface ProjectDomainMetadata {
  readonly subclass?: HumanSubclass | 'IgG2' | 'IgG3' | 'IgA' | 'IgM' | 'IgE' | undefined;
  readonly libraryCL?: true | undefined;
  readonly lightType?: HumanLightType | undefined;
  readonly fcEdits?: readonly FcEditMetadata[] | undefined;
  readonly frEdit?: FrEditMetadata | undefined;
  readonly junctionEdit?: JunctionEditMetadata | undefined;
  readonly observedJunction?: JunctionObservation | undefined;
  readonly kihDisulfideOwned?: number | undefined;
  /** Presence owns the preset annotation. The value records ownership of its modifier. */
  readonly presets?: Readonly<Record<string, boolean>> | undefined;
}

export type DomainMetadataMap = Readonly<Record<number, ProjectDomainMetadata>>;

export function setDomainMetadata(domain: AbmlDomain, patch: ProjectDomainMetadata): AbmlDomain {
  const { metadata, ...rest } = domain;
  const updated = Object.fromEntries(Object.entries({ ...metadata, ...patch }).filter(([, value]) => value !== undefined));
  return Object.keys(updated).length ? { ...rest, metadata: updated } : rest;
}

export function withDomainMetadata(molecule: AbmlMolecule, metadata?: DomainMetadataMap, previous?: AbmlMolecule): AbmlMolecule {
  if (!metadata) return molecule;
  const types = previous && new Map(previous.chains.flatMap(chain => chain.domains.map(domain => [domain.id, domain.type])));
  const domains = new Map(molecule.chains.flatMap(chain => chain.domains.map(domain => [domain.id, domain])));
  return { ...molecule, chains: molecule.chains.map(chain => ({ ...chain, domains: chain.domains.map(domain => {
    const { id } = domain;
    if (id === undefined || types && types.get(id) !== domain.type || !Object.hasOwn(metadata, id)) return domain;
    const entry = metadata[id]!;
    const peer = entry.kihDisulfideOwned;
    const other = domains.get(peer);
    return setDomainMetadata(domain, peer !== undefined && (!other || other.type !== 'CH3'
      || !(domain.disulfides[domain.partners.indexOf(peer)] || other.disulfides[other.partners.indexOf(id)]))
      ? { ...entry, kihDisulfideOwned: undefined } : entry);
  }) })) };
}

export function extractDomainMetadata(molecule: AbmlMolecule): DomainMetadataMap | undefined {
  const entries = molecule.chains.flatMap(chain => chain.domains.flatMap(({ id, metadata }) =>
    id !== undefined && metadata && Object.keys(metadata).length ? [[id, metadata] as const] : []));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function remapDomainMetadata(domain: AbmlDomain, remap: (id: number) => number): AbmlDomain {
  const peer = domain.metadata?.kihDisulfideOwned;
  return peer === undefined ? domain : setDomainMetadata(domain, { kihDisulfideOwned: remap(peer) });
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const integer = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const subclass = (value: unknown) => HUMAN_SUBCLASSES.some(item => item === value);
const mode = (value: unknown) => value === 'aseq' || value === 'ref';
const letters = (value: unknown, pattern = /^[A-Z]+$/) => typeof value === 'string' && pattern.test(value);
const residue = (value: unknown) => letters(value, /^[ACDEFGHIKLMNPQRSTVWY]{1,2}$/);
const optional = (value: unknown, check: (entry: unknown) => boolean) => value === undefined || check(value);
const validText = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 500;

function isDisulfideEndpoint(value: unknown): value is DisulfideEndpoint {
  if (!value || typeof value !== 'object') return false;
  const site = value as Partial<Record<keyof DisulfideEndpoint, unknown>>;
  return integer(site.domainId, 1) && integer(site.position, 1) && integer(site.chainPosition, 1)
    && validText(site.chain) && typeof site.sequence === 'string' && site.sequence.length <= 2500 && letters(site.sequence) && site.sequence[Number(site.position) - 1] === 'C';
}

export function isResidueDisulfide(value: unknown): value is ResidueDisulfide {
  if (!value || typeof value !== 'object') return false;
  const bond = value as Partial<Record<keyof ResidueDisulfide, unknown>>;
  return isDisulfideEndpoint(bond.left) && isDisulfideEndpoint(bond.right) && bond.left.domainId !== bond.right.domainId
    && (bond.evidence === 'predicted' || bond.evidence === 'annotated' || bond.evidence === 'canonical') && validText(bond.source);
}

const validFcEdit = (value: unknown) => object(value) && typeof value.preset === 'string' && subclass(value.subclass) && mode(value.mode)
  && optional(value.removedFab, list => Array.isArray(list) && list.every(item => object(item)
    && integer(item.hinge, 1) && integer(item.cl, 1) && typeof item.clSequence === 'string'
    && Array.isArray(item.bonds) && item.bonds.every(isResidueDisulfide)))
  && optional(value.combination, id => typeof id === 'string')
  && Array.isArray(value.owned) && value.owned.every(index => integer(index)) && letters(value.fromChars) && typeof value.annotation === 'boolean';
const validFrEdit = (value: unknown) => object(value) && mode(value.mode) && letters(value.from, /^[ACDEFGHIKLMNPQRSTVWY]$/)
  && typeof value.annotation === 'boolean' && typeof value.bond === 'boolean' && integer(value.index)
  && letters(value.signature, value.mode === 'ref' ? /^[A-Z0-9]+_\d+$/ : /^[A-Z]+$/);
const validJunctionEdit = (value: unknown) => object(value) && object(value.edit) && (value.v === 'VH' || value.v === 'VL')
  && (value.c === 'CH1' || value.c === 'CL') && typeof value.source === 'string' && !!value.source && integer(value.size, 1)
  && letters(value.prefix, /^[A-Z]{1,8}$/) && (value.edit.kind === 'delete' ? value.edit.count === 1 || value.edit.count === 2
    : (value.edit.kind === 'insert' || value.edit.kind === 'substitute') && residue(value.edit.residue));
const validObservation = (value: unknown) => object(value) && (value.placement === 'constant' || value.placement === 'linker')
  && residue(value.observed) && (value.operation === 'insert' ? value.reference === ''
    : value.operation === 'substitute' && residue(value.reference) && value.reference !== value.observed);

function validEntry(value: unknown): boolean {
  return object(value) && optional(value.subclass, entry => subclass(entry) || entry === 'IgG2' || entry === 'IgG3' || entry === 'IgA' || entry === 'IgM' || entry === 'IgE')
    && optional(value.libraryCL, entry => entry === true)
    && optional(value.lightType, entry => entry === 'kappa' || entry === 'lambda')
    && optional(value.fcEdits, entry => Array.isArray(entry) && entry.every(validFcEdit))
    && optional(value.frEdit, validFrEdit) && optional(value.junctionEdit, validJunctionEdit)
    && optional(value.observedJunction, validObservation) && optional(value.kihDisulfideOwned, entry => integer(entry, 1))
    && optional(value.presets, entry => object(entry) && Object.values(entry).every(flag => typeof flag === 'boolean'));
}

export function readDomainMetadata(value: unknown): DomainMetadataMap | undefined {
  if (!object(value) || !Object.entries(value).every(([id, entry]) => /^[1-9]\d*$/.test(id) && integer(Number(id), 1) && validEntry(entry))) return undefined;
  return value as DomainMetadataMap;
}
