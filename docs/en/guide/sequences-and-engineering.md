# Sequences & Engineering Editing Guide

Import sequences, inspect numbering, apply Fc mutations and CrossMab swaps, and understand the engineering review. For a step-by-step example, see the [workflow](/guide/workflow-and-faq).

## Starting from Sequences

1. Click **Start from sequences** in the canvas toolbar, then paste chains one by one or upload a multi-chain FASTA (each entry is one physical chain).
2. Click **Annotate sequences**. The sequences go to the service on your own machine (default `http://127.0.0.1:8274`).
3. Check the following in the import preview, then click **Load into Editor**:
   - **Detected chains and domains**: domain types, start and end positions (1-based, inclusive), tentative linkers `L` and unrecognized regions `X`.
   - **Warnings and items to review**: for example a possible signal peptide (residues are kept, never trimmed automatically), unrecognized gaps, competing pairings, IgG2 / IgG3 outside the supported range, ambiguous residues (`B/Z/J/U/O/X`) and VH / VHH calls awaiting confirmation.
   - **Bonds and reference subclass**: conventional Fab, CrossMab crossed arms, hinge H–H, KiH disulfides and the reference subclass (`IgG1`, `IgG1(REM)`, `IgG4`, `Cκ`, `Cλ1–3,7`).

> [!WARNING]
> **Privacy**: by default, sequences are only sent to `127.0.0.1:8274` on your own machine. If you change the sequence service URL, first make sure you trust whoever runs that service.

## Sequence Drawer and Re-Annotation

<AnnotatedShot
  src="/screenshots/en/sequence-drawer.png"
  alt="Sequence drawer with CDR shading and Engineering review"
  caption="Bottom Sequences drawer: Engineering review expanded and per-domain CDR shading"
  :pins="[
    { n: 1, x: 34, y: 62, label: 'All chains / Unique and IMGT / Kabat toggles; download FASTA / PDF' },
    { n: 2, x: 27, y: 68, label: 'Engineering review: Fc effector, FcRn, Protein A/L and structural notes' },
    { n: 3, x: 50, y: 94, label: 'Per-domain sequences: amber CDR shading (scroll down to see colored CH2 / CH3 mutations)' }
  ]"
/>

Click **Sequences** at the bottom to open the drawer and inspect sequences and numbering:

- **Change markers**: a domain edited after loading gets a **green dot and "Modified"** on its button in the drawer. The dot goes away if you restore the loaded state, and reopening a saved project keeps the same baseline. Engineering marks that were already present at load do not light the dot.

- **View Controls**:
  - **All chains / Unique**: switch between every physical chain and chains deduplicated by full sequence (if copies in one group have different domain boundaries, the UI and FASTA header say so).
  - **IMGT / Kabat**: switch the variable-domain numbering scheme and the amber CDR shading.
- **Residue hover**: point at any residue to see its position in the chain and in its domain, plus its **EU / Kabat / IMGT** coordinates (with insertion codes such as Kabat `44A` or Cλ `107A`).
- **Editing one domain and re-annotating**:
  - You can edit a domain's sequence right in the drawer. After an edit the old numbering no longer applies (status `stale`); click **Re-annotate** under **Info → Domain** to refresh just that domain.
  - If an edited `VH` / `VHH` differs from the imported sequence by no more than 30%, sequence and numbering are kept; beyond that you are asked to confirm a reset.
  - **Disulfides follow the sequence**: inserting or deleting a non-Cys residue inside a domain shifts the disulfide positions accordingly; a bond is removed only when its Cys itself is replaced or deleted.

## Fc Mutation Presets & Scope Preview

The **Modification** panel on the right groups Fc presets into five categories (**44 core presets + 4 supplemental**). Preset names keep the abbreviations used in the literature.

### Disulfide

- `S228P` (IgG4 hinge stabilization), `KiH disulfide` (S354C/Y349C), `C220S`, `H-upper-del` (IgG1 EU 216–220 `EPKSC` deletion), `VH–VL disulfide` (dsFv, Kabat VH44 / VL100)

### Heterodimerization

- `KiH`, `cFAE-IgG1`, `cFAE-IgG4`, `Charge pair (DD–KK)`, `Charge pair (ART-S3)`, `ZW1`, `EW-RVT`, `IgG4-R409K`

### Effector function

| Goal | Presets |
| --- | --- |
| Reduce or abolish effector function (silencing) | `LALA`, `LALAPG`, `LALAPA`, `LALAGA`, `P329G`, `FALA`, `FES`, `FEA`, `DAPA`, `AEASS`, `D265A`, `N297A/Q/G`, `L235E`, `IgG4-PE`, `IgG4-PAA`, `SPLE-PG`, `PAA-PG` |
| Enhance ADCC / ADCP (activating FcγR) | `DE`, `DLE`, `LPLIL`, `GAALIE`, `GASDALIE` |
| Enhance inhibitory FcγRIIb | `SELF` |
| Enhance CDC (Fc hexamerization) | `HEXABODY-E430G`, `HEXABODY-E345R` |

