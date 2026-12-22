# Sequences & Engineering Editing Guide

Import multi-chain sequences, inspect numbering and CDRs, apply Fc mutations and CrossMab swaps, and read the engineering review. For a step-by-step walkthrough, see [Workflow & FAQ](/guide/workflow-and-faq).

## Starting from Sequences

1. Click **Start from sequences** in the canvas toolbar, then paste chains one by one or upload a multi-chain FASTA (each record is one physical chain; uploading a file also supplies the initial molecule name).
2. Click **Annotate sequences**. Sequences go to the service on your machine (default `http://127.0.0.1:8274`). While running, the timer tracks elapsed time against the `105 s` request limit; clicking **Stop** cancels the request and returns focus to the input.
3. Review the import preview before clicking **Load into Editor**:
   - **Detected chains and domains**: domain types, 1-based inclusive coordinates, linkers `L` and unrecognized regions `X`.
   - **Warnings and items to confirm**: possible signal peptides (residues are kept verbatim, never auto-trimmed), unrecognized gaps, competing pairings, IgG2 / IgG3 outside the engineering scope, ambiguous residues (`B/Z/J/U/O/X`) and VH / VHH calls awaiting confirmation.
   - **Bonds and reference subclass**: conventional Fab, CrossMab crossed arms, hinge H–H, KiH disulfides and reference subclass (`IgG1`, `IgG1(REM)`, `IgG4`, `Cκ`, `Cλ1–3,7`).
4. Replacing existing input with an example or FASTA—or closing the dialog with unsaved edits—asks for confirmation first. Renaming a chain inside the preview keeps the current preview intact.

> [!WARNING]
> **Privacy**: by default, sequences are only sent to `127.0.0.1:8274` on your own machine. If you change the sequence service URL, make sure you trust whoever operates that endpoint.

## Sequence Drawer and Re-Annotation

<AnnotatedShot
  src="/screenshots/en/sequence-drawer.png"
  alt="Sequence drawer with per-domain IMGT CDR shading and colored CH2 mutations"
  caption="Bottom Sequences drawer: All chains / Unique, IMGT / Kabat numbering, CDR shading and colored Fc mutations"
  :pins="[
    { n: 1, x: 32, y: 62, label: 'All chains / Unique and IMGT / Kabat toggles; Download FASTA / Download PDF' },
    { n: 2, x: 48, y: 74, label: 'Per-domain VH sequence with amber IMGT CDR shading and inline Edit' },
    { n: 3, x: 48, y: 93, label: 'CH2 domain with category-colored bold mutations (LALAPG, IHH-AAA)' }
  ]"
/>

Click **Sequences** at the bottom to inspect sequences, numbering and warning-level reviews:

- **View Controls**:
  - **All chains / Unique**: toggle between every physical chain and chains deduplicated by full sequence (if identical copies have different domain boundaries, the UI and FASTA headers note it).
  - **IMGT / Kabat**: switch the variable-domain numbering scheme and amber CDR shading.
- **Change Markers**: a domain edited after loading shows a **green dot and "Modified"** on its button. Restoring the initial sequence clears the dot, and reopening a saved session keeps the same baseline; modifications already present on import do not light the dot.
- **Residue Inspection & Keyboard Navigation**:
  - Point at, click or arrow through any residue (`Tab` enters a domain sequence) to inspect its physical chain position, domain position and **EU / Kabat / IMGT** coordinates (including insertion codes such as Kabat `44A` or Cλ `107A`). Tooltip text can be selected and copied; copying template chains asks for confirmation first.
- **Inline Domain Editing & Re-Annotation**:
  - Click **Edit** on a domain to modify its residues inline (use `Ctrl/⌘ + Enter` to apply; linker `L` domains include a `(G₄S)ₙ` repeat helper).
  - After an edit, old numbering is marked `stale`; click **Retry numbering** / **Re-annotate** under **Info → Domain** to refresh just that domain.
  - Editing a `VH` / `VHH` by no more than 30% preserves its numbering baseline; larger changes ask before resetting.
  - **Disulfides follow edits**: inserting or deleting non-Cys residues shifts recorded disulfide positions automatically; a bond is dropped only when its Cys is replaced or removed.

