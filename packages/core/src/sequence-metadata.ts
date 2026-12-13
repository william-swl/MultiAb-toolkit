import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { setDomainMetadata } from './project-domain-metadata.js';
import { HUMAN_SUBCLASSES } from './sequence-references.js';
import type { HumanLightType, HumanSubclass } from './sequence-references.js';

export function isImportOnly(subclass?: string, accession?: string): boolean {
  return subclass === 'IgG2' || subclass === 'IgG3' || /^P018(?:59|60)(?:-1)?$/.test(accession ?? '');
}

export function getDomainSubclass(d: AbmlDomain): HumanSubclass | null {
  return HUMAN_SUBCLASSES.find(subclass => subclass === d.metadata?.subclass) ?? null;
}

function nonIggSubclass(domain: Pick<AbmlDomain, 'metadata'>) {
  const subclass = domain.metadata?.subclass;
  return subclass === 'IgA' || subclass === 'IgM' || subclass === 'IgE' ? subclass : undefined;
}

export function isNonIggConstant(domain: Pick<AbmlDomain, 'metadata'>): boolean {
  return nonIggSubclass(domain) !== undefined;
}

export function findNonIggConstantDomains(molecule: AbmlMolecule) {
  return molecule.chains.flatMap(({ domains }, chain) => domains.flatMap((domain, index) => {
    const subclass = nonIggSubclass(domain);
    return subclass ? [{ chain, index, subclasses: [subclass] }] : [];
  }));
}

export function clearNonIggSubclasses(molecule: AbmlMolecule): AbmlMolecule {
  return { ...molecule, chains: molecule.chains.map(chain => ({
    ...chain, domains: chain.domains.map(domain => isNonIggConstant(domain) ? setDomainMetadata(domain, { subclass: undefined }) : domain),
  })) };
}
export function setDomainSubclass(d: AbmlDomain, v: HumanSubclass | null): AbmlDomain {
  if (v !== null && !HUMAN_SUBCLASSES.includes(v)) throw new Error('Unsupported human IgG subclass');
  return setDomainMetadata(d, { subclass: v ?? undefined });
}
export function getDomainLightType(d: AbmlDomain): HumanLightType | null {
  return d.metadata?.lightType ?? null;
}
export function setDomainLightType(d: AbmlDomain, v: HumanLightType | null): AbmlDomain {
  if (v !== null && v !== 'kappa' && v !== 'lambda') throw new Error('Unsupported human light chain type');
  return setDomainMetadata(d, { lightType: v ?? undefined });
}
