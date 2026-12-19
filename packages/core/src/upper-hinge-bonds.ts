import { declaredDisulfidesForDomain, setAbmlPair, updateAbmlDomains } from './abml-edit.js';
import type { AbmlMolecule } from './abml-model.js';
import { shiftedCysteinePosition } from './chain-sequences.js';
import type { StructureAnnotations } from './crossmab.js';
import { setDomainMetadata, type RemovedFab } from './project-domain-metadata.js';
import type { ResidueDisulfide } from './residue-disulfide-evidence.js';

export const upperHingeEdit = (id: string) => id === 'C220S' || id === 'H-upper-del';
const sequence = (m: AbmlMolecule, id: number) => m.sequences.find(s => s.kind === 'ASEQ' && s.id === id)?.value ?? '';
const light = (m: AbmlMolecule, id: number) => m.chains.some(c => c.domains.some(d => d.id === id && d.type === 'CL'));
const matches = (bond: ResidueDisulfide, a: number, b: number) =>
  bond.left.domainId === a && bond.right.domainId === b || bond.left.domainId === b && bond.right.domainId === a;

export function implicitFabPartner(m: AbmlMolecule, chain: number, index: number): boolean {
  const domains = m.chains[chain]!.domains;
  const ch1 = domains.slice(0, index).reverse().find(d => d.type !== 'L');
  if (ch1?.type === 'CL') return true;
  const hinge = domains[index]?.id;
  if (ch1?.type !== 'CH1' || hinge === undefined) return false;
  const declared = declaredDisulfidesForDomain(m, hinge);
  return m.chains.some((other, i) => i !== chain && other.domains.some(cl =>
    cl.type === 'CL' && cl.id !== undefined && !declared.has(cl.id)
    && (ch1.partners.includes(cl.id) || ch1.id !== undefined && cl.partners.includes(ch1.id))
    && !declaredDisulfidesForDomain(m, cl.id).size));
}

function restorable(m: AbmlMolecule, record: RemovedFab, annotations?: StructureAnnotations) {
  const { hinge, cl, bonds, clSequence } = record;
  if (!light(m, cl) || sequence(m, cl) !== clSequence || declaredDisulfidesForDomain(m, cl).size) return false;
  const occupied = annotations?.disulfides?.flatMap(b => [b.left, b.right]) ?? [];
  return bonds.every(b => matches(b, hinge, cl) && [b.left, b.right].every(site =>
    sequence(m, site.domainId) === site.sequence && !occupied.some(s => s.domainId === site.domainId && s.position === site.position)));
}

export function syncUpperHinge(before: AbmlMolecule, next: AbmlMolecule, hinge: number | undefined,
  preset: string, enabled: boolean, annotations?: StructureAnnotations): AbmlMolecule {
  if (!upperHingeEdit(preset) || hinge === undefined) return next;
  if (!enabled) {
    const domain = before.chains.flatMap(c => c.domains).find(d => d.id === hinge);
    const records = domain?.metadata?.fcEdits?.find(e => e.preset === preset)?.removedFab ?? [];
    for (const record of records) {
      if (record.hinge === hinge && restorable(next, record, annotations)) {
        next = setAbmlPair(next, hinge, record.cl, Math.max(1, record.bonds.length));
      }
    }
    return next;
  }
  const removedFab: RemovedFab[] = [];
  for (const [cl, count] of declaredDisulfidesForDomain(before, hinge)) {
    if (!light(before, cl)) continue;
    const clSequence = sequence(before, cl);
    const known = annotations?.disulfides?.filter(b => matches(b, hinge, cl) && [b.left, b.right].every(site =>
      sequence(before, site.domainId) === site.sequence)) ?? [];
    const bonds = known.filter(b => {
      const site = b.left.domainId === hinge ? b.left : b.right;
      return shiftedCysteinePosition(site.sequence, sequence(next, hinge), site.position) === null;
    });
    const retained = known.length - bonds.length;
    if (retained >= count && !bonds.length) continue;
    next = setAbmlPair(next, hinge, cl, retained || null);
    removedFab.push({ hinge, cl, clSequence, bonds });
  }
  return updateAbmlDomains(next, domain => domain.id !== hinge ? domain : setDomainMetadata(domain, {
    fcEdits: domain.metadata?.fcEdits?.map(e => e.preset === preset ? { ...e, removedFab } : e),
  }));
}
