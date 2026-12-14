import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAbml } from './abml-parser.js';
import { renderAbmlSvg } from './abml-svg.js';
import { validateAbml } from './abml-validation.js';

const ROOT = resolve(import.meta.dirname, '../../..');
const DOCS_EN = join(ROOT, 'docs/en');
const DOCS_ZH = join(ROOT, 'docs/zh');
const DOCS_PUBLIC = join(ROOT, 'docs/public');
const PREVIEW_COMPONENT = join(ROOT, 'docs/.vitepress/theme/components/AbmlPreview.vue');
const SHOWCASE_COMPONENT = join(ROOT, 'docs/.vitepress/theme/components/TopologyShowcase.vue');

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

function extractArrayCodeProps(vueSource: string, constName: string): string[] {
  const pattern = new RegExp(`const ${constName}:[\\s\\S]*?=\\s*\\[([\\s\\S]*?)\\n\\]`);
  const block = vueSource.match(pattern);
  if (!block) return [];
  return [...block[1]!.matchAll(/\bcode:\s*'([^']+)'/g)].map(m => m[1]!.trim());
}

function extractPublicAssetPaths(markdown: string): string[] {
  const paths = new Set<string>();
  for (const m of markdown.matchAll(/\bsrc="(\/[^"]+\.(?:png|svg|webp|jpg))"/g)) {
    paths.add(m[1]!);
  }
  for (const m of markdown.matchAll(/^\s*src:\s*(\/[^\s]+\.(?:png|svg|webp|jpg))\s*$/gm)) {
    paths.add(m[1]!);
  }
  return [...paths];
}

