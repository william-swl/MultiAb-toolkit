import { ABML_COMMENT_KEYS, ABML_DOMAIN_TYPES, ABML_MODIFIERS } from './abml-model.js';
import type {
  AbmlChain, AbmlComment, AbmlDiagnostic, AbmlDomain, AbmlModifier, AbmlParseResult,
  AbmlSequence, AbmlSpan,
} from './abml-model.js';

const domainTypes = new Set<string>([...ABML_DOMAIN_TYPES, 'CH5']);
const commentKeys = new Set<string>([...ABML_COMMENT_KEYS, 'CLASS']);
const modifiers = new Set<string>(ABML_MODIFIERS);

class InvalidSyntax extends Error {}

class Parser {
  private readonly text: string;
  private readonly offsets: number[] = [];
  private pos = 0;
  readonly diagnostics: AbmlDiagnostic[] = [];

  constructor(private readonly input: string, private readonly strict: boolean) {
    const chars: string[] = [];
    let inBrackets = false;
    for (let i = 0; i < input.length; i++) {
      const char = input.charAt(i);
      if (inBrackets || !/\s/.test(char)) {
        chars.push(char);
        this.offsets.push(i);
      }
      // Whitespace is preserved only inside a bracket that is eventually closed.
      if (char === '[' && !inBrackets && input.indexOf(']', i + 1) >= 0) inBrackets = true;
      if (char === ']') inBrackets = false;
    }
    this.text = chars.join('');
  }

  private get eof() { return this.pos >= this.text.length; }
  private get char() { return this.text.charAt(this.pos); }

  private span(start: number, end = this.pos): AbmlSpan {
    const offset = this.offsets[start] ?? this.input.length;
    return { start: offset, end: end > start ? (this.offsets[end - 1] ?? offset) + 1 : offset };
  }

  private match(regex: RegExp): string | undefined {
    regex.lastIndex = this.pos;
    const value = regex.exec(this.text)?.[0];
    if (value !== undefined) this.pos += value.length;
    return value;
  }

  private atSequence(): boolean {
    return /^(?:ASEQ|DSEQ)\(/i.test(this.text.slice(this.pos, this.pos + 5));
  }

  private take(char: string): boolean {
    if (this.char !== char) return false;
    this.pos++;
    return true;
  }

  private need(char: string): void {
    if (!this.take(char)) this.fail('expected-token', `Expected ${char}`);
  }

  private report(code: string, message: string, span: AbmlSpan, severity: AbmlDiagnostic['severity'] = 'error') {
    this.diagnostics.push({ code, message, span, severity });
  }

  private fail(code: string, message: string, start = this.pos): never {
    this.report(code, message, this.span(start, Math.max(this.pos, start + Number(!this.eof))));
    throw new InvalidSyntax(message);
  }

  private integer(min: number): number {
    const start = this.pos;
    const value = this.match(/\d+/y);
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < min) this.fail('invalid-integer', `Expected an integer ≥ ${min}`, start);
    return number;
  }

  private integers(min: number): number[] {
    const values = [this.integer(min)];
    while (this.take(',')) values.push(this.integer(min));
    return values;
  }

  private extension(value: string, start: number) {
    this.report('extension', `${value} is not part of AbML V1.3`, this.span(start), this.strict ? 'error' : 'info');
  }

