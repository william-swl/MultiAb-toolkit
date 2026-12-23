# MultiAb Toolkit

[中文](README.md) · [Documentation (GitHub Pages)](https://william-swl.github.io/MultiAb-toolkit/) · [5-Minute Quickstart](docs/en/quickstart.md) · [User Guide](docs/en/guide/editor.md) · [Roadmap](.specs/roadmap.md)

Draw multispecific antibody topologies from AbML 1.3 or amino acid sequences, review domains, numbering and engineering edits, and export schematics, per-chain sequences or batch reports. The interface supports English and Chinese. Sequences are processed locally on your machine by default; if you configure a custom annotation endpoint, verify who operates it first.

## Run Locally

Install Node.js and npm matching `.nvmrc` and `package.json`, plus `just` (with `[parallel]` support), Python 3.12 and HMMER 3.4. On macOS, install the last three with `brew install just python@3.12 hmmer`. Run from the repository root:

```bash
just setup   # First-time setup (requires network once)
just start   # Daily start
```

Open [the local workbench](http://127.0.0.1:8274/). Both the web UI and the sequence service run on port 8274. Run `just check` in another terminal to verify readiness, and press Ctrl+C in the start terminal to stop.

After `git pull`, rerun `just start`; the frontend rebuilds automatically when the commit changes. If dependencies change, rerun `just setup` first. The ~2.2 MB [default reference library](reference/default/README.md) (20 HMM profiles) ships with Git.

To use a custom model directory, run `MULTIAB_MODEL_DIR=/path/to/models just start`. Explicit `MULTIAB_HMM_DATABASE`, `MULTIAB_HMM_PROFILES` and `MULTIAB_EU_REFERENCE` variables take precedence. Maintainer refresh steps are in the [reference library README](reference/default/README.md#maintainer-refresh).

## Development

`just dev` runs Vite and the hot-reloading sequence service in parallel. Open [the dev server](http://127.0.0.1:5173/) and verify both ends with `just dev-check`. You can also run `just web` and `just api` separately. Stop the previous mode before switching. For AbML-only editing without sequence annotation, `npm ci && npm run dev` is sufficient. See [Setup & Architecture](docs/en/dev/setup-and-architecture.md).

### Version Bump on Commit

The local pre-commit hook bumps the patch version by default and keeps the root, Web and Core `package.json` files and `package-lock.json` in sync. Run `MULTIAB_BUMP=minor git commit ...` for a single minor bump that resets patch to 0; the next commit returns to the default. The base is `HEAD`, so retrying a blocked commit never bumps twice, and retrying without the variable recomputes a patch bump. After cloning, enable the hook with `git config core.hooksPath .githooks`. It only runs on your machine and never tags or publishes. A version in the index or working tree that does not derive from `HEAD` stops the commit with an error, and `git commit --amend` bumps once more.

## Using the Workbench

### Design from Library or Gallery

In **Editor**, open **Library** to pick from 42 offline entries (24 format cards with inline IgG1 / IgG4 switching), or append modules from **Building Blocks**. **Gallery** provides 9 sourced clinical and research reference antibodies. Drag domains to adjust layout and edit targets in **Info**. Press `F` to fit the canvas and `?` for shortcuts and legend. Copy a labeled PNG diagram or a label-free transparent **Format sketch**, or export FASTA and per-chain Sequence PDFs from the bottom **Sequences** drawer.

### Annotate & Review from Sequences

Click **From sequences** in the canvas toolbar, paste multi-chain FASTA and click **Annotate sequences**. Check chains, unrecognized segments and review items, then click **Load into Editor**. Apply Fc mutations or CrossMab swaps in **Modification** with chain-by-chain residue previews, and inspect numbering, CDR shading and warning-level engineering reviews in **Sequences**. Save full-workspace v3 sessions via **Session → Export session**.

### Batch Processing with Assemble & Collection

In **Assemble**, pair slot-compatible formats with annotated specificity units and click **Generate to Collection**. In **Collection**, drop multiple FASTA files or a CSV / TSV / XLSX table to render sketches and filter by source or status. Click a molecule name or sketch to refine it in Editor, or use row icons to rename or download a single-molecule PDF. Batch exports provide **FASTA · unique chains**, **Combined sequence PDF** and **Summary Excel (.xlsx)** (with embedded sketches, `Modifications` and dynamic `Unique chain 1 … N` columns). See [Assemble, Collection & CLI](docs/en/guide/batch-and-cli.md).

## Standalone CLI Batch PDF

Save the following as `input.csv` and run build and render from the repository root:

```csv
ID,AbML
Fab,VH.a(1:3)[ANTI:VEGF]-CH1(2:4)|VL.a(3:1)-CL(4:2)
```

```bash
npm run build
```

```bash
npm run multiab -- render input.csv -o out.pdf
```

The CLI supports CSV, TSV and XLSX (first worksheet). Override auto-detected headers with `--id-column` and `--abml-column`, and specify a Chromium binary via `CHROMIUM_BIN`. Existing output files are never overwritten.

## Documentation Index

| Task | Link |
|---|---|
| 5-minute end-to-end quickstart & local setup | [Quickstart](docs/en/quickstart.md) ([中文](docs/zh/quickstart.md)) |
| Editor, Library / Gallery, Sequences drawer & Assemble / Collection / CLI | [Editor Guide](docs/en/guide/editor.md) · [Sequences & Engineering](docs/en/guide/sequences-and-engineering.md) · [Assemble, Collection & CLI](docs/en/guide/batch-and-cli.md) |
| Authoring AbML 1.3, modifiers & disulfide validation | [AbML 1.3 Grammar & Spec](docs/en/abml/grammar.md) |
| Reference sequences, numbering states, CrossMab / Fc rules & benchmarks | [References & Numbering](docs/en/science/references-and-numbering.md) · [Engineering Rules](docs/en/science/engineering-rules.md) · [Benchmarks](docs/en/science/benchmarks.md) |
| Sequence service setup, HTTP API, tests & docs site | [Setup & Architecture](docs/en/dev/setup-and-architecture.md) · [Sequence Service API](docs/en/dev/sequence-api.md) |
| Internal feature & acceptance map | [Feature Map](.specs/feature-map.md) |

## License

Original project code is licensed under the [MIT License](LICENSE). Third-party dependencies, fonts and reference materials remain under their respective licenses; see the [default reference library README](reference/default/README.md).
