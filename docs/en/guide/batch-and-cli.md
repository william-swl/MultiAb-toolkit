# Batch Workbench, CLI & Session JSON

Process many molecules at once: import and export in the browser, produce PDFs from scripts with the command line, and save or share projects as session files.

## Web Batch Workbench

<AnnotatedShot
  src="/screenshots/en/batch-workbench.png"
  alt="Batch workbench with table import, rendered thumbnails and export bar"
  caption="Batch workbench: import several FASTA files or a table, preview each molecule, export in one click"
  :pins="[
    { n: 1, x: 24, y: 22, label: 'Multi-FASTA upload: replace or append, with optional symmetric Fc auto-pairing' },
    { n: 2, x: 72, y: 22, label: 'Table import (CSV / TSV / XLSX): choose the ID and AbML / sequence columns' },
    { n: 3, x: 50, y: 55, label: 'Row previews and exports: per-molecule PDFs, summary PDF, results CSV, AbML files and PNG diagrams' }
  ]"
/>

Switch to **Batch** in the top bar to process multiple molecules at once from two input sources:

### 1. Tabular Import (CSV / TSV / XLSX)
- **AbML Tables**: Drop a CSV, TSV, or XLSX file (first worksheet), map the **ID** and **AbML** columns, and click **Render rows**.
- **Sequence Tables**: Upload a table with `ID,Chain,Sequence` columns, confirm the **Sequence service URL** (the default is the service on your machine), and click **Annotate and render**. Chains are grouped by `ID` (keeping molecule order and chain order), and large tables are sent in several batches without ever splitting one molecule across batches.
- Tables containing both AbML and sequence columns allow switching column mappings freely.

### 2. Multi-FASTA Upload
- Upload multiple `.fasta` / `.fa` files at once; filename stems become molecule names.
- Duplicate molecule names within the upload—or colliding with existing rows on **Append**—reject the entire batch to prevent silent overwrites.

### Row Inspection & Statuses
- **Error**: AbML parsing, validation or rendering failed (the original text and diagnostics are kept, and other rows are not affected).
- **Warning**: validation warnings, engineering review notes worth attention, import warnings, damaged numbering records or VH / VHH calls awaiting confirmation. The status bar shows the first 2 and can expand to show all.
- Click a molecule name to edit that row in the **Editor** (with its own undo history); when you return to Batch, row status and all exports are updated.

### Batch Exports

| Export | Contents |
| --- | --- |
| **Results CSV** | Per-row status, canonical AbML, diagnostics, engineering notices, and active import reviews; defaults to portable AbML (tick **Include sequences in CSV and AbML ZIP** to add sequences) |
| **Batch summary PDF** | Clickable overview table linking to per-row schematic details (omits verbose warning text for clean layout) |
| **Per-molecule PDF ZIP** | One `<molecule>.pdf` per row with schematic and assembled chain sequences (shows single-line notice only for parse errors or pending VH/VHH review) |
| **PNG ZIP** | A PNG diagram per molecule, with the same antigen-name / code display and Fc tags as the editor |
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

## Session File (`.multiab.json`)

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
- **File names**: images and PDFs named after a molecule have path separators and reserved characters replaced with hyphens.
