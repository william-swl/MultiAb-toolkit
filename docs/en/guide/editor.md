# Editor & Workbench Guide

> [!TIP]
> **TL;DR**: Complete reference for the three-pane Editor layout, 34 offline Library templates, 9 sourced Gallery molecules, canvas controls, domain-level AbML sync highlighting, keyboard shortcuts, and single-molecule exports.

## Workspace Layout

<AnnotatedShot
  src="/screenshots/editor-overview.png"
  alt="Annotated three-pane tour of MultiAb Toolkit Editor"
  caption="Interactive tour of the three-pane Editor workbench"
  :pins="[
    { n: 1, x: 11, y: 26, label: 'Left Pane: Chains outline, Library / Gallery templates & synchronized AbML editor' },
    { n: 2, x: 48, y: 42, label: 'Center Canvas: Interactive SVG schematic, disulfides, glycans & Fc mutation labels' },
    { n: 3, x: 87, y: 26, label: 'Right Inspector: Info summary / antigen mapping & Modification presets' },
    { n: 4, x: 30, y: 96, label: 'Bottom Drawers: Sequences & Engineering Review drawer, Add domains palette' }
  ]"
/>

The editor consists of a shared top bar, three collapsible/resizable panes, and mutually exclusive bottom drawers:

- **Top Bar**:
  - Switch between **Editor** (single molecule) and **Batch** (table workflow); switching preserves Editor canvas zoom, pan, and state.
  - Provides **Undo / Redo**, **Import session / Export session** (`.multiab.json`), and **EN / 中文** language switcher (English by default, persisted locally).
- **Left Pane**:
  - **Chains**: Physical chain outline with domain chips and one-click whole-chain sequence copy; below it sits the **AbML editor** with **Standard** (editable, preserves IDs & annotations) and **Mini** (read-only, sequential IDs, omits bracket annotations & inline sequences) views.
  - **Library**: 34 offline topologies and building blocks.
  - **Gallery**: 9 reference molecules with full literature/patent citations.
- **Center Canvas**:
  - Toolbar includes **Molecule name (up to 80 UTF-16 code units)**, **Fit to canvas (`F`)**, **Reset layout**, **Specificity display (`.a/.b` ↔ antigen names)**, **Copy PNG image**, and **Clear**.
  - Supports wheel/pinch zoom, dragging domains to pin coordinates (double-click to unpin), and full **Undo / Redo** layout history.
- **Right Inspector**:
  - **Info**: Shows molecule summary, reference subclass, and specificity-to-antigen mapping (`[ANTI:name]`) when idle; shows domain type, read-only reference subclass, IgV germline evidence (`V/J` genes & species), antigen name, and **Notes** (displayed on canvas hover) when a domain is selected.
  - **Modification**: Manages Fab / CrossMab swaps, inter-domain disulfides, and Fc mutation presets.
- **Bottom Bar & Exclusive Drawers**:
  - **Sequences**: Inspect full-length/per-domain sequences, toggle **All chains / Unique** and **IMGT / Kabat**, read **Engineering review**, and export FASTA or per-chain PDF.
  - **Add domains**: Insert domains grouped into Heavy, Light, Single-domain, and Other; select a domain on canvas and press `Delete` to remove it.
  - **Status badge (`Valid` / `Error`)** and **Help & Legend (`?`)**: Keyboard shortcuts, domain glyphs, connector legend, and mutation color key.

## Domain-Level AbML Sync Highlighting

The **Standard** editor, **Mini** view, **Chains** outline, and **Canvas** stay tightly synchronized using exact UTF-16 offsets from `parseAbml`:
- Hovering a domain highlights it simultaneously across the canvas, chain outline, and AbML text.
- Moving the caret or selecting across chains in AbML highlights all overlapping domains on canvas; clicking a domain scrolls the expanded AbML text into view without stealing focus.
- While an error-level diagnostic exists, the canvas retains the last valid schematic and clicking **Error** jumps straight to the offending span.

## Canvas Visual Glyph & Color Legend

The documentation shares the exact visual vocabulary rendered on the canvas:

| Visual Element | Color Swatch | Meaning |
| --- | --- | --- |
| Antigen Specificity A / B | <span class="glyph-pill"><span class="glyph-swatch" style="background:#2563eb" /> `.a` Blue</span> <span class="glyph-pill"><span class="glyph-swatch" style="background:#ea580c" /> `.b` Orange</span> | Distinguishes antigen binding sites; toggleable to antigen names in the canvas toolbar |
| Inter-Chain Disulfide (S–S) | <span class="glyph-pill"><span class="glyph-swatch" style="background:#d97706" /> Gold Line</span> | Declared or residue-evidenced disulfide bridge (Fab, hinge H–H, KiH CH3, etc.) |
| Peptide Linker (`L`) | <span class="glyph-pill"><span class="glyph-swatch" style="background:#7c3aed" /> Purple Link</span> | Explicit or detected flexible/elbow linker; selectable to inspect length |
| N297 Glycan Glyph | <span class="glyph-pill"><span class="glyph-swatch" style="background:#059669" /> Green Glycan</span> | CH2 glycosylation icon (auto-hidden on `N297A/Q/D`, `T299A`, or explicit `!`) |
| Sequence Drawer CDRs | <span class="glyph-pill"><span class="glyph-swatch" style="background:#fde68a;border:1px solid #d97706" /> Light Amber</span> | Highlights CDR1 / CDR2 / CDR3 under the active IMGT or Kabat scheme |

## Library (34 Offline Topologies)

Click any topology card below to inspect and copy its verified AbML 1.3 code:

<TopologyShowcase />

The Library organizes **34 pre-annotated entries into 19 subtype cards** across 6 groups. Every snapshot is precomputed via local `POST /v1/annotate` with full AbML topology, framework ASEQ, EU/Kabat/IMGT numbering, and disulfide evidence:

| Group | Included Formats | Notes |
| --- | --- | --- |
| **Core** | IgG1, IgG4, VHH-Fc (IgG1/IgG4) | IgG4 carries `S228P` by default; light-chain-less IgG1 chains carry `C220S` |
| **1+1 Bispecific** | KiH CrossMab (CH1–CL / Fab / VH–VL), Common-Light KiH, Fab-scFv-Fc KiH, BiTE, Tandem VHH (1+1) | Paired IgG1 and IgG4 entries; BiTE / Tandem VHH carry no constant domains |
| **2+1 Trivalent** | KiH CrossMab (2+1), scFv-KiH (2+1) | 5-chain CrossMab (2 heavy + 3 short chains, valency a:2, b:1) |
| **1+1+1 Trispecific** | Tandem VHH (1+1+1) | Three tandem nanobody domains |
| **2+2 Tetravalent** | IgG-scFv (2+2), IgG-VHH (2+2), DVD-Ig | Symmetric fusions and dual-variable-domain formats |
| **Building Blocks** | Fab, F(ab′)₂, Fc, scFv | **Appends** to the active canvas, renumbering domain IDs, pairings, and sequences without overwriting existing layout |

> [!NOTE]
> Library variable domains mask the three IMGT CDRs with `X` placeholders. Replace them with real project sequences via **Sequences** or **Start from sequences** before exporting production FASTA/PDF. Standalone unmodified Library `CL` domains also support one-click `IGKC` (Cκ) ↔ `IGLC1` (Cλ1) switching in the Inspector.

## Gallery (9 Sourced Reference Molecules)

Gallery provides 9 real molecules with published mature sequences and primary sources for benchmarking recognition, CrossMab junctions, disulfides, and engineering review:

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
  - `?`: Toggle **Help & Legend** modal (`Esc` closes and restores focus)
  - `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z`: Undo / Redo (name, AbML, annotations, and pins)
  - `Delete` / `Backspace`: Delete the selected canvas domain
- **Single-Molecule Exports**:
  - **Copy diagram image (PNG)**: Includes molecule title and Fc mutation tags ready for slides.
  - **FASTA (All chains / Unique)**: Header appends `copies`, `chains`, `TEMPLATE` marker, and `molecule=<name>`; prompts confirmation if template `X` placeholders or ambiguous residues (`B/Z/J/U/O/X`) are present.
  - **Per-Chain Sequence PDF**: Cover schematic + title, followed by full-length and per-domain sequences (light amber IMGT/Kabat CDR shading, category-colored bold mutations) plus per-domain presets, observed substitutions, internal deletions, and junction edits.
  - **Session JSON v1 (`.multiab.json`)**: Preserves AbML, molecule name, pinned layout, specificity display mode, sequences, and numbering evidence for offline reload.
