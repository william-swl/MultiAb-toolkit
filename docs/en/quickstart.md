# 5-Minute Quickstart

> [!TIP]
> **Goal**: Go from zero to a locally running workspace—loading a bispecific from Library or FASTA, applying Fc / CrossMab edits, verifying numbering and engineering review notices, and exporting images and per-chain sequence PDFs—in under 5 minutes.

## Step 1 — Install & Start Locally

Requires Node.js 26.6.0 & npm 11.18.0 (pinned in `.nvmrc` / `package.json`), plus `just` (with `[parallel]` support), Python 3.12, and HMMER 3.4 (on macOS: `brew install just python@3.12 hmmer`).

::: code-group
```bash [First-Time Setup & Daily Start (Recommended)]
just setup   # Install frontend and Python sequence service dependencies
just start   # Serve web UI + sequence API on http://127.0.0.1:8274/
```

```bash [Development Mode (Hot Reload)]
just dev
# Vite frontend: http://127.0.0.1:5173/
# Sequence API:  http://127.0.0.1:8274/
```

```bash [Health Checks]
just check      # Verify single-port mode (8274)
just dev-check  # Verify dev mode (5173 + 8274)
```
:::

Open [http://127.0.0.1:8274/](http://127.0.0.1:8274/). Both the web editor and local sequence service share port 8274; the ~2.2 MB default HMMER/EU reference bundle ships in Git for fully offline annotation.

<AnnotatedShot
  src="/screenshots/editor-overview.png"
  alt="MultiAb Toolkit Editor with Faricimab loaded"
  caption="MultiAb Toolkit local workbench displaying the bundled Faricimab CrossMab molecule from Gallery"
/>

## Step 2 — Meet Real AbML 1.3 Syntax

MultiAb Toolkit uses **AbML 1.3** to represent topologies: `|` separates chains, `-` links N→C domains, `.a`/`.b` denotes antigen specificity, `(id:partners){disulfides}` declares domain IDs, pairings, and disulfide counts, and `>`/`@`/`!`/`*` marks engineering modifiers.

Below is a real **IgG1 KiH CrossMab (CH1–CL)** bispecific. Click **Edit AbML** to experiment live:

<AbmlPreview
  title="Example: IgG1 KiH CrossMab (CH1–CL)"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:12){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:13)-CL(9:15){1}-H(10:3){2}[LENGTH:11]-CH2(11)-CH3@*(12:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.b(13:8)-L(14)[LENGTH:2]-CH1(15:9){1}"
/>

## Step 3 — Three Ways to Start a Molecule

### Path A: Start from Library or Gallery
1. Open **Library** in the left pane to pick from 34 offline topologies (grouped into 19 subtype cards), or append elements from **Building Blocks**.
2. Open **Gallery** to inspect 9 sourced reference molecules (Dupilumab, Faricimab, Glofitamab, Ivonescimab, etc.) with mature sequences and disulfide annotations.
3. Enter antigen names in **Info** and toggle `.a / .b` vs. antigen labels in the canvas toolbar.

### Path B: Start from Multi-Chain FASTA
1. Click **Start from sequences**, paste or upload a multi-chain FASTA (each entry represents one physical chain copy).
2. Click **Annotate sequences** to call local `/v1/annotate` for domain segmentation, pairing inference, EU / Kabat / IMGT numbering, and IgV germline alignment.
3. Review chain counts, structured `warnings`, and pending items (such as VH/VHH review), then click **Load into Editor**.

### Path C: Batch Tables or CLI PDF Export
Switch to **Batch** in the top bar to drop CSV/TSV/XLSX or multiple FASTA files and export Results CSV, PNG ZIP, and PDFs—or use the standalone CLI:

```bash
npm run build
npm run multiab -- render input.csv -o out.pdf
```

## Step 4 — Review & Export

1. Open **Modification** to preview residue-level mutation diffs across single domains, pairs, combinations, or all targets before applying.
2. Open the bottom **Sequences** drawer to inspect full-length and per-domain sequences (IMGT/Kabat CDR highlights + category-colored mutations) and **Engineering review** notices.
3. Export **PNG images**, **Per-chain Sequence PDF**, **FASTA**, or **Session JSON v1 (`.multiab.json`)** for offline sharing and reproducibility.

## Next Steps

- Master workspace panels and shortcuts: [Editor & Workbench Guide](/guide/editor)
- Learn FASTA import, Fc/CrossMab editing & review: [Sequences & Engineering Guide](/guide/sequences-and-engineering)
- Dive into numbering binding and scientific rules: [References & Numbering](/science/references-and-numbering) · [Antibody Engineering Rules](/science/engineering-rules)
