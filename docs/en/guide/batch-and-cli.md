# Assemble, Collection, CLI & Sessions

Build candidate libraries in **Assemble**, parse and review multi-batch results in **Collection**, export unique-chain FASTA, a combined sequence PDF and Summary Excel workbooks, save global **v3 sessions**, or run the standalone **CLI** in scripts.

## Assemble

<AnnotatedShot
  src="/screenshots/en/assemble-workbench.png"
  alt="Assemble workspace with compatible formats, bound specificity units and Generate to Collection"
  caption="Assemble workspace: pair compatible Library/Editor formats with annotated binding units and generate into Collection"
  :pins="[
    { n: 1, x: 24, y: 32, label: '01 Formats: slot-compatible formats, drag or Alt+Arrow reorder, and Swap copies' },
    { n: 2, x: 72, y: 24, label: '02 Specificity domains: targets, bound units, H44C/L100C FR toggle and CSV import' },
    { n: 3, x: 50, y: 60, label: 'Generate to Collection creates a new Assembled batch in one click' }
  ]"
/>

Use **Assemble** to combine a set of binding units (Fv or VHH) across one or more compatible antibody formats:

### 1. Select Compatible Formats (`01 Formats`)
- Click **+ Library** to pick from the offline Library (same unified cards and **Binding domain / Specificities** filters as Editor, excluding Building Blocks), or send a custom structure from the Editor top bar via **Send to Assemble**.
- **Slot profile compatibility**: the first selected format sets the required slot signature (code + domain type, e.g., `.a Fv · .b Fv` or `.a Fv · .b VHH`; repeated physical copies count once). Formats with a different signature stay visible in the Library modal but are greyed out, disabled and labeled with the mismatch. Deselecting the base format recalculates compatibility.
- **Reorder, Swap & Deduplicate**: drag format cards or press `Alt + Arrow` keys to reorder. Hover or focus a card and click **＋ Swap** to append a specificity-swapped copy (2-slot formats swap directly; larger formats offer all `n(n−1)/2` pairs, e.g., swapping `.a` with `.c` leaves `.b` untouched). Swapped names append the final mapping (such as `_swap_a-b`), and returning to the original order drops the suffix. **Remove duplicates** keeps the first matching structure and mapping while preserving engineering differences.
- To compare opposite scFv orientations (such as `VH–VL` vs. `VL–VH`) in one run, add both format cards.

### 2. Add & Bind Specificity Domains (`02 Specificity domains`)
- Click **+ New unit** for manual entry or **Import** to select or drop one .csv file (downloadable template header: `group,name,vh_or_vhh,vl,cl_override,notes`; max 10 MB; up to `2,500` residues per sequence). Leaving `vl` empty indicates a `VHH` candidate. CSV preview lists any invalid row, field and reason and imports only valid rows.
- Units are auto-annotated via your configured local sequence service (up to 2 concurrent requests). You can stop pending annotations to keep finished units and retry failed ones later; the first retry displays the active service address.
- Each unit header shows its name, type capsule (`κ`, `λ`, `Fv`, or `VHH`), optional `CL` override and `dsFv` badges, non-ready status badges only when needed (`Annotating…`, `Pending VH/VHH`, `Annotation failed`), and inline **Edit** (pencil) and **Delete** (trash) icon buttons. Expand a unit to inspect its domain sequences under the panel's global **IMGT / Kabat** toggle (a **Trimmed** badge appears only when residues outside the V domain were trimmed, showing `raw → trimmed aa` on hover).
- Editing only `name`, `group`, `notes` or `cl_override` keeps trimmed sequences, numbering and FR edits (whitespace and case changes do not trigger re-annotation). Changing a sequence re-annotates.
- **Bulk dsFv (`H44C / L100C`)**: expand the top **Mutations** section to **Apply** (applies to supported pairs with Kabat evidence; skips pending, unsupported and already edited units) or **Remove** FR edits across the panel.
- **Bind slots & name targets**: type targets (no ASCII comma or `]`) and drag a unit's handle (`⠿`) onto a slot—or click the slot—to bind or unbind. `VHH` units require a `VHH` slot.
- **Light-chain references & shared light chains**: `CL` follows the paired light chain (`IGKC` for κ, `IGLC2` by default for λ, or an explicit `cl_override`), and assembly stops if a custom prefix cannot be preserved safely (review custom `VL–CH1` elbows and λ junctions). For common-light formats (`VL.ab`), if bound `.a` and `.b` units have differing `VL` sequences or conflicting `CL` overrides (e.g., `IGLC2` vs. `IGLC7`), a dialog lets you pick one source for both copies or skip common-light formats for this run.

