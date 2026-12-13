# Batch Workbench, CLI & Session JSON

> [!TIP]
> **TL;DR**: Covers the web **Batch** workbench (tabular and multi-FASTA import, row-level editing, and exports), the headless Chromium **`multiab` CLI**, and the portable offline **Session JSON v1** format.

## Web Batch Workbench

<AnnotatedShot
  src="/screenshots/batch-workbench.png"
  alt="Batch Workbench showing table import, rendered thumbnails and export bar"
  caption="Batch Workbench: multi-FASTA / table upload, live SVG thumbnails & multi-format exports"
  :pins="[
    { n: 1, x: 24, y: 22, label: 'Multi-FASTA upload with Replace / Append mode & auto-pair symmetric Fc option' },
    { n: 2, x: 72, y: 22, label: 'Table import (CSV / TSV / XLSX) with ID and AbML / sequence column mapping' },
    { n: 3, x: 50, y: 55, label: 'Row previews & batch exports: per-molecule PDF ZIP, summary PDF, CSV, AbML ZIP & PNG ZIP' }
  ]"
/>

Switch to **Batch** in the top bar to process multiple molecules at once from two input sources:

### 1. Tabular Import (CSV / TSV / XLSX)
- **AbML Tables**: Drop a CSV, TSV, or XLSX file (first worksheet), map the **ID** and **AbML** columns, and click **Render rows**.
- **Sequence Tables**: Upload a table with `ID,Chain,Sequence` columns, confirm the **Sequence service URL**, and click **Annotate and render**. The browser groups chains by `ID` (preserving molecule order and intra-molecule chain order) in chunks of up to 128 chains per request without splitting any molecule across requests.
- Tables containing both AbML and sequence columns allow switching column mappings freely.

### 2. Multi-FASTA Upload
- Upload multiple `.fasta` / `.fa` files at once; filename stems become molecule names.
- Duplicate molecule names within the upload—or colliding with existing rows on **Append**—reject the entire batch to prevent silent overwrites.

### Row Inspection & Statuses
- **Error**: AbML parsing, validation, or rendering failure (preserves original text and diagnostics without aborting other rows).
- **Warning**: Active validation warnings, actionable engineering findings, applicable import warnings, corrupt numbering records, or pending VH/VHH classifications.
- Click any molecule name to edit that row inside **Editor** (with its own Undo history and synchronized molecule name); returning to Batch updates row status and all exports immediately.

### Batch Exports

| Export | Contents |
| --- | --- |
| **Results CSV** | Per-row status, canonical AbML, diagnostics, engineering notices, and active import reviews; defaults to portable AbML (toggle **Include sequences** for inline sequences) |
| **Batch summary PDF** | Clickable overview table linking to per-row schematic details (omits verbose warning text for clean layout) |
| **Per-molecule PDF ZIP** | One `<molecule>.pdf` per row with schematic and assembled chain sequences (shows single-line notice only for parse errors or pending VH/VHH review) |
| **PNG ZIP / SVG ZIP** | Batch schematic exports honoring the row's specificity display mode and Fc mutation tags |
| **AbML ZIP** | Individual `.abml` files per row (optionally including inline sequences) |

## Standalone CLI Batch PDF (`multiab`)

Render tabular batches into PDF reports with error/warning summaries in scripts or CI (implemented in [bin/multiab.mjs](https://github.com/william-swl/MultiAb-toolkit/blob/main/bin/multiab.mjs)).

::: code-group
```bash [Basic Usage]
npm run build
npm run multiab -- render input.csv -o out.pdf
```

```bash [Explicit Columns & Browser Path]
CHROMIUM_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  npm run multiab -- render molecules.xlsx -o report.pdf \
  --id-column "Molecule_ID" \
  --abml-column "Structure_AbML"
```
:::

### CLI Options & Behavior
- **Input formats**: `.csv`, `.tsv`, `.tab`, `.xlsx` (reads first worksheet).
- **Flags**:
  - `-o, --output <PATH>` (required): Output PDF path; **existing files are never overwritten**.
  - `--id-column <NAME>`: Override auto-detected ID column header.
  - `--abml-column <NAME>`: Override auto-detected AbML column header.
  - `-h, --help`: Print usage text.
- **Browser Discovery & Timeouts**:
  - Uses `CHROMIUM_BIN` if set; otherwise searches `PATH` and standard macOS Chrome/Chromium paths.
  - Allocates 120-second budgets each for content load, render evaluation, and PDF printing.

## Session JSON v1 (Offline Project File)

Plain AbML carries topology and optional sequences; to preserve **molecule name, manual layout pins, specificity display mode, backend numbering evidence, and engineering metadata**, use **Export session** to save `<name>.multiab.json`.

```json
{
  "format": "MultiAb session",
  "version": 1,
  "moleculeName": "Candidate Bispecific 07",
  "abml": "VH.a(1:6)[ANTI:VEGF]-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3(5:12)|...",
  "specificityDisplay": "antigen",
  "layout": { "pins": {} },
  "domainAnnotations": [],
  "domainMetadata": {}
}
```

- **Offline Reload**: Use **Import session** or drag-and-drop `.multiab.json` directly onto the canvas (plain AbML text is accepted at the same drop target).
- **Safe Filenames**: Path separators and OS-reserved characters in molecule names are normalized to hyphens, with leading underscores added for Windows reserved device names.
