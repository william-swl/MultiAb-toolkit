import { ABML_MODIFIERS } from './abml-model.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { validateAbml, validateAbmlSyntax } from './abml-validation.js';
import { remapDomainMetadata } from './project-domain-metadata.js';

export function renumberAbml(molecule: AbmlMolecule) {
  const error = validateAbml(molecule).find(({ severity }) => severity === 'error');
  if (error) throw new Error(`Cannot renumber invalid AbML: ${error.message}`);
  const idMap = new Map<number, number>();
  let next = 1;
  for (const { domains } of molecule.chains) for (const { id } of domains) {
    if (id === undefined) next++;
    else if (!idMap.has(id)) idMap.set(id, next++);
  }
  const remap = (id: number) => idMap.get(id) ?? id;
  let last = 0;
  const chains = molecule.chains.map(chain => ({ ...chain, domains: chain.domains.map(domain => {
    const id = domain.id === undefined ? last + 1 : remap(domain.id);
    last = Math.max(last, id);
    return { ...remapDomainMetadata(domain, remap), id, partners: domain.partners.map(remap) };
  }) }));
  return { molecule: { chains, sequences: molecule.sequences.map(record => ({ ...record, id: remap(record.id) })) }, idMap };
}

export function serializeAbml(molecule: AbmlMolecule, options: {
  numbering?: 'preserve' | 'sequential'; includeSequences?: boolean; includeComments?: boolean;
} = {}): string {
  if (options.numbering === 'sequential') molecule = renumberAbml(molecule).molecule;
  const error = validateAbmlSyntax(molecule).find(({ severity }) => severity === 'error');
  if (error) throw new Error(`Cannot serialize invalid AbML: ${error.message}`);
  const chains = molecule.chains.map(({ domains }) => domains.map((domain) => {
    const id = domain.id;
    const modifiers = ABML_MODIFIERS.filter((modifier) => domain.modifiers.includes(modifier)).join('');
    const split = domain.split === undefined ? '' : `'${domain.split}`;
    const specificity = domain.specificity === undefined ? '' : `.${domain.specificity}`;
    const partners = domain.partners.length === 0 ? '' : `:${domain.partners.join(',')}`;
    const reference = id === undefined ? '' : `(${id}${partners})`;
    const disulfides = domain.disulfides.length === 0 ? '' : `{${domain.disulfides.join(',')}}`;
    // NOTE consumes everything up to ], so it must be the last entry of its group and each further NOTE needs its own group.
    const comments = options.includeComments === false ? '' : domain.commentGroups.flatMap((group) => {
      const notes = group.filter(({ key }) => key === 'NOTE');
      const entries = (items: typeof group) => `[${items.map(({ key, value }) => `${key}:${value}`).join(',')}]`;
      return [entries([...group.filter(({ key }) => key !== 'NOTE'), ...notes.slice(0, 1)]), ...notes.slice(1).map(note => entries([note]))];
    }).join('');
    return `${domain.type}${modifiers}${split}${specificity}${reference}${disulfides}${comments}`;
  }).join('-'));
  if (options.includeSequences === false) return chains.join('|');
  const sequences = molecule.sequences.map(({ kind, id, value }) => `${kind}(${id})=${value};`);
  return [chains.join('|'), ...sequences].join('\n');
}

export function serializeStructureAbml(molecule: AbmlMolecule, options: { numbering?: 'preserve' | 'sequential' } = {}): string {
  return serializeAbml(molecule, { ...options, includeSequences: false });
}

/** Compact topology with sequential IDs, without comments or sequence records. */
export function serializeMinimalAbml(molecule: AbmlMolecule): string {
  return serializeAbml(molecule, { numbering: 'sequential', includeSequences: false, includeComments: false });
}

/** Interchange copy, without inline domain sequences. */
export function serializePortableAbml(molecule: AbmlMolecule): string {
  return serializeStructureAbml({ ...molecule, chains: molecule.chains.map(chain => ({ ...chain, domains: chain.domains.map(domain => ({
    ...domain, commentGroups: domain.commentGroups.map(group => group.flatMap(comment => {
      if (comment.key !== 'NOTE' || !/(^|;)\s*@MultiAb:/i.test(comment.value)) return [comment];
      const value = comment.value.split(';').filter(part => !/^\s*@MultiAb:/i.test(part)).join(';').trim();
      return value ? [{ ...comment, value }] : [];
    })).filter(group => group.length),
  })) })) });
}
