# Batch Workbench, CLI & Session JSON

Process many molecules at once: import and export in the browser, produce PDFs from scripts with the command line, and save or share projects as session files.

**Send to Assemble** adds a template. Generation opens a new group. Filter Collection by **Assemble** or **Parsed** source; **Editor** appears only when a restored older session contains such batches.

Search for fv, vhh, nanobody or mixed. The first selected format establishes the slot requirements. Deselect it to recalculate compatibility. Formats whose slots do not match stay visible but are greyed out, cannot be selected and state the mismatch. Swap preserves the original and is disabled for conflicting slots.

Valid legacy ASEQ and DSEQ records are stored separately. Exported AbML excludes sequences and internal tags. A final AbML bookmark opens the structure in sequence PDFs. The FASTA archive includes `abml-manifest.csv`; failed rows retain their status with an empty structure. Save a session to resume editing.

### Deletion and export behavior

Deleting the active batch or clearing the collection clears the active batch ID in the session. Removing another batch preserves the selection. Cancelling leaves the session unchanged.

The CLI HTML report retains invalid topology for troubleshooting. For example, a legacy sequence record after `BROKEN` leaves only `BROKEN` visible. Ambiguous sequence or internal metadata tails are hidden. A corrected structure appears in a separate paragraph. The manifest retains IDs and statuses, with blank AbML for skipped, failed and unfinished rows.

FASTA exports whole molecules only. If any chain of a molecule has unresolved segments, that molecule is skipped and a notice reports how many were skipped; other molecules export normally. The export requires at least one valid molecule.

## Saving, retrying and exporting

Collection clears on refresh. Export a session from its header first. When an Editor name matches, saving a copy is the default. Updating the original requires a second confirmation and preserves group order. Sessions omit service URLs. Interrupted Assemble jobs reopen as failed. The first retry shows the current service address. Cancelling sends no sequences.

Drag a unit by its handle to assign it, or drag a format card to reorder it. Selected formats remain visible across subclasses. Manual and CSV inputs allow 2,500 residues per sequence. Review the elbow for custom VH–CL junctions and lambda. Assembly stops if a custom prefix cannot be preserved safely.

Import one table or multiple FASTA files at a time. For tables containing both AbML and sequence columns, select sequence mode to switch. Interrupted symmetric pairing keeps the original chains and can be retried on the current page. Press Enter to save a group name or Escape to cancel. Use the page selector to jump to a row range.

Download filenames carry the local date and time (`-YYYY-MM-DD-HHmmss`, no colons), so repeated exports never collide, and every file inside ZIP and Excel exports carries the local export time. Cancelling prevents download. Tests include `app-session.test.ts`, `batch-sequences.test.ts` and `verify-batch-browser.mjs`.

## Collection

<AnnotatedShot
  src="/screenshots/en/batch-workbench.png"
  alt="Batch workbench with table import, rendered thumbnails and export bar"
  caption="Batch workbench: import several FASTA files or a table, preview each molecule, export in one click"
  :pins="[
    { n: 1, x: 24, y: 22, label: 'Multi-FASTA upload: new batch per upload, with optional symmetric Fc auto-pairing' },
    { n: 2, x: 72, y: 22, label: 'Table import (CSV / TSV / XLSX): choose the ID and AbML / sequence columns' },
    { n: 3, x: 50, y: 55, label: 'Row previews and exports: per-molecule PDFs, sequence PDF ZIP, FASTA and Summary Excel' }
  ]"
/>

Switch to **Collection** in the top bar to process multiple molecules at once from two input sources:

### 1. Tabular Import (CSV / TSV / XLSX)
- **AbML Tables**: Drop a CSV, TSV, or XLSX file (first worksheet), map the **ID** and **AbML** columns, and click **Render rows**.
- **Sequence Tables**: Upload a table with `ID,Chain,Sequence` columns, confirm the **Sequence service URL** (the default is the service on your machine), and click **Annotate and render**. Chains are grouped by `ID` (keeping molecule order and chain order), and large tables are sent in several batches without ever splitting one molecule across batches.
- Tables containing both AbML and sequence columns allow switching column mappings freely.

### 2. Multi-FASTA Upload
- Upload multiple `.fasta` / `.fa` files at once; filename stems become molecule names.
- Within an upload, file stems must be unique. Different batches may reuse names.

### Row Inspection & Statuses
- **Error**: AbML parsing, validation or rendering failed (the original text and diagnostics are kept, and other rows are not affected).
- **Warning**: validation warnings, engineering review notes worth attention, import warnings, damaged numbering records or VH / VHH calls awaiting confirmation. The status bar shows the first 2 and can expand to show all.
- Click a molecule name to edit that row in the **Editor** (with its own undo history); when you return to Collection, row status and all exports are updated.


Each run creates a new batch at the top and collapses earlier ones. Rename a batch in its header. Each row has a pencil icon to rename the molecule and a download icon for its sequence PDF. Editing a row only updates its source batch. With multiple batches, export all batches matching the current source filter. Files use distinct names even when row names repeat. **Clear all** asks before removing batches and drafts from every source, including hidden batches.

