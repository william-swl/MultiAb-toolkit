import { ABML_MODIFIERS } from './abml-model.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { validateAbml, validateAbmlSyntax } from './abml-validation.js';

export function serializeAbml(molecule: AbmlMolecule, options: { numbering?: 'preserve' | 'sequential'; includeSequences?: boolean } = {}): string {
  const sequential = options.numbering === 'sequential';
  const includeSequences = options.includeSequences ?? true;
  const ids = new Map<number, number>();
  const domainIds = new Map<AbmlDomain, number>();
  const error = (sequential ? validateAbml(molecule) : validateAbmlSyntax(molecule)).find(({ severity }) => severity === 'error');
  if (error) throw new Error(`Cannot ${sequential ? 'renumber' : 'serialize'} invalid AbML: ${error.message}`);
  if (sequential) {
    let next = 1;
    for (const { domains } of molecule.chains) {
      for (const domain of domains) {
        const id = domain.id === undefined ? next++ : (ids.get(domain.id) ?? next++);
        if (domain.id !== undefined) ids.set(domain.id, id);
        domainIds.set(domain, id);
      }
    }
  }

  const remap = (id: number) => ids.get(id) ?? id;
  const chains = molecule.chains.map(({ domains }) => domains.map((domain) => {
    const id = domainIds.get(domain) ?? domain.id;
    const modifiers = ABML_MODIFIERS.filter((modifier) => domain.modifiers.includes(modifier)).join('');
    const split = domain.split === undefined ? '' : `'${domain.split}`;
    const specificity = domain.specificity === undefined ? '' : `.${domain.specificity}`;
    const partners = domain.partners.length === 0 ? '' : `:${domain.partners.map(remap).join(',')}`;
    const reference = id === undefined ? '' : `(${id}${partners})`;
    const disulfides = domain.disulfides.length === 0 ? '' : `{${domain.disulfides.join(',')}}`;
    // NOTE consumes everything up to ], so it must be the last entry of its group.
    const comments = domain.commentGroups.map((group) => `[${[...group.filter(({ key }) => key !== 'NOTE'), ...group.filter(({ key }) => key === 'NOTE')].map(({ key, value }) => {
      const ownership = sequential && key === 'NOTE' && /^(@MultiAb:(?:kihDisulfide=owned:|referenceHingeBond=))(\d+)$/i.exec(value.trim());
      return `${key}:${ownership ? `${ownership[1]}${remap(Number(ownership[2]))}` : value}`;
    }).join(',')}]`).join('');
    return `${domain.type}${modifiers}${split}${specificity}${reference}${disulfides}${comments}`;
  }).join('-'));
  if (!includeSequences) return chains.join('|');
  const sequences = molecule.sequences.map(({ kind, id, value }) => `${kind}(${remap(id)})=${value};`);
  return [chains.join('|'), ...sequences].join('\n');
}

export function serializeStructureAbml(molecule: AbmlMolecule, options: { numbering?: 'preserve' | 'sequential' } = {}): string {
  return serializeAbml(molecule, { ...options, includeSequences: false });
}

/** Interchange copy, without private project notes or inline domain sequences. */
export function serializePortableAbml(molecule: AbmlMolecule): string {
  return serializeStructureAbml({ ...molecule, chains: molecule.chains.map(chain => ({ ...chain, domains: chain.domains.map(domain => ({
    ...domain, commentGroups: domain.commentGroups.map(group => group.flatMap(comment => {
      if (comment.key !== 'NOTE') return [comment];
      const value = comment.value.split(';').filter(part => !/^\s*@MultiAb:/i.test(part)).join(';').trim();
      return value ? [{ ...comment, value }] : [];
    })).filter(group => group.length),
  })) })) });
}
