# Development, Architecture & Maintenance

> [!TIP]
> **TL;DR**: Covers the monorepo architecture, all `just` commands, environment variables, testing and CI quality gates, snapshot maintenance, and GitHub Pages docs deployment.

## Repository Layout

<ScienceDiagram name="architecture-flow" />

```text
MultiAb-toolkit/
├── packages/core/             # Pure TypeScript (zero React/DOM deps): AbML parser/validator/serializer, layout, SVG renderer, Fc/CrossMab rules
├── apps/web/                  # React 19 + Vite 8 web editor, Library/Gallery, Sequence Drawer & Batch Workbench
├── apps/sequence_service/     # Python FastAPI + HMMER 3.4 + ANARCI local sequence annotation service
├── bin/                       # Standalone multiab CLI (headless Chromium batch PDF export)
├── reference/default/         # Bundled 23-model HMM database & EU reference package (~2.2 MB in Git)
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
| `MULTIAB_HMM_DATABASE` | `<MODEL_DIR>/reference.hmm` | Explicit path to the pressed HMM database (overrides `MULTIAB_MODEL_DIR`) |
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

1. **Regenerate Library Snapshots**: Whenever template sequences or `reference/default/` change, recompute snapshots and review per-chain diffs (CI runs `--check` in read-only mode):
   ```bash
   .venv/bin/python scripts/generate-library-snapshots.py
   .venv/bin/python scripts/generate-library-snapshots.py --check
   ```
2. **Mock HTTP Integration Server**: Run a temporary FastAPI server backed by synthetic HMM fixtures without real models:
   ```bash
   .venv/bin/python -m apps.sequence_service.mock_acceptance --serve 8001
   ```
3. **GitHub Pages Deployment**: Pushes to `main` touching `docs/**` (or manual workflow dispatch) trigger `.github/workflows/deploy-docs.yml` to run `npm ci && npm run build` and deploy `docs/.vitepress/dist` to GitHub Pages.