### 3. Generate to Collection
- Hover or focus a disabled **Add** or **Generate to Collection** button to see the first blocker (missing slot binding, pending annotation, invalid target character or CL conflict).
- Clicking **Generate to Collection** produces one assembled molecule per format card in a new **Assemble** batch at the top of **Collection** (earlier batches remain untouched).
- Immediately after deleting a format/unit, removing duplicates or bulk-toggling FR, **Undo** reverts the change (subsequent edits, workspace switches or session loads clear that undo).

## Collection

<AnnotatedShot
  src="/screenshots/en/batch-workbench.png"
  alt="Collection view with multi-FASTA and table import, Sketch thumbnails, filters and Export menu"
  caption="Collection workspace: import FASTA files or tables, review Sketch thumbnails and statuses, and export in one click"
  :pins="[
    { n: 1, x: 28, y: 22, label: 'Load FASTA files: one molecule per file, with optional Auto-pair symmetric Fc' },
    { n: 2, x: 72, y: 22, label: 'Load a table (CSV / TSV / XLSX): map ID and AbML or sequence columns' },
    { n: 3, x: 86, y: 56, label: 'Export menu (FASTA, Combined sequence PDF, Summary Excel) plus Source and Passed filters' },
    { n: 4, x: 38, y: 78, label: 'Row Sketch thumbnails, Passed/Warning badges, inline Rename (pencil) and Sequence PDF icon' }
  ]"
/>

Switch to **Collection** in the top bar to parse tables or FASTA files and review all assembled and parsed batches together. Collection always uses the sequence service URL persisted in Editor (no separate endpoint field).

### Input Sources
1. **Load FASTA files**: drop or browse multiple `.fasta` / `.fa` / `.faa` / `.fas` files at once (each file is one molecule, each record is one physical chain; file stems must be unique within one upload). Toggle **Auto-pair symmetric Fc** to duplicate recognized symmetric half-molecules automatically.
2. **Load a table (`CSV` / `TSV` / `TAB` / `XLSX`, up to 10 MB / 5,000 rows)**:
   - **AbML table**: map the **ID** and **AbML** columns and click **Render rows**.
   - **Sequence table**: tables with `ID, Chain, Sequence` columns automatically switch to sequence mode (if both AbML and sequence columns exist, you can switch freely). Click **Annotate and render**; chains are grouped by `ID` without ever splitting a molecule across API requests.