## Assemble

1. Select Library formats or use **Send to Assemble** in Editor. Match every slot by code and type. For example, .a Fv + .b VHH cannot share assignments with .a VHH + .b Fv. Repeated physical copies count once. All listed cards participate. Drag or press Alt + arrows to reorder. Hover or focus for **＋ Swap**, which adds a copy after the source. One slot has no swap, two swap directly, and larger formats offer n(n−1)/2 pairs. Swapping .a with .c leaves .b untouched. Existing versions are highlighted. Duplicate cleanup keeps the first matching structure and mapping, ignoring names and origins while preserving engineering differences.
2. In **Specificity domains**, add a unit or download the CSV template. Use `group,name,vh_or_vhh,vl,cl_override,notes` in that order. Rows are grouped by group. Empty VL initially indicates VHH. Up to two requests use the configured annotation service concurrently. Check trimmed lengths and VH/VHH reviews. Retry failed requests when online. Save a copy before editing to keep WT. Expand Mutations to apply H44C/L100C to supported pairs with Kabat evidence. Bulk application skips pending, unsupported and already edited units.
3. Set antigen names and drag a sequence name to each slot or click to bind. VHH requires a compatible slot. Swapped copies use the new slot to write ANTI. Shared VL.ab serves both .a and .b. If their VL sequences differ, or identical VLs specify IGLC2 and IGLC7, choose one source for both VL and CL copies or skip shared-light formats.
4. **Generate to Collection** creates at most one result per card. Check CL changes, warnings and gray skipped rows. Changing inputs leaves earlier batches intact.


### Fixing blocked actions

Hover or focus a disabled Add or Generate control to see the first issue. Check the structure, specificity labels, slot bindings, annotation status and CL compatibility. Antigen names cannot contain an ASCII comma or closing square bracket. Click a slot to unbind or select a ready compatible unit. Dragging uses the same checks. Arrow keys move between focused residues and show their coordinates.

CSV preview lists the row, invalid field and reason. Re-select the same file after correcting it. Only valid rows are imported. Changing a name, group, note or CL override preserves trimmed sequences, numbering and FR edits. Whitespace and case do not count as sequence changes. A changed sequence requires fresh annotation. Closing an unsaved edit asks for confirmation.

Use **Undo** immediately after deleting a card or unit, removing duplicates or changing FR in bulk. Later edits, workspace changes and session loads invalidate that undo. Removing all FR edits leaves generated batches intact. A shared-light conflict lists affected formats and the source gene for each choice. Skipping applies to conflicting rows in this run only. **Export** closes after choosing an item, clicking outside or pressing Escape; Up and Down skip disabled actions. The status identifies PDF, ZIP or Excel. When batches exist but none is open, the status shows the batch and molecule count. Row status filters use the same **Passed** label as the row badge. To copy a row's AbML, open it in Editor.

### Batch Exports

| Export | Contents |
| --- | --- |
| **FASTA · unique chains** | One `.fasta` of unique chains per valid molecule plus `abml-manifest.csv`; molecules with unresolved chain segments are skipped |
| **Sequence PDFs (ZIP)** | One `<molecule>.pdf` per row with schematic and assembled chain sequences (shows single-line notice only for parse errors or pending VH/VHH review) |
| **Summary Excel (.xlsx)** | Sheet *Summary*, one row per molecule: ID, Sketch (structure image, centred), Status, AbML, Chains, Domains, Valency, Disulfides, Diagnostic Codes, Domain parts, Resolved binding sites, Specificity valency, Binding targets, Conflicting disulfide pairs, Modifications. Sketch is a compact, text-free structure outline, and Modifications lists each distinct applied modification once (for example `KiH, LALAPG, YTE`), without chain or domain. The header row is frozen and text is never read as a formula |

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

## Global sessions

**Export session** saves `multiab-session.json` (MultiAb session v3) with the active view, independent Editor project, design inputs and the collection, grouped by source. The limit is 32 MB. Check raw sequences before sharing. Review the scope before importing. Cancel leaves data intact. A v1 file replaces only the independent Editor project. A v2 or v3 file replaces all workspaces. Older design batches precede parsed batches on v2 import. SVGs, running jobs and undo stacks are excluded. Diagrams are rebuilt on demand. Plain AbML text can still be dropped on the canvas.

## Resuming a batch

Stop keeps completed annotations. Reopen the same batch and retry to submit only unfinished molecule IDs, including their interleaved chain rows. Switching workspaces preserves these inputs until you reload the page or import a session. Session files exclude retry inputs. Stopping automatic pairing keeps the first pass with a warning. Cancel export stops further processing and suppresses the download.

Compare opposite orientations in one batch by adding both complete formats. Swap labels describe the final mapping, for example a-b_b-a. Returning to the original order removes the suffix. Repeated IDs receive -2, -3 and so on in export order. ZIP entries use row numbers to distinguish sanitized names. Hover or focus Generate to see the first blocker. Stop pending unit annotations to retain completed units and retry failed ones. Undo preserves newer background annotations and reports a conflict after subsequent edits.
