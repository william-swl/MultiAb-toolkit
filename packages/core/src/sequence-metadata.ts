import { newAbmlComment } from './abml-model.js';
import type { AbmlComment, AbmlDomain, AbmlMolecule } from './abml-model.js';
import { HUMAN_SUBCLASSES } from './sequence-references.js';
import type { HumanLightType, HumanSubclass } from './sequence-references.js';

export const subclassKey = '@MultiAb:subclass=';
export const lightTypeKey = '@MultiAb:lightType=';
function metadata(d: AbmlDomain, prefix: string) {
  const notes = d.commentGroups.flat().filter(c => c.key === 'NOTE' && c.value.trim().startsWith(prefix));
  return notes.length === 1 ? notes[0]!.value.trim().slice(prefix.length) : null;
}
export function hasMetadata(d: AbmlDomain, prefix: string): boolean {
  return d.commentGroups.flat().some(c => c.key === 'NOTE' && c.value.trim().startsWith(prefix));
}
function replaceMetadata(d: AbmlDomain, key: string, value: string | null): AbmlDomain {
  const groups = d.commentGroups.map(group => group.filter(c => c.key !== 'NOTE' || !c.value.trim().startsWith(key))).filter(g => g.length);
  if (value !== null) groups.push([newAbmlComment('NOTE', key + value)]);
  return { ...d, commentGroups: groups };
}
/** Domain-local subclass reference. No chain-wide inheritance. */
export function getDomainSubclass(d: AbmlDomain): HumanSubclass | null {
  const v = metadata(d, subclassKey);
  return HUMAN_SUBCLASSES.find(subclass => subclass === v) ?? null;
}

function nonIggSubclass(comment: AbmlComment) {
  const note = comment.value.trim();
  if (comment.key !== 'NOTE' || !note.startsWith(subclassKey)) return undefined;
  const value = note.slice(subclassKey.length);
  return value === 'IgA' || value === 'IgM' || value === 'IgE' ? value : undefined;
}

export function isNonIggConstant(domain: AbmlDomain): boolean {
  return domain.commentGroups.some(group => group.some(nonIggSubclass));
}

export function findNonIggConstantDomains(molecule: AbmlMolecule) {
  return molecule.chains.flatMap(({ domains }, chain) => domains.flatMap((domain, index) => {
    const subclasses = domain.commentGroups.flat().map(nonIggSubclass).filter(value => value !== undefined);
    return subclasses.length ? [{ chain, index, subclasses }] : [];
  }));
}

export function clearNonIggSubclasses(molecule: AbmlMolecule): AbmlMolecule {
  return { ...molecule, chains: molecule.chains.map(chain => ({
    ...chain, domains: chain.domains.map(domain => isNonIggConstant(domain) ? {
      ...domain, commentGroups: domain.commentGroups.map(group => group.filter(note => !nonIggSubclass(note))).filter(group => group.length),
    } : domain),
  })) };
}
export function setDomainSubclass(d: AbmlDomain, v: HumanSubclass | null): AbmlDomain {
  if (v !== null && !HUMAN_SUBCLASSES.includes(v)) throw new Error('Unsupported human IgG subclass');
  return replaceMetadata(d, subclassKey, v);
}
/** Domain-local NOTE:@MultiAb:lightType=kappa or lambda. No inference from its partner. */
export function getDomainLightType(d: AbmlDomain): HumanLightType | null {
  const v = metadata(d, lightTypeKey);
  return v === 'kappa' || v === 'lambda' ? v : null;
}
export function setDomainLightType(d: AbmlDomain, v: HumanLightType | null): AbmlDomain {
  if (v !== null && v !== 'kappa' && v !== 'lambda') throw new Error('Unsupported human light chain type');
  return replaceMetadata(d, lightTypeKey, v);
}
export function remapBondNote(value: string, remap: (id: number) => number): string {
  const ownership = /^(@MultiAb:(?:kihDisulfide=owned:|referenceHingeBond=))(\d+)$/i.exec(value.trim());
  return ownership ? `${ownership[1]}${remap(Number(ownership[2]))}` : value;
}
