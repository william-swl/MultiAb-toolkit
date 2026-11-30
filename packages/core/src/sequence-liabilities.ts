import type { ChainSequence, ChainSequenceSegment } from './chain-sequences.js';

export interface EngineeringReview {
  readonly code: string;
  /** One-based chain numbers in AbML order. */
  readonly chains: readonly number[];
  readonly message: string;
  readonly sourceUrl?: string;
}

const aminoAcid = /^[ACDEFGHIKLMNPQRSTVWY]$/;
const motifRules = {
  'N-SEQUON': { message: 'Potential N-linked glycosylation sequons', sourceUrl: 'https://doi.org/10.1021/bi972217k' },
  'ASN-MOTIF': { message: 'Asn deamidation motifs for review', sourceUrl: 'https://doi.org/10.1371/journal.pone.0100736' },
  'ASP-MOTIF': { message: 'Asp isomerization motifs for review', sourceUrl: 'https://doi.org/10.1371/journal.pone.0100736' },
  'ASP-PRO': { message: 'Asp-Pro motifs for acid cleavage review' },
  'EXTRA-CYS': { message: 'Cys substitutions relative to the selected reference with connectivity unresolved' },
} as const satisfies Record<string, { message: string; sourceUrl?: string }>;

type MotifCode = keyof typeof motifRules;
type Residue = { aa: string; position: number; segment: ChainSequenceSegment };

/** Screen supplied residues in physical chain order, leaving unresolved spans unscanned. */
export function reviewChainLiabilities(chain: ChainSequence, annotatedCys: ReadonlySet<number> | undefined): EngineeringReview[] {
  const chainNumber = chain.chainIndex + 1;
  const notes: EngineeringReview[] = [];
  function add(code: string, message: string, sourceUrl?: string): void {
    notes.push({ code, chains: [chainNumber], message: `Chain ${chainNumber}. ${message}`, ...(sourceUrl ? { sourceUrl } : {}) });
  }

  const first = chain.segments[0];
  if (first?.origin === 'aseq' && /^[QE]/.test(first.sequence ?? '')) {
    add('N-TERMINUS', `Supplied N-terminal ${first.sequence![0]} at residue 1 is a candidate for pyroglutamate formation.`);
  }

  const motifs = new Map<MotifCode, { count: number; examples: string[] }>();
  function record(code: MotifCode, example: string): void {
    let hits = motifs.get(code);
    if (!hits) motifs.set(code, hits = { count: 0, examples: [] });
    hits.count++;
    if (hits.examples.length < 20) hits.examples.push(example);
  }
  function location(first: Residue, last: Residue): string {
    return `${first.position}-${last.position} (${first.segment === last.segment ? first.segment.domain.type : 'junction'})`;
  }
  let offset: number | null = 0;
  let prev: Residue | undefined;
  let penultimate: Residue | undefined;
  for (const [index, segment] of chain.segments.entries()) {
    const { domain, origin, sequence, length, eu, changes } = segment;
    const next = chain.segments[index + 1];
    const prior = chain.segments[index - 1];
    if (domain.type === 'L' && prior?.domain.split === undefined && next?.domain.split === undefined &&
      ((prior?.domain.type === 'VH' && next?.domain.type === 'VL') || (prior?.domain.type === 'VL' && next?.domain.type === 'VH'))) {
      const span = length === null ? 'linker length unresolved' : `${length} aa linker (${origin === 'aseq' ? 'supplied' : 'declared length'})`;
      add('SCFV-LINKER', `${prior.domain.type}-${next.domain.type} order with ${span}. Linker length can affect pairing and oligomerization.`,
        'https://doi.org/10.1073/pnas.90.14.6444');
    }

    const terminal = index === chain.segments.length - 1;
    if (domain.type === 'CH3' && eu?.residues.length) {
      const lys = eu.residues.find(site => site.eu === 447 && site.observed === 'K');
      const evidence = `${origin === 'aseq' ? 'supplied sequence' : 'template'} against ${eu.reference.accession}`;
      if (lys && lys.domainPosition === length) {
        const position = Number.isSafeInteger(lys.chainPosition) ? ` at chain residue ${lys.chainPosition}` : '';
        add('FC-K447', `EU K447${position} is ${terminal ? 'at the C terminus and may be processed' : 'internal to the chain'} (${evidence}).`, eu.reference.sourceUrl);
      } else if (terminal && changes.some(change => change.presetId === 'K447del' && change.to === '')) {
        add('FC-K447', `The terminal EU K447 deletion is a recorded sequence edit (${evidence}).`, eu.reference.sourceUrl);
      } else if (terminal && origin === 'aseq' && eu.residues.at(-1)!.eu < 447) {
        add('FC-K447', `EU K447 is absent from the supplied C terminus (${evidence}).`, eu.reference.sourceUrl);
      }
    }

    const end: number | null = offset === null || length === null || !Number.isSafeInteger(offset + length) ? null : offset + length;
    if (origin !== 'aseq' || !sequence || offset === null || end === null) {
      prev = penultimate = undefined;
    } else {
      for (const site of eu?.residues ?? []) {
        if (site.observed === 'C' && site.reference !== 'C' && site.chainPosition !== null && !annotatedCys?.has(site.chainPosition)) {
          record('EXTRA-CYS', `${site.chainPosition} (${domain.type} EU ${site.eu})`);
        }
      }
      for (let position = offset + 1; position <= end; position++) {
        const aa = sequence[position - offset - 1]!;
        if (!aminoAcid.test(aa)) {
          prev = penultimate = undefined;
          continue;
        }
        const current = { aa, position, segment };
        if (prev) {
          const pair = prev.aa + aa;
          if (/^N[GST]$/.test(pair)) record('ASN-MOTIF', `${pair} ${location(prev, current)}`);
          if (/^D[GST]$/.test(pair)) record('ASP-MOTIF', `${pair} ${location(prev, current)}`);
          if (pair === 'DP') record('ASP-PRO', `${pair} ${location(prev, current)}`);
        }
        if (penultimate?.aa === 'N' && prev && prev.aa !== 'P' && /^[ST]$/.test(aa)) {
          const n = penultimate;
          const atFcSite = n.segment.domain.type === 'CH2' && n.segment.eu?.residues.some(site => site.eu === 297 && site.chainPosition === n.position);
          const context = atFcSite ? ' / Fc EU N297' : '';
          record('N-SEQUON', `${n.aa}${prev.aa}${aa} ${location(n, current)}${context}`);
        }
        penultimate = prev;
        prev = current;
      }
    }
    offset = end;
  }
  for (const [code, { count, examples }] of motifs) {
    const { message, sourceUrl } = motifRules[code] as { message: string; sourceUrl?: string };
    const remaining = count - examples.length;
    add(code, `${message} in supplied sequence. ${examples.join(', ')}${remaining ? ` and ${remaining} more` : ''}.`, sourceUrl);
  }
  return notes;
}
