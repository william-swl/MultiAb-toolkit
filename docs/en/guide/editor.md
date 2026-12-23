# Editor & Workbench Guide

Get to know the workspace layout, the Library, the Gallery, editing guardrails, keyboard shortcuts and single-molecule exports. For a complete task from start to finish, read the [Workflow & FAQ](/guide/workflow-and-faq) first.

## Workspace Layout

<AnnotatedShot
  src="/screenshots/en/editor-overview.png"
  alt="Annotated tour of the MultiAb Toolkit editor"
  caption="Tour of the three-pane editor (Faricimab loaded from Gallery)"
  :pins="[
    { n: 1, x: 10, y: 28, label: 'Left: chain outline, Library / Gallery tabs and the synchronized AbML source' },
    { n: 2, x: 48, y: 42, label: 'Center: schematic with disulfides, glycans, Fc mutation labels and floating Format sketch' },
    { n: 3, x: 87, y: 30, label: 'Right: Info (summary, targets) and Modification (engineering presets)' },
    { n: 4, x: 28, y: 97, label: 'Bottom: Sequences drawer and Add domains (plus Help & Legend)' }
  ]"
/>

The editor has a top bar, three collapsible and resizable panes, and bottom drawers (only one open at a time):

- **Top Bar**:
  - Switch between **Editor** (single molecule), **Assemble** (combining binding units with formats) and **Collection** (multi-batch results); switching keeps the editor's canvas, zoom and content. You can also move between workspaces with the navigation buttons or `Left` / `Right` arrow keys when focus is in the workspace tab bar.
  - While refining a row opened from Collection, the parent batch stays highlighted; return via **Back to Batch** (or its tab), or switch to **Editor** to work on your independent document. Row edits stay with their source batch.
  - Provides **Undo / Redo**, **Send to Assemble** (adds the active structure to Assemble), a **Session** dropdown (**Import session** / **Export session** for global v3 `<name>-session.json`, default `multiab-session.json`), and an **EN / 中文** language switch (English by default; persisted locally).
- **Left Pane**:
  - **Chains**: Physical chain outline with domain chips and one-click whole-chain sequence copy; below it sits the **AbML editor** with **Standard** (editable, preserves IDs and annotations) and **Mini** (read-only, sequential IDs, omits bracket annotations and inline sequences) views.
  - **Library**: 42 offline topologies and building blocks organized into 24 cards.
  - **Gallery**: 9 sourced reference antibodies with published sequences and citations.
- **Center Canvas**:
  - Opening a molecule fits and centers it at 100%. Zoom is relative to that scale. Press `F` to fit again and reset the baseline.
  - Toolbar includes zoom controls, **Fit diagram (`F`)**, **Reset layout**, **From sequences**, **Molecular name** (up to 80 characters), **Specificity display** (`.a / .b` ↔ **Targets**), **Copy diagram image**, and **Clear canvas**.
  - Floating bottom-right **Format sketch** preview (collapsible; click to copy a transparent, label-free PNG).
  - Supports wheel/pinch zoom, dragging domains to pin coordinates (double-click a domain to release its pin), drag-and-drop import of `.json` sessions or plain AbML files (up to 2 MB), and full **Undo / Redo** layout history.
- **Right Inspector**:
  - **Info**: with nothing selected, shows **Summary** (reference subclass, chains, domains, valency, disulfides) and **Specificity & Targets** (`[ANTI:name]`); with a domain selected, shows its type, reference subclass (read-only), IgV germline genes (`V/J` genes and species), CL `IGKC`/`IGLC2` switch (for unedited Library `CL`), specificity/target, notes (shown on hover), and **Retry numbering** when needed.
  - **Modification**: manages applied mutations (with static chain ownership tags), inter-domain disulfides, dsFv, Fc mutation presets, CrossMab swaps, and variable–constant junctions.