### Reviewing, Filtering & Retrying Batches
- Each import or generation adds a new collapsible batch at the top (collapsing earlier ones). Rename a batch in its header (`Enter` saves, `Esc` cancels).
- **Source & status filters**: filter batches by **Source** (**All**, **Assemble**, **Parsed**; **Editor** appears only when restoring a legacy session containing editor-origin batches). Within a batch, filter rows by **All**, **Passed** (matches the row badge), **Warning**, **Skipped** (Assembled), or **Pending VH/VHH**, **Error**, **Unfinished**, **Outside scope** (Parsed). Use the page selector to jump across 20-row pages. When batches exist but none is expanded, the status line summarizes total batches and molecules.
- **Row actions**:
  - Click a **Molecular name** or **Sketch** thumbnail to open that row in **Editor** (with its own undo stack); edits update only its source batch and refresh status and exports automatically.
  - Click the **pencil icon** to rename a molecule inline, or the **download icon** for its single-molecule Sequence PDF. (To copy a row's AbML, open it in Editor.)
  - Rows with uncertain VH/VHH calls can be confirmed or switched directly in place.
- **Stop & resume**: stopping an in-progress batch keeps completed annotations; reopening the batch and clicking **Retry** submits only unfinished molecule IDs (including interleaved chain rows). Stopping automatic symmetric pairing keeps the first pass with a warning and can be retried on the current page. Retry inputs stay in memory across workspace switches until page reload or session import (excluded from session JSON).
- **Deleting & clearing**: deleting the active batch or clicking **Clear all** clears the active batch selection in the session (deleting another batch keeps the selection). **Clear all** asks for confirmation before removing batches and drafts across all sources, including hidden ones.

## Batch Exports

Open the **Export** menu on a batch header (or **Export all batches** when multiple batches match the current Source filter). The menu closes after choosing an item, clicking outside or pressing `Esc` (`↑` / `↓` skip disabled entries). Cancelling an in-progress export stops processing and suppresses the download.

Every download filename carries a local timestamp (`-YYYY-MM-DD-HHmmss`, no colons) so repeated exports never collide, and every file inside ZIP and Excel archives is stamped with the local export time. Repeated molecule IDs receive `-2`, `-3`, etc. in export order, and ZIP entries use row numbers to disambiguate sanitized names.

| Export | Filename Pattern & Contents |
| --- | --- |
| **FASTA · unique chains** | `multiab-fasta-<stamp>.zip` — one `.fasta` of deduplicated chains per complete molecule plus `abml-manifest.csv` (`ID,Status,AbML`, UTF-8 BOM, formula-safe). Exports whole molecules only: any molecule with unresolved chain segments is skipped (with a notice reporting how many were skipped); at least one valid molecule is required. Failed, skipped and unfinished rows stay in the manifest with blank AbML. |
| **Combined sequence PDF** | `multiab-chain-reports-<stamp>.pdf` — Each molecule starts on a new page. Expand numbered molecule IDs in the outline to jump to the diagram, individual chains, domains and AbML. PDF sequences retain CDR and mutation highlighting. |
| **Summary Excel (`.xlsx`)** | `multiab-summary-<stamp>.xlsx` — sheet *Summary* with frozen header row (strings never interpreted as formulas) and **13 base columns**: `ID`, `Sketch` (centered label-free PNG thumbnail), `Status`, `Warning`, `AbML` (structure-only portable AbML, stripping `ASEQ`/`DSEQ` and `@MultiAb:*`), `Chains`, `Domains`, `Valency`, `Disulfides`, `Diagnostic Codes`, `Specificity valency`, `Targets`, `Modifications` (distinct applied modification names sorted and comma-joined, e.g. `KiH, LALAPG, YTE`, without chain or domain), followed dynamically by **`Unique chain 1` … `Unique chain N`** (wrapped deduplicated sequences matching `FASTA · unique chains` order; left blank for rows with unresolved chain segments). |

**Warning** lists distinct warnings in order, one per line, including engineering reviews and conflicting disulfide counts. Passed rows are blank. Errors stay separate from warnings. The default sheet omits domain part counts, resolved binding site counts and the separate conflict count.

**Excel colors** follow the Editor mutation categories. Bold colored text identifies modification names and the affected residues of each representative chain. A deletion has no residue to color. CDR membership alone adds no styling. For example, KiH is magenta and KiH disulfide is blue. Sketch rows allow roughly 32 residues or 42 warning characters per line at 16 points per line, capped at 405 points. Use the formula bar for longer text.

**PDF labels** defaults to `.a / .b`. Select **Target** in either export menu to show names in both single-row and combined PDF diagrams. Unnamed targets retain their codes. This choice stays in the current Collection view and leaves saved rows unchanged.

If the colored sequence fragments do not reproduce the exported chain exactly, Summary keeps the original sequence as plain text in that cell. Other chains and modification names retain their formatting.

## Global Sessions (`v3`)

Collection and Editor state clears on page reload—save your work anytime from the top-bar **Session** menu:
- **Session → Export session** writes `<name>-session.json` (default `multiab-session.json`, **MultiAb session v3**, up to **32 MB**) containing the active view, independent Editor project, Assemble inputs (`formats`, `units`, `antigens`, `bindings`) and all Collection batches grouped by source.
- Rendered SVGs, running jobs, retry queues, undo stacks and custom sequence service URLs are intentionally omitted; diagrams rebuild on demand when opened or exported. Interrupted Assemble unit annotations reopen as `failed` so you can retry them explicitly.
- **Session → Import session** (or dropping a `.json` file onto the Editor canvas) shows the import scope before applying (cancelling leaves current data untouched):
  - **v1** files replace only the independent Editor project.
  - **v2** and **v3** files replace all workspaces (v2 design and parsed groups migrate automatically into unified v3 source groups).
- Always check raw sequences inside session files before sharing them externally. Plain AbML text files (up to 2 MB) can still be dropped directly onto the Editor canvas.

## Standalone CLI Batch PDF (`multiab`)

Render tabular batches into PDF reports with error/warning summaries in scripts or CI (implemented in [bin/multiab.mjs](https://github.com/william-swl/MultiAb-toolkit/blob/main/bin/multiab.mjs)):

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
- **Input formats**: `.csv`, `.tsv`, `.tab`, `.xlsx` (reads first worksheet; max 10 MB / 5,000 rows).
- **Flags**:
  - `-o, --output <PATH>` (required): Output PDF path; **existing files are never overwritten**.
  - `--id-column <NAME>`: Override auto-detected ID column header.
  - `--abml-column <NAME>`: Override auto-detected AbML column header.
  - `-h, --help`: Print usage text.
- **Diagnostics in CLI reports**: invalid AbML rows stay in the report for troubleshooting (with legacy sequence tails or internal `@MultiAb:*` metadata stripped for readability), while row-level errors/warnings still exit `0` after writing the PDF.
- **Browser discovery & timeouts**: uses `CHROMIUM_BIN` if set; otherwise searches `PATH` and standard Chrome/Chromium locations, with 120-second budgets each for content load, render evaluation and PDF printing.
