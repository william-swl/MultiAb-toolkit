import { readStructureAnnotations } from '@multiab/core';
import type { StructureAnnotations } from '@multiab/core';

export const MAX_SEQUENCE_CHAINS = 128;
const MAX_INPUT = 500_000;
const MAX_RESIDUES = 2_500;
const LINE_BREAK = /[\r\n\v\f\u001c-\u001e\u0085\p{Zl}\p{Zp}]/u;
export const DEFAULT_ANNOTATION_URL = 'http://localhost:8000/v1/annotate';

export interface SequenceChain { name: string; sequence: string }
export interface SequenceMolecule { id: string; abml: string; pending: string[]; specificity_note: string; annotations?: StructureAnnotations }

export async function readFasta(file: File): Promise<SequenceChain[]> {
  if (file.size > MAX_INPUT * 4 + 3) throw new Error('Choose a FASTA file with at most 500,000 characters.');
  const text = await file.text();
  if ([...text].length > MAX_INPUT) throw new Error('Choose a FASTA file with at most 500,000 characters.');
  const chains: SequenceChain[] = [];
  let chain: SequenceChain | undefined;
  for (const raw of text.split(LINE_BREAK)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('>')) {
      const name = line.slice(1).trim();
      if (!name) throw new Error('Each FASTA record needs a chain name after >.');
      chain = { name, sequence: '' };
      chains.push(chain);
      if (chains.length > MAX_SEQUENCE_CHAINS) throw new Error(`Provide at most ${MAX_SEQUENCE_CHAINS} chains.`);
    } else {
      if (!chain) throw new Error('Start each FASTA record with a > header.');
      chain.sequence += line;
    }
  }
  if (!chains.length) throw new Error('The FASTA file contains no sequence records.');
  toFasta(chains);
  return chains;
}

function toFasta(chains: readonly SequenceChain[]): string {
  if (!chains.length || chains.length > MAX_SEQUENCE_CHAINS) throw new Error(`Provide 1–${MAX_SEQUENCE_CHAINS} chains.`);
  const names = new Set<string>();
  return chains.map(({ name, sequence }, index) => {
    const label = name.trim();
    if (!label || [...label].length > 200 || LINE_BREAK.test(label)) {
      throw new Error(`Chain ${index + 1} needs a single-line name of 1–200 characters.`);
    }
    if (names.has(label)) throw new Error(`Chain name “${label}” is used more than once.`);
    names.add(label);
    const residues = sequence.replace(/\s/g, '');
    if (!residues) throw new Error(`Enter an amino-acid sequence for “${label}”.`);
    if (residues.length > MAX_RESIDUES || !/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]+$/i.test(residues)) {
      throw new Error(`“${label}” needs a valid amino-acid sequence of up to ${MAX_RESIDUES.toLocaleString('en-US')} residues.`);
    }
    return `>${label}\n${residues.toUpperCase()}`;
  }).join('\n');
}

function errorDetail(body: unknown): string {
  if (!body || typeof body !== 'object' || !('detail' in body)) return '';
  if (typeof body.detail === 'string') return body.detail;
  if (!Array.isArray(body.detail)) return '';
  return body.detail.flatMap((issue: unknown) => {
    if (!issue || typeof issue !== 'object' || !('msg' in issue) || typeof issue.msg !== 'string') return [];
    const field = 'loc' in issue && Array.isArray(issue.loc) ? issue.loc.slice(1).join('.') : '';
    return [field ? `${field}: ${issue.msg}` : issue.msg];
  }).join(' ');
}

function isMolecule(value: unknown): value is SequenceMolecule {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' &&
    'abml' in value && typeof value.abml === 'string' && 'pending' in value && Array.isArray(value.pending) &&
    value.pending.every((item) => typeof item === 'string') && 'specificity_note' in value && typeof value.specificity_note === 'string';
}

async function requestAnnotation(text: string, format: 'fasta' | 'csv', endpoint: string, signal?: AbortSignal): Promise<SequenceMolecule[]> {
  const url = URL.parse(endpoint);
  const local = url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!url || (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password) {
    throw new Error('Use a local HTTP address or an HTTPS service address without credentials.');
  }
  const timeout = AbortSignal.timeout(75_000);
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, body: JSON.stringify({ text, format }),
  });
  if (!response.ok) {
    const detail = errorDetail(await response.json().catch(() => null));
    throw new Error(`Sequence service returned ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  const body: unknown = await response.json();
  if (!body || typeof body !== 'object' || !('molecules' in body) || !Array.isArray(body.molecules)) {
    throw new Error('The sequence service returned an unreadable molecule list.');
  }
  return body.molecules.map((molecule: unknown) => {
    if (!isMolecule(molecule)) throw new Error('The sequence service returned an unreadable molecule.');
    const annotations = readStructureAnnotations('structure_annotations' in molecule ? molecule.structure_annotations : undefined);
    const { id, abml, pending, specificity_note } = molecule;
    return { id, abml, pending, specificity_note, ...(annotations?.arms.length ? { annotations } : {}) };
  });
}

export async function annotateSequences(chains: readonly SequenceChain[], endpoint: string, signal: AbortSignal): Promise<SequenceMolecule> {
  const [first, ...rest] = await requestAnnotation(toFasta(chains), 'fasta', endpoint, signal);
  if (!first || rest.length) throw new Error('The sequence service must return exactly one molecule.');
  return first;
}

export async function annotateSequenceCsv(text: string, endpoint: string): Promise<SequenceMolecule[]> {
  return requestAnnotation(text, 'csv', endpoint);
}