## Fc Mutation Presets & Scope Preview

<AnnotatedShot
  src="/screenshots/en/modification-panel.png"
  alt="Modification panel showing Applied mutations with static chain tags and collapsible preset groups"
  caption="Right Modification panel: Applied mutations with static chain tags above six collapsible preset groups"
  :pins="[
    { n: 1, x: 87, y: 24, label: 'Applied mutations: static chain/role tags, info details, Revert and Swap applied chains' },
    { n: 2, x: 87, y: 84, label: 'Six collapsible preset groups (collapsed by default; Effector function expanded here)' }
  ]"
/>

The **Modification** tab organizes engineering actions into **six collapsible groups** (all groups start collapsed by default and preserve their open/closed state when you switch domains; adding or removing a preset keeps your scroll position steady). The Fc catalog covers **46 entries** alongside **dsFv** and **CrossMab**:

### 1. Disulfide
- **Fc & Hinge**: `C220S`, `KiH disulfide` (`KIH-S354C` / `KIH-Y349C`)
- **Fv & Manual Bonds**: `dsFv` (`VH H44C / VL L100C` under Kabat) and manual inter-domain disulfide controls

### 2. FcRn
- `YTE`, `LS`, `IHH-AAA` (CH2 + CH3), `QL` (`T250Q/M428L`, CH2 + CH3), `N434A`

### 3. Effector Function

| Goal | Presets |
| --- | --- |
| Attenuation (silencing) | `LALA`, `LALAPG`, `LALAPA`, `LALAGA`, `P329G`, `FALA`, `FES`, `FEA`, `DAPA`, `AEASS`, `D265A`, `N297A`, `N297Q`, `N297G`, `L235E`, `IgG4-PE`, `IgG4-PAA`, `SPLE-PG`, `PAA-PG` |
| Enhancement — activating FcγR (ADCC / ADCP) | `DE`, `DLE`, `GAALIE`, `GASDALIE`, `LPLIL` *(sequence recognition only)* |
| Enhancement — inhibitory FcγRIIb | `SELF` |
| Enhancement — CDC (Fc hexamerization) | `HEXABODY-E430G`, `HEXABODY-E345R` |

Confirm the functional effect of enhancing presets experimentally; combining them with silencing presets triggers a goal-conflict warning in the [engineering review](/science/engineering-rules).

### 4. KiH / Heterodimerization
- `KiH` (`KIH-knob` / `KIH-hole`), `cFAE` (`F405L` × `K409R` on IgG1 / IgG1(REM); `F405L-R409K` × WT on IgG4), `ZW1`, `EW-RVT`, `Charge pair (DD–KK)`, `Charge pair (ART-S3)`

### 5. CrossMab
- Structural Fab arm crossovers (**CH1–CL**, **VH–VL**, **Fab**, plus **CrossFab** when C-terminal to CH3) and reversion back to conventional Fab.

### 6. Others
- **Hinge, Purification & Terminus**: `S228P` (IgG4 hinge stabilization), `H-upper-del` (IgG1 EU 216–220 `EPKSC` deletion), `RF` (`H435R/Y436F`), `K447del`, `GKdel` (`G446del/K447del`), `IgG4-R409K`
- **Variable–Constant Junctions**: elbow/junction controls when a variable–constant seam is selected.

### Scope Preview, Guardrails & Terminal Deletions

