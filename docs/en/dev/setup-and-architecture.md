# Development, Architecture & Maintenance

For anyone developing, maintaining or deploying the project locally: repository layout, `just` commands, environment variables, tests and CI gates, reference and snapshot maintenance, and using `@multiab/core` in code.

## Repository Layout

<ScienceDiagram name="architecture-flow" />

```text
MultiAb-toolkit/
├── packages/core/             # Pure TypeScript (zero React/DOM deps): AbML parser/validator/serializer, layout, SVG renderer, Fc/CrossMab rules
├── apps/web/                  # React 19 + Vite 8 workbench: Editor, Assemble, Collection, Library/Gallery & Sequences Drawer
├── apps/sequence_service/     # Python FastAPI + HMMER 3.4 + ANARCI local sequence annotation service
├── bin/                       # Standalone multiab CLI (headless Chromium batch PDF export)
├── reference/default/         # Bundled 20-profile HMM database & EU reference package (~2.2 MB in Git)
├── docs/                      # Isolated VitePress bilingual documentation site (EN `/` + ZH `/zh/`)
├── scripts/                   # Build, snapshot generation, and real browser acceptance scripts
└── .specs/                    # Roadmap, UI prototypes, and internal verification index (feature-map.md)
```

> [!NOTE]
> **Architectural Boundary** (enforced by `engine.toml`): `packages/core` must never import `apps/web`, `react`, or `react-dom`, keeping parsing, layout, and SVG rendering portable across browsers, Web Workers, Node CLI, and this VitePress site.

## Requirements & `just` Recipes

- **Node.js / npm**: Pinned in `.nvmrc` and `package.json` (`Node 26.6.0`, `npm 11.18.0`).
- **Python & Tooling**: `Python 3.12`, `HMMER 3.4` (`hmmscan`), and `just` with `[parallel]` support.

| Recipe | Purpose |
| --- | --- |
| `just setup` | Verify `hmmscan`, run `npm ci`, and set up `.venv` for the Python sequence service |
| `just start` | Auto-rebuild `apps/web/dist` if commit changed and serve web UI + API together on `127.0.0.1:8274` |
| `just check` | Verify single-port `8274` frontend and `/healthz` |
| `just dev` | Run Vite (`5173`) and hot-reloading Uvicorn (`8274`, `MULTIAB_SERVE_WEB=0`) in parallel |
| `just dev-check` | Verify both `5173` frontend and `8274` `/healthz` |
| `just web` / `just api` | Start only the frontend or backend service |
| `just docs` | Start the VitePress dev server with HMR |
| `just docs-build` | Build static docs into `docs/.vitepress/dist` |
| `just docs-preview` | Build and preview the static docs site locally |

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `MULTIAB_MODEL_DIR` | `reference/default` | Directory containing `reference.hmm`, `profiles.json`, and `eu-references.json` |
| `MULTIAB_HMM_DATABASE` | `<MODEL_DIR>/reference.hmm` | Explicit path to the HMM index (built by `hmmpress`) (overrides `MULTIAB_MODEL_DIR`) |
| `MULTIAB_HMM_PROFILES` | `<MODEL_DIR>/profiles.json` | Explicit path to HMM-name → AbML domain-type mapping JSON |
| `MULTIAB_EU_REFERENCE` | `<MODEL_DIR>/eu-references.json` | Explicit path to constant-region EU/Kabat reference bundle (SHA-256 verified against HMM DB) |
| `MULTIAB_HMMSCAN` | `hmmscan` | Executable path for HMMER `hmmscan` |
| `MULTIAB_WEB_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:8274,http://127.0.0.1:8274` | Comma-separated CORS origin allowlist (`*` is rejected) |
| `MULTIAB_SERVE_WEB` | `1` | When `1` and `apps/web/dist/index.html` exists, FastAPI serves the static web app at `/` (`0` in `just dev`) |
| `CHROMIUM_BIN` | Auto-detected | Chrome/Chromium executable path for `multiab` CLI and browser acceptance scripts |

## Tests & Quality Gates

::: code-group
```bash [TypeScript Core & Web Tests]
npm test              # Full Vitest suite (including docs i18n parity & AbML preview checks)
npm run typecheck     # Workspace-wide TypeScript typecheck
npm run build         # Build @multiab/core and @multiab/web
```

```bash [Python Sequence Service & Lint]
sh scripts/test-sequence-service.sh -v   # Real default model + ANARCI regression suite
.venv/bin/ruff check .                   # Python linter
```

```bash [Docs Site Build]
just docs-build       # VitePress static build & dead-link check
```
:::

## Snapshot & Reference Library Maintenance

1. **Regenerate Library and Gallery snapshots**: sequences and numbering for Library templates and Gallery molecules are precomputed and shipped with the code, so loading them never calls the sequence service. When template sequences or `reference/default/` change, recompute them and review the per-chain diffs (`--check` only compares, and is what CI runs):
   ```bash
   .venv/bin/python scripts/generate-library-snapshots.py
   .venv/bin/python scripts/generate-library-snapshots.py --check
   .venv/bin/python scripts/generate-gallery-snapshots.py
   .venv/bin/python scripts/generate-gallery-snapshots.py --check
   ```
   To refresh the hero SVG and all 6 EN + 6 ZH UI screenshots, run `node scripts/capture-docs-screenshots.mjs` (after `npm run build`).