- **Bottom Bar & Exclusive Drawers**:
  - **Sequences**: inspect full-length and per-domain sequences, toggle **All chains / Unique** and **IMGT / Kabat**, check warning-level **Engineering review**, edit sequences inline, and export FASTA or per-chain PDF.
  - **Add domains**: insert domains grouped into Heavy, Light, Single domain, and Other (`Insert after`, `Insert before`, or `New chain`).
  - **Status badge (`Valid` / `Warning` / `Error`)** and **Help & Legend (`?`)**: keyboard shortcuts, domain glyphs, connector legend, and residue/mutation color key.

### Reading Valency

Deselect any domain to view **Summary**. **Valency** counts resolved binding sites:
- When all sites carry specificity labels and at least two distinct labels occur, counts are displayed in code order—for example, two `.a` sites and one `.b` site read **2+1**, and swapping the labels reads **1+2**.
- When only one specificity is present or a label is missing, the total count is shown.
- An inferred common light chain uses the **Inferred valency** heading; ambiguous pairing displays **Unresolved**.

### Single-chain Fab layout

A continuous V–C–L–V–C segment folds into two columns when VH and VL reference each other and CH1 and CL do the same. Additional partners are allowed. The Fc-connected half stays inside. For N-terminal fusions this is the second half beside the hinge. For C-terminal fusions this is the first half after CH3, so CH3–L–VL–CL–L–VH–CH1 has VL–CL inside and VH–CH1 outside. Standalone scFab retains its original order. Column axes are 92 diagram units apart, measured perpendicular to the arm. The linker runs between columns. Existing single CL–hinge, CL–CH1 and VH–VL disulfides within the module connect directly and may cross the linker. A compact S–S label fits between VH and VL. The incoming linker follows a tilted arm. For upright domains offset horizontally by more than four diagram units, it bends smoothly into the module. The same pairing rule applies to swapped constant domains, C-terminal fusions and isolated scFab. Layout does not infer bonds from linker length.

### Paired domains and chain order

When exactly two physical chains contain constant domains (CL, CH1–CH5 or CHS) and carry complementary CH3 marks, automatic layout places Knob (`>`) on the left and Hole (`@`) on the right. A CL light chain counts, a variable-only chain does not. Chain numbers, sequence order and manual pins stay unchanged. Joint faces and charges follow the paired interface. Gold bonds appear above domain borders and below their labels.

A short chain attached to an Fc arm follows its angle. When only the heavy chain has an scFv, the short chain on that row moves out by 104 drawing units. When paired CL and CH1 each follow an independent scFv, the heavy-chain scFv folds inward and the short-chain scFv outward. Each spans 104 units, keeping the constant axes 92 units apart. A single aligned CL–CH1 bridge sits 14 units above the bottom on each domain axis, with unchanged type size, dots and stroke. CL–H and H–H keep their original anchors. An externally paired C-terminal Fab shares a 64-unit offset along its two domains. In a V–L–V–L–V–L–V segment, reciprocal VH/VL pairs 1–7 and 3–5 form two rows, even with different specificity labels. The return linker passes outside the column. In hinge-linked non-Fc dimers the terminal pairs extend outward and CH2 glycans face inward.

### Draft Protection & Editing Guardrails

- **Unsaved sequence drafts**: clearing the canvas, loading a new structure, undoing or redoing asks for confirmation before discarding unsaved edits in the Sequences drawer; cancel to keep your draft.
- **Clear & delete safety**: **Clear canvas** always asks before removing content. `Delete` and `Backspace` act only when focus is in the canvas or chain list, and `Undo` restores any deletion.
- **Focus & overlays**: arrow keys move between domains only in the canvas and chain list. Pressing `Esc` dismisses the active overlay or dialog before clearing a notification or selection. Commit specificity edits with `Enter` or by leaving the field (`Esc` discards the draft).
- **Import guardrails**: pasting multiple FASTA records over already entered chains opens a confirmation dialog; renaming an imported chain requires fresh annotation. If a recovered project fails validation, inspect the source diagnostics before continuing.

## AbML and Canvas Stay in Sync

