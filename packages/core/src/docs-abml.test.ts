import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAbml } from './abml-parser.js';
import { renderAbmlSvg } from './abml-svg.js';
import { validateAbml } from './abml-validation.js';

const ROOT = resolve(import.meta.dirname, '../../..');
const DOCS_EN = join(ROOT, 'docs/en');
const DOCS_ZH = join(ROOT, 'docs/zh');
const PREVIEW_COMPONENT = join(ROOT, 'docs/.vitepress/theme/components/AbmlPreview.vue');

function walkMarkdown(dir: string, base: string = dir): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdown(full, base));
    } else if (entry.name.endsWith('.md')) {
      results.push(relative(base, full).replaceAll('\\', '/'));
    }
  }
  return results.sort();
}

function extractAbmlPreviewCodes(source: string): string[] {
  const matches = source.matchAll(/<AbmlPreview[\s\S]*?\bcode="([^"]+)"[\s\S]*?\/>/g);
  return [...matches].map(m => m[1]!.trim());
}

function extractDefaultPresetCodes(vueSource: string): string[] {
  const block = vueSource.match(/const DEFAULT_PRESETS:[\s\S]*?=\s*\[([\s\S]*?)\n\]/);
  if (!block) return [];
  return [...block[1]!.matchAll(/\bcode:\s*'([^']+)'/g)].map(m => m[1]!.trim());
}

describe('VitePress docs parity and AbML previews', () => {
  it('keeps docs/en and docs/zh file trees 100% symmetric', () => {
    const enFiles = walkMarkdown(DOCS_EN);
    const zhFiles = walkMarkdown(DOCS_ZH);
    expect(enFiles.length).toBeGreaterThanOrEqual(11);
    expect(enFiles).toEqual(zhFiles);
  });

  it('parses, validates, and renders every AbmlPreview code block and preset without errors', () => {
    const samples: Array<{ source: string; abml: string }> = [];

    const vueSource = readFileSync(PREVIEW_COMPONENT, 'utf8');
    const presetCodes = extractDefaultPresetCodes(vueSource);
    expect(presetCodes.length).toBeGreaterThanOrEqual(4);
    for (const abml of presetCodes) {
      samples.push({ source: 'AbmlPreview.vue DEFAULT_PRESETS', abml });
    }

    for (const [label, dir] of [['docs/en', DOCS_EN], ['docs/zh', DOCS_ZH]] as const) {
      for (const file of walkMarkdown(dir)) {
        const content = readFileSync(join(dir, file), 'utf8');
        for (const abml of extractAbmlPreviewCodes(content)) {
          samples.push({ source: `${label}/${file}`, abml });
        }
      }
    }

    expect(samples.length).toBeGreaterThanOrEqual(12);

    for (const { source, abml } of samples) {
      const parsed = parseAbml(abml);
      const diagnostics = [...parsed.diagnostics, ...validateAbml(parsed.molecule)];
      const errors = diagnostics.filter(d => d.severity === 'error');
      const warnings = diagnostics.filter(d => d.severity === 'warning');
      expect(errors, `${source} had parse/validation errors: ${JSON.stringify(errors)}`).toEqual([]);
      expect(warnings, `${source} had parse/validation warnings: ${JSON.stringify(warnings)}`).toEqual([]);

      const svg = renderAbmlSvg(parsed.molecule, { labels: true, chainLabels: true, glycans: true });
      expect(svg, `${source} failed to render SVG`).toContain('<svg');
      expect(svg).toContain('</svg>');
    }
  });
});
