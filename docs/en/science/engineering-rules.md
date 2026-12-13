# Antibody Engineering Rules & Review Logic

> [!TIP]
> **TL;DR**: Details the core scientific rules implemented across `@multiab/core` and `apps/sequence_service`: VH/VHH decision tree, variable N-terminal and linker boundary recovery, CrossMab upper-hinge transfer and disulfide evidence, the 44+4 Fc preset catalog and conflict matrix, and all non-blocking engineering review checks.

> [!IMPORTANT]
> **Scientific Scope**: Disulfides, glycans, and mutation markers on schematics represent input declarations or sequence/reference inferences. Actual bonding, glycoform occupancy, binding affinity, ADCC/CDC, and chromatography behavior require experimental verification. Clinical examples and patent IDs in preset detail cards are literature traceability pointers only and **do not constitute FTO legal advice**.

## 1. VH / VHH Classification Decision Tree

<ScienceDiagram name="vh-vhh-tree" />

For high-confidence, complete `VH` candidates lacking a resolved `VL` partner, the recognizer combines HMM hits, IMGT hallmark residues (`42 F/Y`, `49 E/Q`, `50 R/C`, `52 G/F/L/S`, `118 R`), and chain topology (resolved conventional `VH–VL` pairs are preserved):

| Tier | Trigger Condition | Outcome | Human Review Required |
| --- | --- | --- | --- |
| **Definite VHH** | VHH HMM profile hit, or strict IMGT hallmark evidence (≥3 of the four FR2 positions 42/49/50/52) | `VHH` | No (retains detection confidence) |
| **Alpaca Germline Support** | Not adjacent to `CH1`/`CL` and context-eligible; both `hmm_species` and `v_species` are `alpaca` on full-chain import (single-domain editor refresh requires HMM, V, and J all `alpaca` to clear review automatically) | `VHH` | Depends on trigger path |
| **`contextual`** | Standalone or single-domain fusion where all 4 FR2 sites lack insertion codes and both `42` and `50` match (e.g., NbALFA PDB `6I2G`: `Y42/R49/R50/M52/W118`), or non-inserted IMGT `118` is `R` (e.g., Ozoralizumab) | `VHH` (tentative) | **Yes** (`classification_review`) |
| **`topology`** | Weak/absent hallmarks, tethered via a recognized 3–40 aa linker to Fab/Fc, or placed directly N-terminal to an Fc hinge | `VHH` (tentative) | **Yes** |
| **`constant_junction`** | Within ≤3 aa of adjacent `CH1` or `CL` while meeting strict/relaxed IMGT criteria or alpaca HMM+V | Keep `VH` | **Yes** |

## 2. Variable N-Terminal & Standard Linker Boundary Recovery

1. **N-Terminal Envelope Recovery**: For high-confidence (`E-value ≤ 1e-8`, model coverage `≥ 0.8`), non-split `VH`, `VL`, and `VHH` domains, up to `1–3` skipped N-terminal model residues within `max(upstream end, HMM envelope start)` are recovered into `domain_sequences` (`ASEQ`) while preserving original alignment coordinates in `junction_adjustment`.
2. **Standard Linker Protection**: Exact matches to bundled standard linkers (G/S or GKPGS repeats, EAAAK repeats, single G3–5S, Whitlow 218, Bird, and DVD linkers) take precedence so terminal linker residues (e.g., trailing `S` before `IQLTQ`/`QVLTQ`) are not absorbed into the downstream variable domain.
3. **CH3 Tail & Trailing scFv Linker Protection**: Reference-supported CH3 tails (`SLSPGK`/`SLSLGK`) are protected before downstream linkers, and a single-residue trailing linker after a terminal scFv (such as `R` at position 719 in Ivonescimab) is kept as an independent length-1 `L` without distorting module count or layout.

## 3. CrossMab Boundaries, Upper-Hinge Transfer & Disulfides

