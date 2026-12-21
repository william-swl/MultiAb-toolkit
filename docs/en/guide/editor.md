# Editor & Workbench Guide

Get to know the layout, the Library, the Gallery, shortcuts and exports. For a complete task from start to finish, read the [workflow](/guide/workflow-and-faq) first.

## Protecting sequence drafts

Clear, load, undo and redo ask before discarding sequence drawer edits. Cancel to keep the draft. Arrow keys move domains only in the canvas and chain list. Renaming an import chain requires fresh annotation. Reset Library filters in one click or search Gallery by target, format or modification. See `verify-editor-browser.mjs` and `verify-editor-import-browser.mjs`.

## Workspace Layout

<AnnotatedShot
  src="/screenshots/en/editor-overview.png"
  alt="Annotated tour of the MultiAb Toolkit editor"
  caption="Tour of the three-pane editor"
  :pins="[
    { n: 1, x: 11, y: 26, label: 'Left: chain outline, Library / Gallery tabs and the synchronized AbML source' },
    { n: 2, x: 48, y: 42, label: 'Center: the schematic with disulfides, glycans and Fc mutation labels' },
    { n: 3, x: 87, y: 26, label: 'Right: Info (summary, antigen names) and Modification (engineering presets)' },
    { n: 4, x: 24, y: 97, label: 'Bottom: Sequences drawer (with Engineering review) and Add domains' }
  ]"
/>

The editor has a top bar, three collapsible and resizable panes, and bottom drawers (only one open at a time):

- **Top Bar**:
  - Switch between **Editor** (single molecule) and **Assemble** or **Collection**; switching keeps the editor's canvas, zoom and content.
  - Provides **Undo / Redo**, **Import session / Export session** (`<name>-session.json`, default `multiab-session.json`), and an **EN / 中文** language switch (English by default; your choice is remembered).
- **Left Pane**:
  - **Chains**: Physical chain outline with domain chips and one-click whole-chain sequence copy; below it sits the **AbML editor** with **Standard** (editable, preserves IDs & annotations) and **Mini** (read-only, sequential IDs, omits bracket annotations & inline sequences) views.
  - **Library**: 42 offline topologies and building blocks.
  - **Gallery**: 9 reference molecules with full literature/patent citations.
- **Center Canvas**:
  - Toolbar includes **Molecule name (up to 80 characters)**, **Fit to canvas (`F`)**, **Reset layout**, **Specificity display (`.a/.b` ↔ antigen names)**, **Copy diagram image**, **Copy format sketch**, and **Clear**.
  - Supports wheel/pinch zoom, dragging domains to pin coordinates (double-click to unpin), and full **Undo / Redo** layout history.
- **Right Inspector**:
  - **Info**: with nothing selected, shows the molecule summary, reference subclass, and specificity and antigen names (the `[ANTI:name]` in the source); with a domain selected, shows its type, reference subclass (read-only), IgV germline genes (`V/J` genes and species), antigen name and notes (shown when hovering the domain on the canvas).
  - **Modification**: Manages Fab / CrossMab swaps, inter-domain disulfides, and Fc mutation presets.
- **Bottom Bar & Exclusive Drawers**:
  - **Sequences**: Inspect full-length/per-domain sequences, toggle **All chains / Unique** and **IMGT / Kabat**, read **Engineering review**, and export FASTA or per-chain PDF.
  - **Add domains**: Insert domains grouped into Heavy, Light, Single-domain, and Other; select a domain on canvas and press `Delete` to remove it.
  - **Status badge (`Valid` / `Error`)** and **Help & Legend (`?`)**: Keyboard shortcuts, domain glyphs, connector legend, and mutation color key.

### Reading valency

Deselect the domain to view Summary. **Valency** counts binding sites. When all sites have specificity labels and at least two labels occur, read counts in code order. Two .a sites and one .b site give **2+1**. Swapping the labels gives **1+2**. With missing labels or only one specificity the total is shown. An inferred common light chain keeps the **Inferred valency** heading. Ambiguous pairing gives **Unresolved**. Exported site counts remain available.

Use the desktop navigation buttons or Left and Right to change workspaces. While refining a row the parent batch stays highlighted. Select its tab or Back to Batch to return, or Editor to open your independent document. Row edits stay with that batch. Pasting multiple FASTA records over entered chains opens a confirmation dialog. Cancel to keep the original text.

## AbML and Canvas Stay in Sync

The **Standard** source, **Mini** view, **Chains** outline and the canvas are linked domain by domain:
- Hovering a domain highlights it in the canvas, chain outline and AbML text at once.
- Moving the caret or selecting text across chains in the AbML highlights every overlapping domain on the canvas; clicking a domain scrolls the AbML to the matching text.
- While the source has an error, the canvas keeps the last valid schematic, and clicking the **Error** badge jumps to the offending text.