describe('VitePress docs parity, AbML previews, and visual assets', () => {
  it('keeps docs/en and docs/zh file trees 100% symmetric', () => {
    const enFiles = walkMarkdown(DOCS_EN);
    const zhFiles = walkMarkdown(DOCS_ZH);
    expect(enFiles.length).toBeGreaterThanOrEqual(11);
    expect(enFiles).toEqual(zhFiles);
  });

  it('parses, validates, and renders every AbmlPreview and TopologyShowcase AbML cleanly', () => {
    const samples: Array<{ source: string; abml: string }> = [];

    const previewPresetCodes = extractArrayCodeProps(readFileSync(PREVIEW_COMPONENT, 'utf8'), 'DEFAULT_PRESETS');
    expect(previewPresetCodes.length).toBeGreaterThanOrEqual(4);
    for (const abml of previewPresetCodes) {
      samples.push({ source: 'AbmlPreview.vue DEFAULT_PRESETS', abml });
    }

    const showcaseCodes = extractArrayCodeProps(readFileSync(SHOWCASE_COMPONENT, 'utf8'), 'SHOWCASE_ITEMS');
    expect(showcaseCodes.length).toBeGreaterThanOrEqual(8);
    for (const abml of showcaseCodes) {
      samples.push({ source: 'TopologyShowcase.vue SHOWCASE_ITEMS', abml });
    }

    for (const [label, dir] of [['docs/en', DOCS_EN], ['docs/zh', DOCS_ZH]] as const) {
      for (const file of walkMarkdown(dir)) {
        const content = readFileSync(join(dir, file), 'utf8');
        for (const abml of extractAbmlPreviewCodes(content)) {
          samples.push({ source: `${label}/${file}`, abml });
        }
      }
    }

    expect(samples.length).toBeGreaterThanOrEqual(20);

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

  it('ensures all static visual assets referenced by docs exist in docs/public', () => {
    const referenced = new Set<string>();
    for (const dir of [DOCS_EN, DOCS_ZH]) {
      for (const file of walkMarkdown(dir)) {
        const content = readFileSync(join(dir, file), 'utf8');
        for (const asset of extractPublicAssetPaths(content)) {
          referenced.add(asset);
        }
      }
    }
    expect(referenced.size).toBeGreaterThanOrEqual(4);
    for (const asset of referenced) {
      const fullPath = join(DOCS_PUBLIC, asset.replace(/^\//, ''));
      expect(existsSync(fullPath), `Missing docs public asset: ${asset}`).toBe(true);
    }
  });

  it('serves each locale its own screenshots and ships the workflow page in both languages', () => {
    for (const locale of ['en', 'zh'] as const) {
      const dir = locale === 'en' ? DOCS_EN : DOCS_ZH;
      const shots = new Set<string>();
      for (const file of walkMarkdown(dir)) {
        const content = readFileSync(join(dir, file), 'utf8');
        for (const asset of extractPublicAssetPaths(content)) {
          if (asset.startsWith('/screenshots/')) shots.add(asset);
        }
      }
      for (const asset of shots) {
        expect(asset.startsWith(`/screenshots/${locale}/`), `${locale} docs use ${asset}`).toBe(true);
      }
      for (const name of ['editor-overview', 'sequence-drawer', 'batch-workbench']) {
        expect(existsSync(join(DOCS_PUBLIC, 'screenshots', locale, `${name}.png`)), `${locale}/${name}.png`).toBe(true);
      }
      expect(existsSync(join(dir, 'guide/workflow-and-faq.md'))).toBe(true);
    }
    const config = readFileSync(join(ROOT, 'docs/.vitepress/config.mts'), 'utf8');
    expect(config).toContain("'/guide/workflow-and-faq'");
    expect(config).toContain("'/zh/guide/workflow-and-faq'");
  });

  it('keeps removed features and boilerplate out of the docs', () => {
    const banned: Array<[RegExp, string]> = [
      [/SVG ZIP/, 'SVG export was removed'],
      [/TL;DR/, 'mechanical TL;DR boilerplate'],
      [/\bPPT\b|汇报|幻灯片|\bslides?\b|PowerPoint|presentation-ready/i, 'reporting / slide positioning was dropped'],
      [/观测替换|一基闭区间|压制后的|序列面板|工程发现|工程说明/, 'inconsistent Chinese terminology'],
    ];
    const components = join(ROOT, 'docs/.vitepress/theme/components');
    const files = [
      ...walkMarkdown(DOCS_EN).map(f => join(DOCS_EN, f)),
      ...walkMarkdown(DOCS_ZH).map(f => join(DOCS_ZH, f)),
      join(components, 'ScienceDiagram.vue'),
      join(components, 'BenchmarkBars.vue'),
    ];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const [pattern, reason] of banned) {
        expect(pattern.test(content), `${relative(ROOT, file)}: ${reason}`).toBe(false);
      }
    }
  });

  it('keeps the hero schematic free of side comment boxes and the playground canvas fixed', () => {
    const hero = readFileSync(join(DOCS_PUBLIC, 'hero-antibody.svg'), 'utf8');
    expect(hero).not.toContain('ANTI:');
    expect(hero).not.toContain('fill="#f1f5f9"');

    const preview = readFileSync(PREVIEW_COMPONENT, 'utf8');
    const call = preview.match(/renderAbmlSvg\(parsed\.molecule, \{([\s\S]*?)\}\)/);
    expect(call, 'renderAbmlSvg call in AbmlPreview.vue').not.toBeNull();
    expect(call![1]).toContain('labels: true');
    expect(call![1]).toContain('chainLabels: true');
    expect(call![1]).toContain('comments: false');
    expect(call![1]).not.toContain('miniMode');
    // Standard / Mini switch the AbML source view, not the canvas.
    expect(preview).toContain('serializeMinimalAbml');
  });

  it('does not move hover targets: no translate transforms in the docs theme CSS', () => {
    const css = readFileSync(join(ROOT, 'docs/.vitepress/theme/custom.css'), 'utf8');
    expect(css).not.toMatch(/translateY\(/);
  });

  it('keeps engineering-rules sections aligned across languages with working in-page anchors', () => {
    const read = (dir: string) => readFileSync(join(dir, 'science/engineering-rules.md'), 'utf8');
    const headings = (text: string) => [...text.matchAll(/^## .+$/gm)].length;
    const [en, zh] = [read(DOCS_EN), read(DOCS_ZH)];
    expect(headings(en)).toBe(6);
    expect(headings(zh)).toBe(headings(en));
    for (const text of [en, zh]) {
      const targets = [...text.matchAll(/\]\(#([a-z-]+)\)/g)].map(m => m[1]!);
      expect(targets.length).toBe(6);
      for (const id of targets) expect(text, `missing anchor {#${id}}`).toContain(`{#${id}}`);
    }
  });
});