### Conventional Fab Disulfides: IgG1 vs. IgG4
- **Human IgG1 / IgG1(REM)**: Heavy-light Fab disulfide links **heavy upper-hinge `EU C220` (`EPKSC`)** to **light `C214`** (`…FNRGEC` on Cκ, or penultimate `…APTECS` / `…VAPAECS` on Cλ).
- **Human IgG4**: Upper hinge `EU 220` is Gly; heavy-light Fab disulfide links **CH1 `EU C131`** to **light `C214`**. Both subclasses carry **2 canonical H–H hinge bridges** (`S228P` stabilizes hinge conformation and suppresses Fab-arm exchange without adding a third disulfide).

### Faricimab Ang-2 Crossed Arm (CH1–CL) Evidence

<ScienceDiagram name="crossmab-hinge" />

From `WO2025128706A1` (SEQ ID NO 1 & 3), the 5-residue IgG1 upper hinge `EPKSC` transfers intact with `CH1` onto the short chain rather than splitting the hinge by length:

| Crossed Arm Chain (N→C) | Variable → Constant Seam | Constant C-Terminus | Intra-Arm S–S Endpoint |
| --- | --- | --- | --- |
| **Long `ANG2-HC`** (463 aa) | `…VTVSS│ASVAAP…` (VH 1–129 → κ CL 130) | `…FNRGEC│DKTHTCPPC…` (237+ core hinge → Fc) | Terminal κ CL Cys (chain **236**) |
| **Short `ANG2-LC`** (213 aa) | `…LTVL│SS│ASTKGPS…` (VL 1–108, elbow `SS` 109–110, CH1 111+) | `…DKKV│EPKSC` (CH1 → 208, transferred upper hinge **209–213**) | Terminal Cys (chain **213** = **EU C220**) |

- **Elbow Short-Linker Rule**: On `VL–CH1` crossed arms, VL ends at FR4 (e.g., IMGT 127 K/L) and 1–2 intervening Gly/Ser residues become an explicit `L` domain (`ASTKGPSVFPLA` starts CH1 at EU 118; `STKGPSVFPLA` marks an A118 substitution and starts CH1 at EU 119).
- **IgG4 CrossMab**: The hinge stays on the Fc long chain (`ESKYG…`) with no `EPKSC` transfer (consistent with `US20220227876A1` anti-RANK crossed arm).
- **Deduplicated Reporting**: When an `H` gap matches a verified CrossMab upper-hinge transfer, the Sequence Drawer and PDF summarize the transfer once instead of listing EU 216–220 as five independent deletions.

### Unpaired Upper-Hinge Cysteine (`C220S` & `H-upper-del`)
Light-chain-less IgG1 chains (`VHH-Fc`, `Fc`, scFv arm of `Fab-scFv-Fc`) would expose an unpaired `C220`. MultiAb provides two `IgG1 / IgG1(REM)`-only presets: `C220S` (cf. Envafolimab `EPKSSDKTHTCPPCPA`, Zanidatamab chain B) and `H-upper-del` (removes EU 216–220 `EPKSC`). Applying either to a Fab-bonded IgG1 chain prompts confirmation and cleans up stale `H–CL` bond records.

## 4. Fc Preset Catalog, Heterodimerization & Conflict Matrix

Built around **44 catalog presets + 4 supplemental presets** (`apps/web/src/fc-preset-catalog.json` and `packages/core/src/fc-preset-rules.ts`), every rule validates against bound EU coordinates and reference backgrounds:

### Heterodimerization Families
- **Knobs-into-Holes (KiH)**: Knob `T366W` (optional `S354C`) paired with Hole `T366S/L368A/Y407V` (optional `Y349C`). Import also recognizes reversed engineered disulfides (`Y349C` knob / `S354C` hole) and `S354C/Y349C` paired with `DD–KK`, `ART-S3`, `ZW1`, or `EW-RVT`.
- **Explicit Background-Typed Charge Pairs**: Because EU 356 is `D356` in G1m1 vs. `E356` in nG1m1/IgG4, and EU 409 is `K409` in IgG1 vs. `R409` in IgG4, `DD–KK` splits explicitly into `DDKK-pos-D/E` and `DDKK-neg-K/R`, and `ART-S3` into `ARTS3-pos-D/E` and `ARTS3-neg`—eliminating ambiguous `D/E356K` labels. Full `DD–KK` signatures supersede same-sign `ART-S3` subsets.
- **cFAE**: `cFAE-IgG1` (`F405L` / `K409R`) and `cFAE-IgG4` (writes `F405L+R409K` on the selected chain while requiring partner `F405/R409`, without auto-inserting `S228P`).
- **Additional Platforms**: `ZW1` and `EW-RVT` drive automatic Fc pairing only when complete complementary roles match (unilateral hits emit `fc_pairing` review warnings).

### Engineering Review Rules (Inform Without Blocking)

| Review Topic | Trigger & Scientific Basis |
| --- | --- |
| **Same-Chain EU 435 Exclusion** | `RF` (`H435R/Y436F`) and `IHH-AAA` (CH3 `H435A`) conflict at EU 435 on the same chain; direct edits are blocked, and imports combining `RF` with CH2 `I253A/H310A` preserve observed residues while flagging an incomplete combination. |
| **Protein A & Protein L Inference** | Bilateral `RF` predicts loss of Fc-mediated Protein A binding; unilateral `RF` shows partner `H435/Y436`. ANARCI germline calls flag **`IGHV3` VH/VHH** (potential variable-domain Protein A binding, ligand-dependent) and **`IGKV1/3/4`** (expected Protein L binding; `IGKV2` and `IGLV` excluded). `IgG3` is excluded from Protein A inference. |
| **FcRn Synergy & Asymmetry** | Explains `YTE`, `LS`, `QL`, `N434A`, `LPLIL` (half-life extension) and `IHH-AAA` (reduction) only when complete EU signatures verify. Mismatched FcRn designs across paired Fc chains trigger `FCRN-ASYMMETRIC`; co-occurring `RF` + `N434S/A` or `YTE/LS` + `IHH` raise review warnings. |
| **Effector Goal Conflicts** | `MOD:ENHANCEADCC` or `DE`/`DLE`/`SDIE`/`GAALIE`/`GASDALIE` co-occurring with silencing features (`LALA`, `LALAPG`, `TM`, `PVA-ΔG236`, `LALAGA`, `D265A`, `G236R/L328R`, `IgG1σ`, `L235E`, `P329A/S/R`, non-Asn `N297`, `S298P`, non-Ser/Thr `T299`, or IgG4 Fc) reports an effector conflict. `S267E/L328F` (`SELF`) with silencing reports `SELF-EFFECTOR-CONFLICT`. |
| **HexaBody & C1q/CDC Conflict** | `E430G` or `E345R` combined with C1q-reducing sites (`K322A`, `P329G`, or IgG1 `P331S`—noting IgG4 natively carries `S331`) or IgG4 triggers `HEXABODY-CDC-CONFLICT`. |
| **N297 Glycan Glyph Logic** | Reads the verified EU 297 triplet (`N-X-S/T`, excluding `X=P` such as `NPT`, retaining `NGTP`): WT renders 1 glycan, whereas `N297A/D/Q` and `T299A` automatically suppress it to 0; explicit `!` always hides the glycan. |
| **dsFv / ds-scFv Sites** | Checks uniquely paired bidirectional `VH/VL` domains for exact Kabat coordinates (`44/100` or `105/43`; `44A` or IMGT `44` cannot substitute) and reports observed residues and proposed bond state. |
| **IgG4 Hinge & Terminus** | Flags unilateral `S228P` across paired IgG4 hinges; suggests evaluating `R409K` on KiH/ART-S3 IgG4 CH3; distinguishes terminal `K447`, internal fusion `K447`, observed absence, and recorded deletions (`K447del` / `GKdel`). |