### Pasting in Mini

Mini is read-only for typing. Paste anywhere in its source box to replace the whole project and return to Standard. The selection does not limit the replacement. A valid paste loads only the supplied data, so pasting Mini text can drop existing sequences and annotations. Use **Ctrl/Cmd+Z** once to restore the project. **Ctrl/Cmd+Shift+Z** or **Ctrl+Y** redoes the change. These shortcuts also work with focus in Mini.

If the input is invalid or blank, Standard shows the pasted text and diagnostics while the canvas keeps the last valid structure. Correct the source or undo the paste. Warnings alone allow loading. In Standard, selecting part of the text still replaces just that selection.

## Canvas Legend

The docs use the same visual language as the canvas:

| Visual Element | Color Swatch | Meaning |
| --- | --- | --- |
| Antigen Specificity A / B | <span class="glyph-pill"><span class="glyph-swatch" style="background:#2563eb" /> `.a` Blue</span> <span class="glyph-pill"><span class="glyph-swatch" style="background:#ea580c" /> `.b` Orange</span> | Distinguishes antigen binding sites; toggleable to antigen names in the canvas toolbar |
| Inter-Chain Disulfide (S–S) | <span class="glyph-pill"><span class="glyph-swatch" style="background:#d97706" /> Gold Line</span> | A declared disulfide, or one supported by the residues (Fab, hinge H–H, KiH CH3, etc.) |
| Peptide Linker (`L`) | <span class="glyph-pill"><span class="glyph-swatch" style="background:#7c3aed" /> Purple Link</span> | An explicit or detected flexible or elbow linker; select it to see its length |
| N297 Glycan Glyph | <span class="glyph-pill"><span class="glyph-swatch" style="background:#059669" /> Green Glycan</span> | CH2 glycosylation site (hidden automatically for `N297A/Q/D`, `T299A` or the `!` modifier) |
| Sequence Drawer CDRs | <span class="glyph-pill"><span class="glyph-swatch" style="background:#fde68a;border:1px solid #d97706" /> Light Amber</span> | Marks CDR1 / CDR2 / CDR3 under the selected IMGT or Kabat scheme |

**Reading the diagram**

- A gold dot marks each end of a single H–CL bridge in an isolated Fab or F(ab′)₂, or a declared interchain VH–VL bridge in a dsFv. Pairing alone does not create a bond. When the gap is too narrow, a leader connects the dsFv badge to its bridge.
- Hover over a bond to read each endpoint in its own numbering system. A λ constant domain can show `CL C214 (Kabat)` alongside a heavy-chain EU coordinate. Insertion letters are preserved. An unmapped site shows its domain position.
- When a long antigen name needs an external label on both VH and VL, an unambiguous reciprocal Fab pair shares one label. Two arms with the same name retain one label each. Short names remain inside the domains.
- Hover over a domain to read its notes and additional modifications. The canvas and static exports omit side comment boxes by default.

## Library (42 Offline Topologies)

Click a card below to see and copy its AbML 1.3 code:

<TopologyShowcase />

The Library has **42 entries in 6 groups** (24 cards, some cards switch between IgG1 and IgG4). Each entry ships with its framework sequence, numbering and disulfide information, so loading one **needs no network and does not rerun annotation**.

To narrow the list, type words in the search box (every word must match a format name, group or subclass), then pick **Binding domain** (Fv only / With VHH) and **Specificities** (1–3) from the dropdowns below it. Versions that differ only by subclass share one card; switch IgG1 / IgG4 (S228P) at the bottom of the card. All conditions combine; **Reset filters** clears them. The Library dialog in Assemble uses the same filters and cards (without building blocks); each card selects at most one version, and switching the subclass swaps the selection; formats that do not match the slots of the first format are greyed out with the reason.

The table below lists every entry:

| Group | Included Formats | Notes |
| --- | --- | --- |
| **Core** | IgG1, IgG4, VHH-Fc (IgG1/IgG4) | IgG4 carries `S228P` by default; light-chain-less IgG1 chains carry `C220S` |
| **1+1 Bispecific** | KiH CrossMab (CH1–CL / Fab / VH–VL), Common-Light KiH, Fab-scFv-Fc KiH, BiTE, Tandem VHH (1+1) | Paired IgG1 and IgG4 entries; BiTE / Tandem VHH carry no constant domains |
| **2+1 Trivalent** | KiH CrossMab (2+1), scFv-KiH (2+1) | 5-chain CrossMab (2 heavy + 3 short chains, valency a:2, b:1) |
| **1+1+1 Trispecific** | Tandem VHH (1+1+1) | Three tandem nanobody domains |
| **2+2 Tetravalent** | IgG-scFv (2+2), IgG-VHH (2+2), DVD-Ig | Symmetric fusions and dual-variable-domain formats |
| **Building Blocks** | Fab, F(ab′)₂, Fc, scFv | **Appends** to the active canvas, renumbering domain IDs, pairings, and sequences without overwriting existing layout |

