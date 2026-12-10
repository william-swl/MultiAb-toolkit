import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { IVONESCIMAB } from '../apps/web/src/gallery-glofitamab-ivonescimab.ts';
import { loopbackEndpoint } from './verify-sequence-http.mjs';

const endpoint = loopbackEndpoint(process.env.MULTIAB_CROSSMAB_URL ?? 'http://localhost:8274/v1/annotate');

async function fixtures(file, id) {
  const input = await readFile(new URL(`../apps/sequence_service/acceptance/${file}`, import.meta.url), 'utf8');
  return input.split(/\r?\n/).map(line => line.split(',')).filter(row => row[0] === id).map(([, name, sequence]) => ({ name, sequence }));
}

async function annotate(chains) {
  const response = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000), headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ format: 'fasta', text: chains.map(({ name, sequence }) => `>${name}\n${sequence}`).join('\n') }),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const { molecules } = await response.json();
  assert.equal(molecules.length, 1);
  const [molecule] = molecules;
  assert.ok(!molecule.abml.includes('ASEQ('), 'AbML should not include inline ASEQ records');
  const topology = molecule.abml;
  const aseq = new Map(Object.entries(molecule.domain_sequences));
  const rebuilt = topology.split('|').map(chain => [...chain.matchAll(/\((\d+)/g)].map(([, id]) => aseq.get(id)).join(''));
  assert.deepEqual(rebuilt, chains.map(({ sequence }) => sequence));
  for (const [index, chain] of molecule.chains.entries()) {
    assert.equal(chain.name, chains[index].name);
    let next = 1;
    for (const region of [...chain.domains, ...(chain.fragments ?? [])].sort((a, b) => a.start - b.start)) {
      assert.equal(region.start, next, chain.name);
      assert.ok(region.end >= region.start);
      next = region.end + 1;
    }
    assert.equal(next, rebuilt[index].length + 1);
  }
  for (const { left, right, evidence } of molecule.structure_annotations?.disulfides ?? []) {
    assert.notEqual(left.chain, right.chain);
    assert.ok(['canonical', 'predicted'].includes(evidence));
    for (const { domainId, position, chain, chainPosition } of [left, right]) {
      assert.equal(aseq.get(String(domainId))[position - 1], 'C');
      assert.equal(chains.find(({ name }) => name === chain).sequence[chainPosition - 1], 'C');
    }
  }
  return molecule;
}

function shortBoundary(result, name, vlEnd, hinge) {
  const chain = result.chains.find(chain => chain.name === name);
  assert.deepEqual(chain.domains.map(({ type, start, end }) => [type, start, end]),
    [['VL', 1, vlEnd], ['L', vlEnd + 1, vlEnd + 2], ['CH1', vlEnd + 3, hinge - 1]]);
  assert.equal(result.domain_sequences[String(chain.domains[1].id)], 'SS');
  assert.doesNotMatch(result.abml, /@MultiAb:/);
  assert.deepEqual(result.domain_metadata[chain.domains[2].id].observedJunction,
    { placement: 'linker', operation: 'insert', reference: '', observed: 'SS' });
  assert.deepEqual(chain.fragments?.map(({ type, start, end }) => [type, start, end]), [['upper_hinge', hinge, hinge + 4]]);
  assert.ok(result.structure_annotations.arms.some(arm => arm.shortName === name && arm.upper === 'EPKSC'));
}

const faricimab = await fixtures('patent-holdout-truth.csv', 'faricimab');
const original = await annotate(faricimab);
shortBoundary(original, 'ANG2-LC', 108, 209);
const variant = (await annotate(faricimab.toReversed().map(({ name, sequence }, index) => ({
  name: `chain-${index + 1}`, sequence: name === 'ANG2-LC' ? `A${sequence.slice(1)}` : sequence,
}))));
const variantShort = `chain-${faricimab.toReversed().findIndex(({ name }) => name === 'ANG2-LC') + 1}`;
shortBoundary(variant, variantShort, 108, 209);
function bondKeys(result, names) {
  return (result.structure_annotations?.disulfides ?? []).map(({ left, right, evidence }) =>
    `${[left, right].map(site => `${names(site.chain)}:${site.chainPosition}`).sort().join('/')} ${evidence}`).sort();
}
assert.deepEqual(bondKeys(variant, name => faricimab.toReversed()[Number(name.split('-')[1]) - 1].name), bondKeys(original, name => name));

const cibi = await fixtures('independent-full-chain-v3.csv', 'cibisatamab');
cibi.push({ ...cibi.find(({ name }) => name === 'conventional-LC'), name: 'conventional-LC-copy' });
shortBoundary(await annotate(cibi), 'crossed-LC', 109, 210);
const glo = await fixtures('independent-full-chain-v2.csv', 'glofitamab');
glo.push({ ...glo.find(({ name }) => name === 'CD20-LC'), name: 'CD20-LC-copy' });
const tandem = (await annotate(glo)).chains.find(({ name }) => name === 'tandem-HC');
assert.ok(tandem.domains.some(({ type, start, end }) => type === 'L' && start === 343 && end === 344));
assert.ok(tandem.domains.some(({ type, start, end }) => type === 'H' && start === 443 && end === 458));

const ivo = await annotate(IVONESCIMAB.chains);
for (const chain of ivo.chains.slice(0, 2)) {
  assert.deepEqual(chain.domains.slice(-2).map(({ type, start, end }) => [type, start, end]), [['VL', 612, 718], ['L', 719, 719]]);
}
console.log('Real sequence service passed: Faricimab reference/variant, Cibisatamab, Glofitamab and Ivonescimab; short boundaries, local bond evidence and exact chain reconstruction.');