2. **Mock HTTP Integration Server**: Run a temporary FastAPI server backed by synthetic HMM fixtures without real models:
   ```bash
   .venv/bin/python -m apps.sequence_service.mock_acceptance --serve 8001
   ```
3. **GitHub Pages Deployment**: Pushes to `main` touching `docs/**` (or manual workflow dispatch) trigger `.github/workflows/deploy-docs.yml` to run `npm ci && npm run build` and deploy `docs/.vitepress/dist` to GitHub Pages.

## Using `@multiab/core` in Code

The core library parses, validates, serializes and renders AbML, and runs in browsers, Workers and Node. For the syntax and rules, see the [AbML 1.3 cheat sheet and specification](/abml/grammar).

```ts
import {
  parseAbml,
  validateAbml,
  serializeAbml,
  renderAbmlSvg,
} from '@multiab/core'

const { molecule, diagnostics: syntaxDiagnostics } = parseAbml(abmlText)
const semanticDiagnostics = validateAbml(molecule)
const allDiagnostics = [...syntaxDiagnostics, ...semanticDiagnostics]

// Canonical serialization (optional sequential renumbering of IDs, partners & sequences)
const normalized = serializeAbml(molecule, { numbering: 'sequential' })

// Render SVG (zero React/DOM dependency; runs in browsers, Workers, and Node)
const svg = renderAbmlSvg(molecule, {
  labels: true,
  chainLabels: true,
  glycans: true,
})
```

`renderAbmlSvg` and `renderAbmlDiagram` omit static comment boxes by default (`comments: true` re-enables them for static figures; interactive hover attributes always keep visible notes). Pass `sketch: true` for geometry-only outlines without text, chain headers, mutation labels or callouts (used by Collection thumbnails and Summary Excel), and `transparent: true` to omit the background rectangle and tighten the viewBox. For structure-only exports, `serializeAbml` omits `ASEQ`/`DSEQ`, `serializePortableAbml` additionally strips internal `@MultiAb:*` tokens, and `serializeMinimalAbml` produces compact sequential topology.

> [!NOTE]
> Every diagnostic `span` is a half-open range `{ start, end }` in JavaScript string indices, so it can be passed straight to `abmlText.slice(start, end)`.

## Local scFv layout and format sketch

A same-chain VH–L–VL or VL–L–VH folds only when the outer domains uniquely reference each other. For example, adding L–X to `VH(1:2)-L-VL(2:1)` keeps the pair 104 SVG units apart. The internal linker loops. In lanes, reserve that width before placing the next chain. Move downstream nodes with the second domain and center a lone terminal linker 12 units below it. Standard tandem pairs retain their alternating stack.

Before the hinge, anchor the second domain and move the prefix with the first domain along the arm. After Fc, use offsets 64 and 168 from the Fc axis. For CH3–L followed by scFv, the vertical gap is 38 for KiH and 54 otherwise. These are drawing conventions and do not modify sequence or pairing.

The sketch renders the committed layout with transparent background, glycans and no labels, chain numbers or callouts. The hover controls are outside the SVG. See `packages/core/src/abml-render.test.ts` for geometry and `scripts/verify-editor-browser.mjs` for pin timing, PNG transparency and clipboard parity.

## Batch and session verification

The core assembles [Assemble & Collection](/guide/batch-and-cli) designs via `formatSlotProfile`, `substituteFormatSpecificities`, `batchSummaryTable` and `listMoleculeModifications`. Web histories are scoped by workspace, batch ID and row index. Assemble inputs persist in `multiab.batch-design.v1`. Global **v3** sessions store the active view, Editor project, Assemble inputs and unified source groups (migrating v2 and v1 files automatically), recreating batch workers and rebuilding diagrams on expansion or export.

- `packages/core/src/batch-design.test.ts`, `abml-batch.test.ts`
- `apps/web/src/batch-design-state.test.ts`, `batch-design-annotate.test.ts`
- `apps/web/src/app-session.test.ts`, `batch-worker.test.ts`, `batch-export.test.ts`
- `scripts/verify-batch-browser.mjs`, `scripts/verify-editor-browser.mjs`

## Diagram fonts and offline exports

Download the three upstream files below to `/tmp/fontsrc` with the original filenames. Run the command from the repository root. The script checks SHA-256 hashes, weights, sample glyphs and removal of variable axes. Both SIL OFL 1.1 licenses ship in `apps/web/public/fonts`.

- Roboto Condensed 3.008 [Regular](https://github.com/google/fonts/blob/main/ofl/robotocondensed/RobotoCondensed%5Bwght%5D.ttf) / [Italic](https://github.com/google/fonts/blob/main/ofl/robotocondensed/RobotoCondensed-Italic%5Bwght%5D.ttf)
- Noto Sans SC 2.004 [Regular](https://github.com/google/fonts/blob/main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf)

```sh
uv run --no-project --with fonttools==4.69.1 --with brotli==1.2.1 python scripts/build-diagram-fonts.py /tmp/fontsrc apps/web/src/fonts
```

DiagramSans provides 400, 700 and 700 italic. Chinese uses NotoSansSC 400 and 700. Weights of 600 and above map to bold. The canvas uses local WOFF2. Standalone images reuse cached font data, and thumbnails embed fonts on entering the viewport. PDF uses embedded static TTF subsets. Greek alone uses DiagramSans. See `pdf-fonts.test.ts`, `verify-chain-downloads.mjs` and `verify-batch-browser.mjs`.