The **Standard** source, **Mini** view, **Chains** outline and canvas stay linked domain by domain:
- Hovering a domain highlights it across the canvas, chain outline and AbML text simultaneously (moving smoothly across whitespace keeps the last highlight until leaving the source box).
- Moving the caret or selecting text across chains in the AbML highlights every overlapping domain on the canvas; clicking a domain scrolls the AbML to the matching token.
- While the source has an error, the canvas keeps the last valid schematic, and clicking the **Error** badge jumps straight to the offending text.

### Pasting in Mini

Mini is read-only for typing. Paste anywhere in its source box to replace the whole project and return to Standard (the selection does not limit the replacement). Because a valid paste loads only the supplied data, pasting Mini text can drop existing sequences and annotations—press **Ctrl/Cmd+Z** once to restore the project, or **Ctrl/Cmd+Shift+Z** / **Ctrl+Y** to redo (these shortcuts work even while focus is in Mini).

If the pasted input is invalid or blank, Standard shows the pasted text and diagnostics while the canvas keeps the last valid structure. Correct the source or undo the paste. Warnings alone still allow loading. In Standard, selecting part of the text replaces only that selection.

## Canvas Legend

The docs use the same visual language as the canvas:

| Visual Element | Color Swatch | Meaning |
| --- | --- | --- |
| Antigen Specificity A / B | <span class="glyph-pill"><span class="glyph-swatch" style="background:#2563eb" /> `.a` Blue</span> <span class="glyph-pill"><span class="glyph-swatch" style="background:#ea580c" /> `.b` Orange</span> | Distinguishes antigen binding sites; toggleable to targets in the canvas toolbar |
| Inter-Chain Disulfide (S–S) | <span class="glyph-pill"><span class="glyph-swatch" style="background:#d97706" /> Gold Line</span> | A declared disulfide, or one supported by the residues (Fab, hinge H–H, KiH CH3, etc.) |
| Peptide Linker (`L`) | <span class="glyph-pill"><span class="glyph-swatch" style="background:#7c3aed" /> Purple Link</span> | An explicit or detected flexible or elbow linker; select it to inspect its length |
| N297 Glycan Glyph | <span class="glyph-pill"><span class="glyph-swatch" style="background:#059669" /> Green Glycan</span> | CH2 glycosylation site (hidden automatically for `N297A/Q/G`, `T299A` or the `!` modifier) |
| Sequence Drawer CDRs | <span class="glyph-pill"><span class="glyph-swatch" style="background:#fde68a;border:1px solid #d97706" /> Light Amber</span> | Marks CDR1 / CDR2 / CDR3 under the selected IMGT or Kabat scheme |

**Reading the diagram**
- A gold dot marks each end of a single H–CL bridge in an isolated Fab or F(ab′)₂, or a declared interchain VH–VL bridge in a dsFv. Pairing alone does not create a bond; when the gap is narrow, a leader connects the dsFv badge to its bridge.
- Hover over a bond to read each endpoint in its own numbering scheme (for example, `CL C214 (Kabat)` paired with a heavy-chain EU coordinate, with insertion codes preserved; unmapped sites show their domain position).
- When a long target needs an external label on both VH and VL, an unambiguous reciprocal Fab pair shares one label; two arms targeting the same antigen keep one label each. Short names stay inside the domains.
- Hover over a domain to read its notes and extra modifications; static exports omit side comment boxes by default.

## Library (42 Offline Topologies)

<AnnotatedShot
  src="/screenshots/en/editor-library.png"
  alt="Library tab in Editor showing unified format cards, IgG1/IgG4 toggles, and filters"
  caption="Library panel: one card per format with inline IgG1 / IgG4 switching, search and dropdown filters"
  :pins="[
    { n: 1, x: 10, y: 18, label: 'Search plus Binding domain (Fv only / With VHH) and Specificities (1–3) filters' },
    { n: 2, x: 10, y: 40, label: 'Unified format cards with inline IgG1 / IgG4 (S228P) subclass switcher' },
    { n: 3, x: 68, y: 84, label: 'Floating Format sketch preview: click anytime to copy a transparent label-free PNG' }
  ]"
