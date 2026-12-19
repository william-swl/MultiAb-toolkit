#!/usr/bin/env node
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withChromium } from '../bin/chromium.mjs';
import {
  bindDomainAnnotationsSync, parseAbml, readDomainAnnotations, readDomainMetadata,
  readDomainSequences, readStructureAnnotations, renderAbmlSvg, withDomainMetadata, withDomainSequences,
} from '../packages/core/dist/index.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const WEB_DIST = join(ROOT, 'apps/web/dist');
const PUBLIC_DIR = join(ROOT, 'docs/public');
const SHOTS_DIR = join(PUBLIC_DIR, 'screenshots');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.gzip': 'application/octet-stream',
};

function findChrome() {
  const candidates = [
    process.env.CHROMIUM_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('Chrome/Chromium not found. Set CHROMIUM_BIN.');
}

async function generateHeroSvg() {
  const gallery = JSON.parse(await readFile(join(ROOT, 'apps/web/src/gallery-snapshots.json'), 'utf8'));
  const snapshot = gallery.Ivonescimab;
  if (!snapshot?.abml) throw new Error('Missing Ivonescimab Gallery snapshot');
  const parsed = parseAbml(snapshot.abml);
  if (parsed.diagnostics.length) throw new Error(`Invalid Ivonescimab AbML: ${JSON.stringify(parsed.diagnostics)}`);
  const sequences = readDomainSequences(snapshot.sequences);
  const metadata = readDomainMetadata(snapshot.domainMetadata);
  const annotations = readStructureAnnotations(snapshot.annotations);
  const numbering = readDomainAnnotations(snapshot.domainAnnotations);
  if (!sequences || !metadata || !annotations || !numbering) throw new Error('Incomplete Ivonescimab snapshot');
  const molecule = withDomainMetadata(withDomainSequences(parsed.molecule, sequences), metadata);
  const svg = renderAbmlSvg(molecule, {
    annotations,
    bindings: bindDomainAnnotationsSync(molecule, numbering),
    labels: true,
    chainLabels: true,
    comments: false,
    glycans: true,
    specificityDisplay: 'antigen',
  });
  if (svg.match(/data-disulfide="canonical"/g)?.length !== 3 ||
      svg.match(/data-bond-label="S–S"/g)?.length !== 4 ||
      svg.match(/data-mutation-label="LALA"/g)?.length !== 2 ||
      svg.match(/data-specificity-antigen="PD-1"/g)?.length !== 4 ||
      svg.match(/data-specificity-antigen="VEGF-A"/g)?.length !== 4 ||
      svg.includes('data-declared="true"')) {
    throw new Error('Ivonescimab snapshot lost canonical bonds, verified LALA or antigen labels');
  }
  await mkdir(PUBLIC_DIR, { recursive: true });
  await writeFile(join(PUBLIC_DIR, 'hero-antibody.svg'), svg, 'utf8');
  console.log('Generated docs/public/hero-antibody.svg');
}

function startStaticServer() {
  return new Promise((resolvePromise) => {
    const server = createServer(async (req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const filePath = join(WEB_DIST, reqPath === '/' ? 'index.html' : reqPath);
      try {
        const data = await readFile(filePath);
        res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolvePromise({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

const { version } = JSON.parse(await readFile(join(ROOT, 'apps/web/package.json'), 'utf8'));

async function captureLocale(chrome, url, locale) {
  const outDir = join(SHOTS_DIR, locale);
  await mkdir(outDir, { recursive: true });

  await withChromium(chrome, async ({ request, evaluate, until }) => {
    await request('Network.enable');
    await request('Network.setBlockedURLs', {
      urls: ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*'],
    });
    await request('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    const waitFrame = () =>
      evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');

    const dismissToasts = async () => {
      await evaluate(`(() => {
        for (const btn of document.querySelectorAll('.toast-dismiss')) btn.click();
      })()`);
      await new Promise((r) => setTimeout(r, 120));
      await waitFrame();
    };

    const clickButtonByText = async (pattern) => {
      const regexSource = pattern instanceof RegExp ? pattern.source : null;
      await until(
        () =>
          evaluate(`(() => {
            const items = [...document.querySelectorAll('button, [role="tab"]')];
            const match = items.find((el) => {
              if (!el.getClientRects().length || el.disabled) return false;
              const txt = (el.textContent || '').trim();
              const aria = (el.getAttribute('aria-label') || '').trim();
              ${
                regexSource
                  ? `const re = new RegExp(${JSON.stringify(regexSource)}, 'i'); return re.test(txt) || re.test(aria);`
                  : `return txt === ${JSON.stringify(pattern)} || aria === ${JSON.stringify(pattern)};`
              }
            });
            if (!match) return false;
            match.click();
            return true;
          })()`),
        `click ${pattern}`,
      );
      await waitFrame();
    };

    const savePng = async (filename) => {
      const [lang, title] = await evaluate(`[document.documentElement.lang, document.querySelector('.brand-copy h1')?.textContent]`);
      if (lang !== locale || title !== `MultiAb-toolkit v${version}`) {
        throw new Error(`Unexpected header for ${locale}/${filename}: ${lang} / ${title}`);
      }
      const { data } = await request('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(outDir, filename), Buffer.from(data, 'base64'));
      console.log(`Captured docs/public/screenshots/${locale}/${filename}`);
    };

    await request('Page.navigate', { url });
    await until(
      () => evaluate('Boolean(document.querySelector(\'[role="tab"]\'))'),
      'editor mount',
    );
    await waitFrame();

    // Switch to requested locale if needed
    if (locale === 'zh') {
      await evaluate(`(() => {
        const langBtn = [...document.querySelectorAll('header button, .topbar button, button')].find(
          (b) => b.getClientRects().length && /\\bEN\\b/i.test((b.textContent || '').trim())
        );
        if (langBtn) langBtn.click();
      })()`);
      await until(() => evaluate('document.documentElement.lang === "zh"'), 'switch to zh');
      await waitFrame();
    }

    // 1. Load Faricimab from Gallery
    await clickButtonByText(locale === 'zh' ? /^参考抗体$/ : /^Gallery$/);
    await until(
      () =>
        evaluate(`(() => {
          const card = [...document.querySelectorAll('button')].find((b) => /Faricimab/i.test(b.textContent || ''));
          if (!card) return false;
          card.click();
          return true;
        })()`),
      'select Faricimab',
    );
    await waitFrame();
    await clickButtonByText(locale === 'zh' ? /^(链|Chains)$/ : /^Chains$/);
    await evaluate(`(() => {
      const vp = document.querySelector('.viewport');
      if (vp) {
        vp.focus();
        vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
      }
    })()`);
    await new Promise((r) => setTimeout(r, 350));
    await dismissToasts();
    await savePng('editor-overview.png');

    // 2. Open Sequences drawer AND expand Engineering review panel
    await clickButtonByText(locale === 'zh' ? /^(序列|Sequences)/ : /^Sequences/);
    await until(
      () => evaluate('Boolean(document.querySelector(".cs-legend:not(.cs-sequence-legend)"))'),
      'sequence drawer mount',
    );
    await evaluate(`(() => {
      const review = document.querySelector('.cs-legend:not(.cs-sequence-legend)');
      if (review && !review.open) review.open = true;
    })()`);
    await new Promise((r) => setTimeout(r, 350));
    await dismissToasts();
    await savePng('sequence-drawer.png');

    // 3. Switch to Batch and render 4 real molecules
    await clickButtonByText(locale === 'zh' ? /^(合集|Collection)$/ : /^Collection$/);
    await until(
      () => evaluate('Boolean(document.querySelector(\'input[type="file"][accept*=".csv"]\'))'),
      'batch mount',
    );
    const csv = [
      'ID,AbML',
      'Human_IgG1,"VH.a(1:6)[ANTI:HER2]-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3(5:12)|VL.a(6:1)[ANTI:HER2]-CL(7:2,3){0,1}|VH.a(8:13)[ANTI:HER2]-CH1(9:14)-H(10:14,3){1,2}[LENGTH:16]-CH2(11)-CH3(12:5)|VL.a(13:8)[ANTI:HER2]-CL(14:9,10){0,1}"',
      'KiH_CrossMab,"VH.a(1:6)[ANTI:VEGF]-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:12){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)[ANTI:VEGF]-CL(7:2,3){0,1}|VH.b(8:13)[ANTI:Ang-2]-CL(9:15){1}-H(10:3){2}[LENGTH:11]-CH2(11)-CH3@*(12:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.b(13:8)[ANTI:Ang-2]-L(14)[LENGTH:2]-CH1(15:9){1}"',
      'VHH_Fc_IgG1,"VHH.a(1)[ANTI:PD-L1]-H*(2:6){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(3)-CH3(4:8)|VHH.a(5)[ANTI:PD-L1]-H*(6:2){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(7)-CH3(8:4)"',
      'BiTE_CD3xCD19,"VH.a(1:3)[ANTI:CD19]-L(2)[LENGTH:15]-VL.a(3:1)[ANTI:CD19]-L(4)[LENGTH:5]-VH.b(5:7)[ANTI:CD3]-L(6)[LENGTH:15]-VL.b(7:5)[ANTI:CD3]"',
    ].join('\n');
    await evaluate(`(() => {
      const input = document.querySelector('input[type="file"][accept*=".csv"]');
      const file = new File([${JSON.stringify(csv)}], 'demo-batch.csv', { type: 'text/csv' });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await clickButtonByText(locale === 'zh' ? /^(渲染|开始渲染|渲染各行|Render rows)/ : /^Render rows$/);
    await until(
      () => evaluate('document.querySelectorAll("tbody tr, .batch-row, .batch-table svg").length >= 4'),
      'batch rendered',
    );
    await new Promise((r) => setTimeout(r, 350));
    await dismissToasts();
    await evaluate("document.querySelector('.ia-collection').scrollIntoView({block:'start',behavior:'instant'})");
    await savePng('batch-workbench.png');
  });
}

// Clean legacy top-level PNGs
for (const old of ['editor-overview.png', 'sequence-drawer.png', 'batch-workbench.png']) {
  await rm(join(SHOTS_DIR, old), { force: true });
}

await generateHeroSvg();
const { server, url } = await startStaticServer();
const chrome = findChrome();
try {
  await captureLocale(chrome, url, 'en');
  await captureLocale(chrome, url, 'zh');
} finally {
  server.close();
}
