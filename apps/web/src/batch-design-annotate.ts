import { parseAbml } from '@multiab/core';
import { editUnit } from './batch-design-state';
import type { Unit } from './batch-design-state';
import { SequenceRequestError, annotateSequences, loadAnnotationEndpoint } from './sequence-request';
import type { SequenceMolecule } from './sequence-request';
export function trimUnit(u: Unit, m: SequenceMolecule): Unit {
  const domains = parseAbml(m.abml).molecule.chains.flatMap(c => c.domains);
  function read(types: string[], raw: string) {
    const found = domains.filter(d => types.includes(d.type));
    const id = found[0]?.id;
    const value = m.sequences?.find(s => s.id === id && s.kind === 'ASEQ')?.value;
    if (found.length !== 1 || !id || !value || !raw.includes(value)) throw Error('invalidUnit');
    return { id, value, evidence: m.domainAnnotations?.find(a => a.domain_id === id) };
  }
  const h = read(['VH', 'VHH'], u.rawH),
    l = u.rawL ? read(['VL'], u.rawL) : undefined;
  const lightType =
    l &&
    (m.domainMetadata?.[l.id]?.lightType ??
      domains
        .filter(d => d.type === 'CL' && d.id !== undefined)
        .map(d => m.domainMetadata?.[d.id!]?.lightType)
        .find(Boolean));
  return {
    ...u,
    vh: h.value,
    vl: l?.value ?? '',
    ...(lightType ? { lightType } : {}),
    ...(h.evidence ? { heavy: h.evidence } : {}),
    ...(l?.evidence ? { light: l.evidence } : {}),
    state: h.evidence?.classification_review ? 'review' : 'ready',
  };
}
export async function annotateUnit(u: Unit, signal: AbortSignal) {
  const chains = [{ name: 'H', sequence: u.rawH }, ...(u.rawL ? [{ name: 'L', sequence: u.rawL }] : [])];
  return trimUnit(u, await annotateSequences(chains, loadAnnotationEndpoint(), signal));
}

export function scheduleAnnotations(
  units: Unit[],
  running: Map<Unit, AbortController>,
  apply: (original: Unit, result: Unit) => void,
  request = annotateUnit
) {
  for (const [unit, controller] of running) {
    if (units.includes(unit)) continue;
    running.delete(unit);
    const current = units.find(x => x.id === unit.id && x.state === 'pending' && x.rawH === unit.rawH && x.rawL === unit.rawL);
    if (current) running.set(current, controller);
    else controller.abort();
  }
  for (const unit of units) {
    if (running.size >= 2) break;
    if (unit.state !== 'pending' || running.has(unit)) continue;
    const controller = new AbortController();
    running.set(unit, controller);
    function finish(next: Unit) {
      if (controller.signal.aborted) return;
      const current = [...running.keys()].find(x => running.get(x) === controller);
      if (!current) return;
      running.delete(current);
      apply(current, current === unit ? next : editUnit(next, current));
    }
    request(unit, controller.signal).then(finish, error => finish({ ...unit, state: 'failed',
      failure: error instanceof SequenceRequestError ? { code: error.code, params: error.params }
        : { code: error instanceof TypeError ? 'unreachable' : error?.name === 'TimeoutError' ? 'timeout' : 'annotationError' } }));
  }
}
