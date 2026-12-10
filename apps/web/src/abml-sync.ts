import { parseAbml } from '@multiab/core';
import type { AbmlSpan } from '@multiab/core';

export interface AbmlDomainToken extends AbmlSpan {
  readonly key: string;
}

export function abmlDomainTokens(source: string): readonly AbmlDomainToken[] {
  const { molecule, diagnostics } = parseAbml(source);
  if (diagnostics.some(({ severity }) => severity === 'error')) return [];
  return molecule.chains.flatMap(({ domains }, chain) => domains.map(({ span }, index) => ({ key: `c${chain}d${index}`, ...span })));
}

export function abmlSelectionKeys(tokens: readonly AbmlDomainToken[], start: number, end: number): string[] {
  if (start === end) {
    const token = tokens.find(token => token.start <= start && start <= token.end);
    return token ? [token.key] : [];
  }
  return tokens.filter(token => token.start < end && start < token.end).map(token => token.key);
}

export function abmlSourceParts(source: string, tokens: readonly AbmlDomainToken[]): { text: string; key?: string }[] {
  const parts: { text: string; key?: string }[] = [];
  let end = 0;
  for (const token of tokens) {
    if (end < token.start) parts.push({ text: source.slice(end, token.start) });
    parts.push({ key: token.key, text: source.slice(token.start, token.end) });
    end = token.end;
  }
  if (end < source.length) parts.push({ text: source.slice(end) });
  return parts;
}