  private comments(): AbmlComment[] {
    const result: AbmlComment[] = [];
    this.need('[');
    if (this.text.indexOf(']', this.pos) < 0) this.fail('unclosed-comment', 'Comment group is missing a closing ]', this.pos - 1);
    do {
      this.match(/\s*/y);
      const start = this.pos;
      const key = this.match(/[a-z]+/iy)?.toUpperCase();
      if (!key || !commentKeys.has(key)) this.fail('unknown-comment-key', 'Unknown or missing comment keyword', start);
      if (key === 'CLASS') this.extension(key, start);
      this.match(/\s*/y);
      this.need(':');
      const value = this.match(key === 'NOTE' ? /[^\]]*/y : /[^,\]]*/y) ?? '';
      result.push({ key: key as AbmlComment['key'], value, span: this.span(start) });
    } while (this.take(','));
    this.need(']');
    return result;
  }

  private domain(): AbmlDomain {
    const start = this.pos;
    const token = this.match(/[a-z][a-z0-9]*?(?=(?:ASEQ|DSEQ)\(\d+\)=|[^a-z0-9]|$)/iy)?.toUpperCase();
    if (!token || !domainTypes.has(token)) this.fail('unknown-domain', token ? `Unsupported domain type: ${token}` : 'Missing domain type', start);
    if (token === 'CH5') this.extension(token, start);

    const flags: AbmlModifier[] = [];
    let split: number | undefined;
    let specificity: string | undefined;
    while (!this.eof) {
      const next = this.char;
      if (modifiers.has(next)) {
        flags.push(next as AbmlModifier);
        this.pos++;
      } else if (this.take("'") || this.take('’')) {
        if (split !== undefined) this.fail('duplicate-split', 'Only one split index is allowed');
        split = this.integer(1);
      } else if (this.take('.')) {
        if (specificity !== undefined) this.fail('duplicate-specificity', 'Only one specificity token is allowed');
        specificity = this.match(/[a-z]+?(?=(?:ASEQ|DSEQ)\(\d+\)=|[^a-z]|$)/iy)?.toLowerCase();
        if (!specificity) this.fail('invalid-specificity', 'Expected one or more specificity letters');
      } else break;
    }

    let id: number | undefined;
    let partners: number[] = [];
    if (this.take('(')) {
      id = this.integer(1);
      if (this.take(':')) partners = this.integers(1);
      this.need(')');
    }
    let disulfides: number[] = [];
    if (this.take('{')) {
      disulfides = this.integers(0);
      this.need('}');
    }
    const commentGroups: AbmlComment[][] = [];
    while (this.char === '[') commentGroups.push(this.comments());
    return {
      type: token as AbmlDomain['type'], modifiers: flags, partners, disulfides, commentGroups, span: this.span(start),
      ...(id === undefined ? {} : { id }),
      ...(split === undefined ? {} : { split }),
      ...(specificity === undefined ? {} : { specificity }),
    };
  }

  private sequence(): AbmlSequence {
    const start = this.pos;
    const kind = this.match(/(?:ASEQ|DSEQ)/iy)?.toUpperCase() as AbmlSequence['kind'];
    this.need('(');
    const id = this.integer(1);
    this.need(')');
    this.need('=');
    const value = this.match(/[a-z]+?(?=(?:ASEQ|DSEQ)\(\d+\)=|[^a-z]|$)/iy)?.toUpperCase();
    if (!value) this.fail('invalid-sequence', 'Expected one or more sequence letters');
    this.need(';');
    return { kind, id, value, span: this.span(start) };
  }

  private recoverDomain() {
    while (!this.eof && this.char !== '-' && this.char !== '|' && !this.atSequence()) {
      if (this.char === '[') {
        const close = this.text.indexOf(']', this.pos + 1);
        if (close >= 0) {
          this.pos = close + 1;
          continue;
        }
      }
      this.pos++;
    }
  }

  private chain(): AbmlChain {
    const start = this.pos;
    const domains: AbmlDomain[] = [];
    do {
      try {
        domains.push(this.domain());
        if (!this.eof && this.char !== '-' && this.char !== '|' && !this.atSequence()) {
          this.fail('expected-separator', 'Expected a domain or chain separator');
        }
      } catch (error) {
        if (!(error instanceof InvalidSyntax)) throw error;
        this.recoverDomain();
      }
    } while (this.take('-'));
    return { domains, span: this.span(start) };
  }

  parse(): AbmlParseResult {
    const chains: AbmlChain[] = [];
    const sequences: AbmlSequence[] = [];
    let adc = false;
    do {
      const start = this.pos;
      if (this.match(/\[\s*ADC\s*\]/iy)) {
        if (adc || chains.length === 0) this.report('invalid-adc', '[ADC] must follow a nonempty molecule', this.span(start));
        adc = true;
        if (!this.eof && this.char !== '|' && !this.atSequence()) {
          this.report('invalid-adc', 'Unexpected content after [ADC]', this.span(this.pos, this.pos + 1));
          while (!this.eof && this.char !== '|' && !this.atSequence()) this.pos++;
        }
      } else {
        const chain = this.chain();
        if (adc) this.report('invalid-adc', '[ADC] must be the final chain', chain.span);
        if (chain.domains.length > 0) chains.push(chain);
      }
    } while (this.take('|'));

    while (!this.eof) {
      if (!this.atSequence()) {
        this.report('unexpected-tail', 'Expected an ASEQ or DSEQ record', this.span(this.pos, this.pos + 1));
      } else {
        try {
          sequences.push(this.sequence());
          continue;
        } catch (error) {
          if (!(error instanceof InvalidSyntax)) throw error;
        }
      }
      while (!this.eof && !this.atSequence() && !this.take(';')) this.pos++;
    }
    return { molecule: { chains, adc, sequences }, diagnostics: this.diagnostics };
  }
}

export function parseAbml(input: string, options: { strict?: boolean } = {}): AbmlParseResult {
  return new Parser(input, options.strict ?? false).parse();
}