> [!NOTE]
> In Library variable domains the three IMGT CDRs are `X` placeholders. Replace them with real sequences in the sequence drawer, or use **Start from sequences**, before exporting. A standalone `CL` that came from the Library and has not been edited can be switched between `IGKC` (Cκ) and `IGLC2` (Cλ2) with one click in the Info panel.

## Gallery (9 Sourced Reference Molecules)

The Gallery has 9 real molecules with published sequences and primary sources, useful as references for domain recognition, CrossMab junctions, disulfides and engineering review. Loading them needs no network either:


| Molecule | Target | Format & Subclass | Key Engineering Features |
| --- | --- | --- | --- |
| **Dupilumab** | IL-4Rα | Human IgG4κ | `S228P`, N297 glycosylation, C-terminal K447 clipping |
| **Abdakibart** | IL-1β | Humanized IgG4κ | `S228P`, retains Q1 and K447 |
| **Bimekizumab** | IL-17A/F | Humanized IgG1κ | Equivalent dual-specificity Fab arms (each binds IL-17A & IL-17F) |
| **Sonelokimab** | IL-17A/F + HSA | Trivalent tandem VHH | Multi-VHH architecture with short G/S linkers |
| **Faricimab** | VEGF-A × Ang-2 | IgG1 KiH CrossMab (CH1–CL) | `EPKSC` upper-hinge transfer, `LALAPG`, `IHH-AAA`, KiH + disulfide |
| **Glofitamab** | CD20 × CD3 (2+1) | IgG1 KiH CrossMab (VH–VL) | 5 chains, 2+1 valency, 6 inter-chain disulfides |
| **Ivonescimab** | PD-1 × VEGF | IgG1-scFv (2+2) | C-terminal scFv fusion with trailing length-1 `R` linker |
| **Pumitamig** | PD-L1 × VEGF | Bispecific fusion | 578 aa fusion heavy chain reference |
| **CVL006** | VEGF × PD-L1 | Research construct (`W3256-U15T2.G6-1.uIgG1`) | Light-chain N-terminal VHH (PD-L1) + VL–CL (VEGF) |

## Shortcuts & Single-Molecule Exports

- **Keyboard Shortcuts**:
  - `F`: Fit schematic to viewport
  - `?`: Open or close **Help & Legend** (`Esc` closes it)
  - `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z`: Undo / Redo (name, AbML, annotations and manual layout)
  - `Delete` / `Backspace`: Delete the selected canvas domain
- **Single-Molecule Exports**:
  - **Copy diagram image** (PNG): includes the molecule name and Fc mutation tags, ready to copy to the clipboard.
  - **Copy format sketch** copies a transparent PNG without text. Click the bottom-right preview or use the toolbar even when the preview is collapsed. Hover or use Tab to reveal the top-left arrow. Narrow screens start collapsed. Edits update the sketch immediately and dragging updates it on release. Invalid input keeps the last valid image but disables copying. Paste with Ctrl+V or ⌘V. Images use 2× resolution up to 4096 px on the longer side. If copying fails, check clipboard permissions.
  - **FASTA** (All chains / Unique): headers include copy count, chain numbers, a template marker and the molecule name; you are asked to confirm if `X` placeholders or ambiguous residues (`B/Z/J/U/O/X`) are present.
  - **Per-Chain Sequence PDF**: Cover schematic + title, followed by full-length and per-domain sequences (light amber IMGT/Kabat CDR shading, category-colored bold mutations) plus, after each domain, the presets used, measured substitutions, internal deletions and junction edits.
  - **Session file** (`<name>-session.json`, default `multiab-session.json`): keeps the AbML, molecule name, layout, specificity display mode, sequences and numbering; import it from the top bar or drop it onto the canvas to restore.

## Choosing an orientation

Read scFv domains from N to C. Search for **HL** or **VH-VL** to put VH first, **LH** or **VL-VH** to put VL first. Combine an orientation with IgG1 or IgG4. Changing the subclass preserves the other search terms. Fab–scFv–Fc, IgG–scFv (2+1 and 2+2), BiTE and the standalone block have separate cards for each orientation. Both arms of a 2+2 use the same order. BiTE offers HL–HL and LH–LH. Each module pairs locally. Existing sessions keep their saved names.

Clear canvas asks before removing content. Delete and Backspace act in the canvas and chain list. Undo restores the deletion. Escape dismisses the active overlay before a notification or selection. Commit specificity with Enter or by leaving the field. Escape discards a draft. If a saved structure fails validation, check the recovered source before editing.