Verify the real activity of enhancing presets in your own assay. Combining them with silencing presets triggers a goal-conflict note in the [engineering review](/science/engineering-rules).

### FcRn

- `YTE`, `LS`, `QL`, `N434A`, `IHH-AAA`

### Purification & Terminus

- `RF` (H435R/Y436F), `K447del`, `GKdel`

### Scope and Confirmation

- **Where a preset applies**:
  - A normal preset applies to the **selected domain**; symmetric presets can be applied to both chains.
  - Combinations spanning adjacent domains (such as `IgG4-PE`, `IHH-AAA`) apply only to adjacent targets on the same chain.
  - Heterodimeric pair presets (`KiH`, `DD–KK`, `cFAE`, etc.) apply per pair, and you can **Swap** the roles (knob / hole) of each pair before or after applying.
- **Preview first**: expand the preview to see residue changes chain by chain (original → new residue, with EU / Kabat coordinates). With a single reference subclass, incompatible presets are hidden; with mixed subclasses each preset is labeled with the subclasses it fits; a target that fails is never skipped silently.
- C220S and H-upper-del are blocked if they would orphan CL C214. Select the arm without CL. Confirm before overwriting non-reference residues, removing S228P on one side or breaking an engineered KiH bond. Undo restores the previous state.

## CrossMab Swaps & Reversion

In **Modification → Fab / CrossMab**, eligible conventional or crossed arms support one-click switching across **CH1–CL**, **VH–VL**, and **Fab** swaps:
- For **IgG1 / IgG1(REM)** CH1–CL swaps, the upper hinge `EPKSC` (EU 216–220) transfers with CH1 onto the short chain while the heavy chain continues from `DKTHT…`, automatically updating `LENGTH`, disulfide endpoints, and numbering refresh. **IgG4** retains its hinge on the Fc chain (Fab bond is at CH1 EU C131).
- Reversing back to a conventional Fab moves `EPKSC` back to the hinge start and restores original session evidence whenever sequences match.

## VH / VHH Review & Engineering Review

- **VH / VHH review**: confirm / switch buttons appear only for domains whose classification is uncertain. Copies with the same sequence, type and trigger can be confirmed or switched together; the sequence and numbering stay the same, and pairings that no longer apply are cleaned up.
- **Engineering review**: collects Protein A/L, asymmetric FcRn, effector conflicts (e.g., ADCC enhancement vs. silencing, HexaBody vs. low CDC), unilateral IgG4 `S228P`, and CH4 disulfide checks. Each note is either a **Warning** or **Info**, and none of them blocks anything. The basis for each rule is in [Antibody Engineering Rules](/science/engineering-rules).

## Assemble light-chain references

κ uses IGKC. New λ selections default to IGLC2. UniProt references include IGLC1 (P0CG04), IGLC2 (P0DOY2), IGLC3 (P0DOY3) and IGLC7 (A0M8Q6). Loading a project preserves existing sequences. Correct overrides that conflict with the detected type. CL follows the adjacent VL, the inner VL for DVD-Ig, or the paired variable domain for CrossMab. scFv and VHH do not create an extra CL. CL_MUTATION_RESET flags a custom CL replaced by a reference. Review the VL–CH1 elbow after a type change. See [Assemble](./batch-and-cli.md) and `packages/core/src/batch-design.test.ts`.

## Reviewing changes

Replacing input with an example or FASTA and closing with unsaved input require confirmation. Renaming a chain keeps its preview. A file supplies the initial molecule name. Stop returns focus to the input. The timer shows elapsed time against the 105 s request limit. Matching alpaca HMM, V and J evidence suggests a VH review. Keep VH or confirm VHH. Undo restores VH without discarding the evidence.

In either chain view, Tab enters a domain sequence. Use the arrow keys or click a residue to inspect its position and source. Select the tooltip text to copy it. Template chains require confirmation before copying. Use Ctrl/⌘ + Enter to apply an edit. In Modification, hover to preview, then click or use Enter or Space to open scope choices. Flipping preview chains changes the proposed assignment. Swapping applied chains edits the structure. A length change shows the differing interval after trimming the shared prefix and suffix. ∅ marks an empty side.

Library Fc C-terminal fusions and tandem VHH use a 15 aa (G4S)3 linker; CrossMab 2+1 and DVD-Ig keep (G4S)2 (10 aa). New scFv modules default to 20 aa for LH and 15 aa for HL. Saved projects and intermodule linkers retain their sequences. Assemble relocates C214 to the final κ or penultimate λ residue on CL replacement. Review crossed elbows and pairing before export. See `abml-library.test.ts` and `batch-design.test.ts`.

With no selection, upper-hinge actions list affected chains and skip protected Fab arms. Selecting an arm limits the default action to that arm. Batch replacement preserves recorded junction insertions and the target constant-domain prefix. Review ambiguous custom prefixes and bond endpoints before proceeding. See `editor-state.test.ts`, `crossmab.test.ts` and `batch-design.test.ts`.