/>

Click a card below to inspect and copy representative AbML 1.3 topologies:

<TopologyShowcase />

The Library ships **42 entries across 6 groups (24 cards)** with precomputed framework sequences, numbering and disulfide data, so loading any format **needs no network and never reruns annotation**.

### Filtering & Subclass Switching
- Type words in the search box (every word must match the format name, group, orientation or subclass), and refine with the **Binding domain** (`Any` / `Fv only` / `With VHH`) and **Specificities** (`Any` / `1` / `2` / `3`) dropdowns. All conditions combine; **Reset filters** clears them in one click.
- Formats differing only by heavy-chain subclass share a single card with an inline **IgG1 / IgG4 (S228P)** toggle (or **IgG1 / IgG4** on Fab, which has no core hinge).
- The Library dialog inside **Assemble** shares the same cards and filters (excluding Building Blocks): each card selects at most one version, switching subclass swaps the selection in place, and formats whose slot profile differs from the first selected format stay greyed out with the mismatch reason.

### Choosing an scFv Orientation
- Read scFv modules from N to C: search **HL** or **VH–VL** to place VH first (default `(G4S)3`, 15 aa linker), or **LH** / **VL–VH** to place VL first (default `(G4S)4`, 20 aa linker). Combine an orientation keyword with `IgG1` or `IgG4`; switching subclass preserves your other search terms.
- Separate cards exist for both orientations across **Fab–scFv–Fc KiH**, **IgG–scFv KiH (2+1)**, **IgG–scFv (C-term, 2+2)**, **BiTE** (`HL–HL` and `LH–LH`), and the standalone **scFv** building block. Each scFv module folds and pairs locally.

| Group | Cards (Entries) | Included Formats | Notes |
| --- | --- | --- | --- |
| **Core Formats** | 2 (4) | IgG, VHH–Fc | IgG4 carries `S228P` by default; light-chain-less IgG1 chains carry `C220S` |
| **1+1 Formats** | 9 (15) | KiH CrossMab (`CH1–CL`, `Fab`, `VH–VL`), Common-light KiH, Fab–scFv–Fc KiH (`VH–VL` & `VL–VH`), BiTE (`VH–VL` & `VL–VH`), Tandem VHH (1+1) | IgG1/IgG4 pairs for Fc formats; Tandem VHH uses `(G4S)3` (15 aa); BiTE inter-scFv linker is `GGGGS` (5 aa) |
| **2+1 Formats** | 3 (6) | KiH CrossMab (2+1), IgG–scFv KiH (2+1, `VH–VL` & `VL–VH`) | 5-chain CrossMab uses `(G4S)2` (10 aa); Fc C-term scFv fusions use `K447del` + `(G4S)3` (15 aa) |
| **1+1+1 Formats** | 1 (1) | Tandem VHH (1+1+1) | Three tandem VHH domains joined by `(G4S)3` (15 aa) linkers |
| **2+2 Formats** | 4 (8) | IgG–scFv (C-term, `VH–VL` & `VL–VH`), IgG–VHH (C-term), DVD-Ig | C-term Fc fusions use `K447del` + `(G4S)3` (15 aa); DVD-Ig uses `(G4S)2` (10 aa) |
| **Building Blocks** | 5 (8) | Fab, F(ab′)₂, Fc, scFv (`VH–VL` & `VL–VH`) | **Appends** to the active canvas, renumbering domain IDs, pairings and sequences without overwriting existing layout (hidden in Assemble) |

> [!NOTE]
> In Library variable domains, the three IMGT CDRs are `X` placeholders. Replace them with real sequences in the Sequences drawer, use **From sequences**, or bind real units in **Assemble** before exporting. An unedited Library `CL` can be switched between `IGKC` (Cκ) and `IGLC2` (Cλ2) in one click in the Info panel.

