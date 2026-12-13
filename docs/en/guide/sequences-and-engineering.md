# Sequences & Engineering Editing Guide

> [!TIP]
> **TL;DR**: Covers multi-chain FASTA import, the Sequence Drawer and single-domain re-annotation, Fc mutation presets and target-scope preview, CrossMab swaps/reversion, VH/VHH review, and non-blocking engineering review notices.

## Starting from Sequences

1. Open **Start from sequences** in the left pane to paste chains individually or upload a multi-chain FASTA (each entry represents one physical chain copy).
2. Click **Annotate sequences** to post to the local service (`http://127.0.0.1:8274/v1/annotate`).
3. Inspect the preview before clicking **Load into Editor**:
   - **Detected chains & domains**: Domain types, 1-based inclusive coordinates, tentative linkers `L`, and unrecognized regions `X`.
   - **Structured `warnings` & `pending` items**: Putative signal peptides (`signal_peptide`—raw residues are preserved without auto-clipping), unrecognized gaps, competing pairings, IgG2/IgG3 out-of-scope notices, ambiguous residues (`B/Z/J/U/O/X`), and pending VH/VHH classification reviews.
   - **Bonding & subclass evidence**: Conventional Fab, CrossMab arms, hinge H–H, KiH disulfides, and matched reference subclasses (`IgG1`, `IgG1(REM)`, `IgG4`, `Cκ`, `Cλ1–3,7`).

> [!WARNING]
> **Data Privacy**: By default, sequences are processed strictly on `127.0.0.1:8274`. If you point the client to a custom annotation URL, verify the security posture of that endpoint first.

## Sequence Drawer & Re-Annotation

<AnnotatedShot
  src="/screenshots/sequence-drawer.png"
  alt="Sequence Drawer with CDR highlights and Engineering Review"
  caption="Bottom Sequences drawer: light-amber CDR shading, category-colored mutations & Engineering Review"
  :pins="[
    { n: 1, x: 34, y: 62, label: 'All chains / Unique & IMGT / Kabat toggles plus one-click FASTA / PDF download' },
    { n: 2, x: 27, y: 68, label: 'Engineering review: Fc effector, FcRn, Protein A/L & structural notices' },
    { n: 3, x: 56, y: 78, label: 'Per-domain sequences: amber CDR highlights & category-colored bold mutations' }
  ]"
/>

Open the bottom **Sequences** drawer to inspect sequences and numbering:

- **View Controls**:
  - **All chains / Unique**: Toggle between every physical chain and sequence-deduplicated unique chains (any boundary differences within a Unique group are flagged in the UI and FASTA header).
  - **IMGT / Kabat**: Switch variable-domain numbering and light-amber CDR highlights while reusing cached constant-domain projections.
- **Residue Hover**: Hover any residue to view physical chain position, domain position, and reference **EU / Kabat / IMGT** coordinate (preserving insertion codes such as Kabat `44A` or Cλ `107A`).
- **Single-Domain Edit & Re-Annotate**:
  - Editing a domain's ASEQ invalidates its SHA-256 fingerprint (`stale`). Click **Re-annotate** in **Info → Domain** to refresh that single domain (`format: "domain"`) with its required chain context.
  - Edits to `VH`/`VHH` within 30% sequence divergence retain existing sequence/numbering metadata; larger edits prompt confirmation before reset.
  - **Disulfide Shift Tracking**: Inserting or deleting non-Cys residues shifts disulfide endpoints via prefix/suffix matching; bonds are removed only when a bonded Cys itself is mutated or deleted.

## Fc Mutation Presets & Scope Preview

**Inspector → Modification** organizes **44 catalog presets + 4 supplemental presets** into five engineering categories:

- **Disulfide**: `S228P` (IgG4 hinge stabilization), `KiH disulfide` (S354C/Y349C), `C220S`, `H-upper-del` (IgG1 EU 216–220 `EPKSC` deletion), `VH–VL disulfide` (dsFv, Kabat 44/100 or 105/43)
- **Heterodimerization**: `KiH`, `cFAE-IgG1`, `cFAE-IgG4`, `Charge pair (DD–KK)`, `Charge pair (ART-S3)`, `ZW1`, `EW-RVT`, `IgG4-R409K`
- **Effector**: `LALA`, `LALAPG`, `P329G`, `FALA`, `FES`, `FEA`, `DAPA`, `LALAPA`, `LALAGA`, `AEASS`, `D265A`, `N297A/Q/G`, `L235E`, `IgG4-PE`, `IgG4-PAA`, `SPLE-PG`, `PAA-PG`, `DE`, `DLE`, `GAALIE`, `GASDALIE`, `SELF`, `HEXABODY-E430G`, `HEXABODY-E345R`
- **FcRn**: `YTE`, `LS`, `QL`, `N434A`, `IHH-AAA`, `LPLIL`
- **Purification & Terminus**: `RF` (H435R/Y436F), `K447del`, `GKdel`

### Precise Scope & Guardrail Confirmations
- **Target Semantics**:
  - Single-domain presets apply to the selected domain (symmetric presets offer both chains when editable); multi-domain combinations (`IgG4-PE`, `IHH-AAA`) target adjacent domains on the same chain; heterodimeric pair presets (`KiH`, `DD–KK`, `cFAE`, etc.) apply per pair with per-pair role **Swap** before or after application.
  - **Atomic Preview**: Expand the mutation preview to see exact chain-by-chain residue changes (EU/Kabat coordinates) prior to applying. Incompatible presets are hidden for homogeneous subclasses and labeled/disabled for mixed subclasses; failed targets are never silently skipped.
  - **Non-Blocking Confirmations**: Applying `C220S` / `H-upper-del` on a Fab-bonded IgG1 chain, overwriting a non-reference starting residue (tracked permanently as `PRESET-NON-WT`), removing `S228P` on one side, or breaking an engineered KiH bond requests confirmation and remains fully reversible via a single `Undo`.

## CrossMab Swaps & Reversion

In **Modification → Fab / CrossMab**, eligible conventional or crossed arms support one-click switching across **CH1–CL**, **VH–VL**, and **Fab** swaps:
- For **IgG1 / IgG1(REM)** CH1–CL swaps, the upper hinge `EPKSC` (EU 216–220) transfers with CH1 onto the short chain while the heavy chain continues from `DKTHT…`, automatically updating `LENGTH`, disulfide endpoints, and numbering refresh. **IgG4** retains its hinge on the Fc chain (Fab bond is at CH1 EU C131).
- Reversing back to a conventional Fab moves `EPKSC` back to the hinge start and restores original session evidence whenever sequences match.

## VH / VHH Review & Engineering Review

- **VH / VHH Review**: Shown only for uncertain calls (`contextual`, `topology`, `constant_junction`). Copies sharing identical sequence, type, and rule can be confirmed or toggled together while keeping ASEQ and Kabat/IMGT numbering intact.
- **Engineering Review**: Consolidates Protein A/L, asymmetric FcRn, effector conflicts (e.g., ADCC enhancement vs. silencing, HexaBody vs. low CDC), unilateral IgG4 `S228P`, and CH4 disulfide checks. Every rule distinguishes `Warning` vs. `Info` and informs without blocking. See [Antibody Engineering Rules](/science/engineering-rules) for full scientific criteria.