- **Applied mutations**: each active modification appears at the top of the panel with static chain/role tags, an info button (EU/Kabat sites, literature, patent records), **Revert**, and **Swap applied chains** for heterodimeric pairs.
- **Hover preview & scope choices**: hover over a preset to preview proposed chain-by-chain residue changes (length changes show the differing interval after trimming shared prefix/suffix, with `∅` marking an empty side), then click or press `Enter` / `Space` to open scope options. Flipping preview chains adjusts the proposed assignment before applying; **Swap applied chains** edits the molecule directly.
- **Subclass filtering**: with a single reference subclass, incompatible presets stay hidden unless **Show incompatible presets** is checked; with mixed subclasses, each preset is labeled with its supported subclasses and failing targets are never skipped silently.
- **Upper-hinge protection**: `C220S` and `H-upper-del` are blocked if removing C220 would orphan a paired `CL C214`. With no domain selected, global upper-hinge actions skip protected Fab arms and list only affected chains; selecting an arm scopes the action to that arm.
- **Specific missing-residue messages**: applying a terminal deletion preset to a sequence that already lacks those residues names what is missing:
  - `K447del` → EU `K447` is absent or not verified at the end of CH3
  - `GKdel` → EU `G446/K447` are absent or not verified at the end of CH3
  - `H-upper-del` → EU `E216–C220` are absent or not verified at the start of the hinge
- **Confirmation dialogs**: overwriting non-reference residues, removing `S228P` on one side of an IgG4 hinge, or breaking an engineered KiH disulfide always asks for confirmation; `Undo` restores the previous state cleanly.

## CrossMab Swaps & Reversion

In **Modification → CrossMab**, eligible conventional or crossed arms switch in one click between **CH1–CL**, **VH–VL**, and **Fab** crossovers:
- For **IgG1 / IgG1(REM)** `CH1–CL` swaps, the upper hinge `EPKSC` (EU 216–220) transfers with `CH1` onto the short chain while the heavy chain continues from `DKTHT…`, updating `LENGTH`, disulfide endpoints and numbering automatically. **IgG4** keeps its hinge on the Fc chain because its Fab bond sits at CH1 EU `C131`.
- Reverting to a conventional Fab moves `EPKSC` back to the hinge start and restores original session evidence whenever sequences match.

## Light-Chain References & Linker Defaults

- **CL references**: κ chains use `IGKC` (`P01834`); new λ selections default to `IGLC2` (`P0DOY2`), alongside `IGLC1` (`P0CG04`), `IGLC3` (`P0DOY3`) and `IGLC7` (`A0M8Q6`). In **Assemble**, `CL` follows the adjacent `VL` (the inner `VL` in DVD-Ig, or the paired variable domain in CrossMab), relocates `C214` to the terminal κ or penultimate λ residue on replacement, and flags custom `CL` replacement with `CL_MUTATION_RESET`. Always review crossed `VL–CH1` elbows and pairing after changing light-chain type.
- **Standard linkers**: Library Fc C-terminal fusions and tandem VHH formats use `15 aa (G4S)3`; CrossMab 2+1 and DVD-Ig keep `10 aa (G4S)2`; new `scFv` modules default to `15 aa` (`VH–VL`) and `20 aa` (`VL–VH`). Existing saved projects and inter-module linkers keep their original sequences.

## VH / VHH Review & Engineering Review

- **VH / VHH review**: confirm / switch controls appear only for variable domains with uncertain classification (including alpaca HMM + V + J evidence on single-domain refresh). Identical copies can be confirmed or switched together; sequences and numbering stay intact, invalid pairings are cleaned up, and `Undo` restores `VH` without discarding the review evidence.
- **Engineering review**:
  - In the **Sequences drawer**, **Engineering review** lists **warning-level items only** (such as effector/FcRn conflicts or asymmetry, unilateral or unstabilized IgG4 `S228`, CH3 platform conflicts, bilateral `RF`, unpaired cysteines, and CrossMab pairing issues) with direct source links, and stays hidden when there are 0 warnings.
  - Informational checks (such as Protein A/L binding notes, verified `S228P` / `YTE` / `KiH disulfide`, and `dsFv` site verification) remain computed by the core engine and recorded in Collection diagnostics (`Diagnostic Codes`).
  - Every engineering note is advisory and never blocks export. See [Antibody Engineering Rules](/science/engineering-rules) for the scientific basis of each check.