## Gallery (9 Sourced Reference Molecules)

The Gallery contains **9 published molecules** with verified sequences and primary sources, searchable by antibody name, target, format or modification. Loading any entry works completely offline:

| Molecule | Target | Format & Subclass | Key Engineering Features |
| --- | --- | --- | --- |
| **Dupilumab** | IL-4Rα | Human IgG4κ | `S228P`, N297 glycosylation, C-terminal `K447del` |
| **Abdakibart** | IL-1β | Humanized IgG4κ | `S228P`, retains Q1 and K447 |
| **Bimekizumab** | IL-17A/F | Humanized IgG1κ | Equivalent dual-specificity Fab arms (each binds IL-17A & IL-17F) |
| **Sonelokimab** | IL-17F × Albumin × IL-17A/F | Trivalent tandem VHH | Single-chain multi-VHH with short G/S linkers |
| **Faricimab** | VEGF-A × Ang-2 | IgG1 KiH CrossMab (CH1–CL) | `EPKSC` upper-hinge transfer, `LALAPG`, `IHH-AAA`, KiH + S354C–Y349C |
| **Glofitamab** | CD20 × CD3ε (2+1) | IgG1 KiH CrossMab (VH–VL) | 5 chains, 2+1 valency, 6 inter-chain disulfides, `LALAPG`, KiH + charge pairs |
| **Ivonescimab** | VEGF-A × PD-1 | IgG1κ–scFv (C-term, 2+2) | `LALA`, C-terminal scFv fusion with trailing length-1 `R` linker |
| **Pumitamig** | VEGF-A × PD-L1 | IgG1κ–single VH (C-term, 2+2) | `LALA`, 578 aa fusion heavy-chain reference |
| **CVL006** | VEGF × PD-L1 | Research IgG1–VHH (2+2) | Light-chain N-terminal VHH (PD-L1) + VL–CL (VEGF) |

## Shortcuts & Single-Molecule Exports

### Keyboard Shortcuts (press `?` for Help & Legend)

| Shortcut | Action |
| --- | --- |
| `Cmd/Ctrl + Z` | Undo (name, AbML, annotations and manual layout) |
| `Cmd/Ctrl + Shift + Z` / `Ctrl + Y` | Redo |
| `Delete` / `Backspace` | Delete the selected domain (canvas or chain list) |
| `←` / `→` | Select previous or next domain in the current chain |
| `↑` / `↓` | Select the same position in the previous or next chain |
| `Esc` | Dismiss active overlay/dialog, or clear selection |
| `F` | Fit diagram to viewport |
| `+` / `−` | Zoom in or out |
| `0` | Reset zoom to 100% |
| `Shift`-click a domain type | Insert before the selected domain |
| Double-click a domain | Release its pinned layout coordinates |

### Single-Molecule Exports
- **Copy diagram image (PNG)**: copies the full labeled schematic (molecule name, chain labels, Fc mutation tags) to the clipboard.
- **Copy format sketch (transparent PNG)**: copies a label-free transparent PNG (2× resolution, up to 4096 px on the longer side) without text, chain headers or callouts. Click the bottom-right preview to copy. On narrow screens, expand it first. Edits update immediately and dragging updates on release; invalid input keeps the last valid sketch but disables copying.
- **FASTA (`All chains` / `Unique`)**: headers record copy count, chain numbers, template markers and molecule name; prompts before exporting if `X` placeholders or ambiguous residues (`B/Z/J/U/O/X`) remain.
- **Per-Chain Sequence PDF**: cover schematic + title, followed by full-length and per-domain sequences (light amber IMGT/Kabat CDR shading, category-colored bold mutations) plus per-domain presets, measured substitutions, internal deletions, junction edits and a final AbML bookmark.
- **Global Session (`Session → Export session`)**: saves `<name>-session.json` (default `multiab-session.json`, v3) with the active view, Editor project, Assemble design inputs and Collection batches. Import from **Session → Import session** or drop onto the canvas.
