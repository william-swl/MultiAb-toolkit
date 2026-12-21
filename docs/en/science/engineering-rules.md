# Antibody Engineering Rules & Review Logic

This page is organized around the practical problems antibody engineers run into. Each topic first explains **why it goes wrong**, then **what the workbench does**, then compares against a **real molecule**. For how to operate these features, see [Sequences & Engineering](/guide/sequences-and-engineering); for where the references come from and how numbering is bound, see [References & Numbering](/science/references-and-numbering).

> [!IMPORTANT]
> **Scientific Scope**: Disulfides, glycans, and mutation markers on schematics represent input declarations or sequence/reference inferences. Actual bonding, glycoform occupancy, binding affinity, ADCC/CDC, and chromatography behavior require experimental verification. Clinical examples and patent IDs in preset details are literature traceability pointers only and **do not constitute FTO legal advice**.

**Find your problem**

| Your problem | Section |
| --- | --- |
| Position along the chain, EU numbering, changing 1–2 residues at a junction | [1](#position-and-junction) |
| IgG1 / IgG4 Fab bonds, CrossMab, free C220, F(ab′)₂ | [2](#disulfides-and-crossmab) |
| KiH, charge pairs and cFAE pairing and mispairing | [3](#heterodimerization) |
| dsFv disulfides | [4](#dsfv) |
| Protein A / L, FcRn, ADCC / CDC, C-terminal K447 | [5](#joint-review) |
| VH or VHH, variable-domain boundaries cut in the wrong place | [6](#vh-vhh) |
| Preset sources, clinical examples and patent records | [7](#catalog-evidence) |

## 1. A Chain Position Is Not a Reference Number: Positions, Numbering and Junction Edits {#position-and-junction}

**Why it goes wrong**
The same cysteine can be residue 213 of a fusion chain and EU C220. A different signal peptide, a longer CDR or a fusion prefix all change the physical position while the reference number stays put. Mixing the two misplaces mutations, disulfides and CDR highlights.

**What the workbench does**

- Physical chain position, in-domain position and EU / Kabat / IMGT reference numbers are stored and shown separately; see [References & Numbering](/science/references-and-numbering) for the definitions.
- After a sequence edit, whether the old numbering still applies is decided by the four states described on the same page.
- **Variable–constant (V–C) junction edits.** Real constructs often change 1–2 residues at the `VL–CL`, `VH–CH1` or CrossMab `VL–CH1` junction, for example whether CH1 starts with `ASTKGPS` or `STKGPS`. With a junction selected, **Modification → Other → Variable–constant junction** offers:
  - **Replace at start of constant domain**;
  - **Insert before constant domain**;
  - **Delete from start of constant domain**.

  Each operation takes 1–2 standard amino acids. It needs an adjacent, unsplit VH / VL and CH1 / CL, a resolvable constant-domain baseline and no conflicting sequence evidence; otherwise the boundary is not editable and the reason is shown.
- After an edit, the reference cysteines in the constant domain stay on their own EU numbering rows (their physical positions move), and the disulfide endpoints of Fab and CrossMab arms are recomputed automatically. **Reset** returns to the pre-edit sequence.
- Inserting an unpaired Cys or a Pro raises a warning: the former may form unintended disulfides, the latter may change elbow flexibility.

**Real molecule**
The Faricimab Ang-2 short chain: the upper hinge `EPKSC` is transferred to the chain end, and the terminal cysteine sits at physical position **C213**, which is **EU C220** (next section).

> Basis and tests: `packages/core/src/junction-sequence.test.ts` (insert / replace / delete, reopening a project, restore, disulfide endpoint recomputation).

## 2. Disulfides and CrossMab: How IgG1, IgG4 and F(ab′)₂ Really Differ {#disulfides-and-crossmab}

**Why it goes wrong**
Subclasses place the Fab bond differently, and a CrossMab swaps CH1 and CL on top of that. Inferring bonds by "cut at half the length" or by copying the IgG1 positions connects the wrong cysteines or reports hinge residues as missing.

**What the workbench does**

### Fab bonds for IgG1, IgG4 and light chains

| Heavy chain | Fab bond on the heavy chain |
| --- | --- |
| **Human IgG1 / IgG1(REM)** | Upper hinge `EU C220` (`EPKSC`) |
| **Human IgG4** | `CH1 EU C131` (upper hinge `EU 220` is Gly) |

The light-chain side does not depend on the heavy-chain subclass, only on the light-chain type, and the bonded site is always `C214`: in **Cκ** `C214` is the terminal residue (`…FNRGEC`); in **Cλ1–3,7** it is the penultimate residue (`…VAPTECS` / `…VAPAECS`, followed by `S215`).

Both subclasses carry **2 canonical H–H hinge bridges** by default. IgG4 `S228P` stabilizes the hinge conformation and does **not** add a third disulfide.

### CrossMab upper-hinge transfer (Faricimab Ang-2 arm)

<ScienceDiagram name="crossmab-hinge" />

In the Faricimab Ang-2 arm of public patent `WO2025128706A1` (SEQ ID NO 1 & 3), the upper hinge `EPKSC` (5 aa) is not "cut at half the length"; it moves as a whole with `CH1` onto the short chain:

| Crossed-arm chain (N→C) | V → constant seam | Where the constant-domain tail goes | In-arm interchain S–S endpoint |
| --- | --- | --- | --- |
| **Long chain `ANG2-HC`** (463 aa) | `…VTVSS│ASVAAP…` (VH 1–129 joined to κ CL 130) | `…FNRGEC│DKTHTCPPC…` (from 237, remaining core hinge into Fc) | κ CL terminal Cys (chain position **236**) |
| **Short chain `ANG2-LC`** (213 aa) | `…LTVL│SS│ASTKGPS…` (VL 1–108, short elbow linker `SS` 109–110, CH1 from 111) | `…DKKV│EPKSC` (CH1 to 208, transferred upper hinge **209–213**, chain ends) | Terminal Cys of the transferred segment (chain position **213** = **EU C220**) |

- **Short elbow linker rule**: in a `VL–CH1` crossed arm, VL ends at the FR4 end (for example K/L at IMGT 127), and 1–2 Gly/Ser residues at the seam are listed as `L`. A following `ASTKGPSVFPLA` is recorded as an insertion (CH1 numbered from EU 118); a following `STKGPSVFPLA` is recorded as a replacement of A118 (CH1 numbered from EU 119).
- **IgG4 CrossMab**: the hinge stays on the Fc long chain (`ESKYG…`), so `EPKSC` does not move (for example the `US20220227876A1` anti-RANK crossed arm, whose short chain ends at CH1 `…DKKV`).
- **De-duplicated display in the drawer**: when a local gap in `H` matches a verified CrossMab upper-hinge transfer record, the sequence drawer and PDF explain it once as an "upper-hinge transfer" instead of reporting `EU 216–220` as five separate deletions.

### Arms without a light chain: free C220 and Fab bond sync

An IgG1 chain with no light-chain partner (the scFv arm of a `VHH-Fc`, `Fc` or `Fab-scFv-Fc`) may have an unpaired `C220` if it keeps `EPKSC`. The workbench offers two presets, only for `IgG1 / IgG1(REM)`:

- `C220S`: replaces `EU C220` with Ser (as in Envafolimab `EPKSSDKTHTCPPCPA` and Zanidatamab chain B).
- `H-upper-del`: deletes `EU 216–220` (`EPKSC`). If the supplied hinge already lacks these residues, or the numbering cannot verify them, the edit is refused with “EU E216–C220 are absent or not verified at the start of the supplied hinge sequence”.

The workbench blocks edits that would orphan CL C214 by removing its Fab bond (`UNPAIRED-CL-C214`). Select the arm without CL separately. Removing a historical edit restores the bond only with a valid record and endpoints.

### Molecules without an Fc: F(ab′)₂ hinge disulfides

For an F(ab′)₂ made of 4 chains (2 × `VH–CH1–hinge` plus 2 × `VL–CL`) with no CH2 / CH3, the disulfides between the two heavy-chain hinges are also inferred: one **predicted** H–H bond at each of **EU C226** and **C229**, with the source shown as `Paired F(ab′)₂ hinges`. New templates end at EU G236. Only terminal hinges without downstream CH2 qualify for the extended 24 aa check.

They are given only when all of these hold: both arms share one reference subclass (IgG1 or IgG4), the Fab pairing is unique and both cysteines are present. A mixed subclass, a missing C226 / C229 or an unrecognized terminal segment only produces a review note; nothing is guessed.

**Real molecules**
Faricimab (IgG1 KiH CrossMab, CH1–CL), the `US20220227876A1` anti-RANK crossed arm (IgG4), Envafolimab (VHH-Fc + `C220S`).

> Basis and tests: `packages/core/src/fc-engineering.test.ts` (upper-hinge presets and Fab bond sync, restore on removal), `apps/sequence_service/test_api.py` (F(ab′)₂ hinge disulfides and review notes), `apps/sequence_service/test_eu_numbering.py` (`C220S` / `H-upper-del` recognition).

## 3. Heterodimerization Platforms and Hidden Mispairing Traps {#heterodimerization}

**Why it goes wrong**
A KiH engineered disulfide is a single Cys pair; put it on the wrong chains or miss one side and the Fc no longer pairs reliably. Charge pairs depend on the background residue, and the native residue at a given EU site differs between allotypes and subclasses, so writing a mutation from a single assumed start letter can mistake a native difference for a mutation or miss a pairing.

**What the workbench does**

- **Knobs-into-Holes (KiH)**: Knob `T366W` (optional `S354C`) paired with Hole `T366S/L368A/Y407V` (optional `Y349C`). Import also recognizes the **reversed** engineered disulfide (`Y349C` on the knob, `S354C` on the hole) and `S354C/Y349C` combined with `DD–KK`, `ART-S3`, `ZW1` or `EW-RVT`.
- **KiH disulfide review**: only runs when you selected that design. `S354C` and `Y349C` must resolve uniquely to **two different chains** that carry complementary KiH or charge designs. If one side lacks the Cys, or both land on the same chain, you get "no uniquely resolved pair"; when a unique pair is found the note names the forward or reverse design and says connectivity is unconfirmed unless residue evidence supports it.
- **Charge pairs are typed by background**: EU 356 is `D356` in G1m1 and `E356` in nG1m1 / IgG4; EU 409 is `K409` in IgG1 and `R409` in IgG4. So `DD–KK` is split into `DDKK-pos-D/E` and `DDKK-neg-K/R`, and `ART-S3` into `ARTS3-pos-D/E` and `ARTS3-neg`, replacing the ambiguous `D/E356K` notation. A full `DD–KK` signature supersedes a same-sign `ART-S3` subset.
- **cFAE (controlled Fab-arm exchange)**: `cFAE-IgG1` is `F405L` / `K409R`; `cFAE-IgG4` writes `F405L+R409K` on the chosen side while the **partner must keep the reference `F405 / R409`**, and the workbench never inserts `S228P` automatically. In a KiH / ART-S3 IgG4 CH3, a remaining `R409` suggests evaluating `R409K`.
- **A CrossMab Fc must pair heterodimerically**: crossing both Fab arms triggers `CROSSMAB-SYMMETRY`; a crossed arm with no complementary heterodimerization design on the Fc triggers `CROSSMAB-FC-PAIRING`. Complementary means: IgG1 `F405L` on one side and `K409R` on the other; IgG4 `F405L+R409K` on one side and wild type on the other. Wild type on both sides, the double mutant on both sides, or mixing IgG1 and IgG4 roles all raise the note.
- **Other platforms**: `ZW1` and `EW-RVT` drive automatic Fc pairing only when the full complementary roles match; a one-sided hit raises an `fc_pairing` review note.

**Real molecule**
Faricimab (Gallery): KiH with an engineered disulfide (`S354C` / `Y349C`) and an Fc carrying `LALAPG` and `IHH-AAA`, a typical case of a CrossMab Fc that has to pair heterodimerically.

> Basis and tests: `packages/core/src/engineering-review.test.ts` (KiH disulfide review, cFAE complementary roles, ZW1 with `S354C/Y349C`), `packages/core/src/fc-sequence.test.ts` and `apps/sequence_service/test_eu_numbering.py` (charge-pair typing).

## 4. dsFv: Disulfide Design for a Stabilized Fv {#dsfv}

**Why it goes wrong**
A dsFv (or ds-scFv) relies on an engineered Cys pair between VH and VL that must sit at exact Kabat positions. An insertion code (such as `44A`) or a different scheme (IMGT `44`) makes "position 44" point at a different residue.

**What the workbench does**

- **Recognition on sequence import**: the backend recognizes two pairs, VH44–VL100 and VH105–VL43, and records them as "predicted" evidence; inside an scFv the bond is intrachain, with separate chains it is interchain.
- **The web presets and review manage only the VH44 / VL100 pair**: the presets are `VH H44C (Kabat)` and `VL L100C (Kabat)`.
- **Exact Kabat sites only**: editing is allowed only when the sequence has verified Kabat numbering. Stale or missing numbering, insertion-code sites, or IMGT-only numbering are rejected, and no half-finished edit is left behind.
- **The review covers a uniquely paired VH / VL only**: it reports the residues actually found at the sites and the proposed bond state.
- **Restoring the framework residue on removal**:
  - For an edit applied by the workbench, removal returns to the residue of the selected reference framework; an applied VL framework edit is remapped when you switch between κ and λ.
  - If the imported sequence **already contained the Cys**, the workbench does not know what the original residue was, so on removal you **choose a restoration residue from a short list**: `G / A / E / R / S` for VH, `Q / P / G` for a κ VL and `G / T / S` for a λ VL.

> Basis and tests: `packages/core/src/fr-sequence.test.ts` (exact Kabat sites, rejection of stale / insertion-code / IMGT-only evidence, restoring imported Cys, κ ↔ λ switching), `packages/core/src/engineering-review.test.ts` (dsFv site review), `apps/sequence_service/test_recognize.py` (recognition of both pairs).

## 5. Joint Review of Effector Function, Purification, Half-Life and C-Terminal Processing {#joint-review}

**Why it goes wrong**
One Fc mutation often affects several things at once: the same site matters for Protein A purification and for FcRn half-life; a design meant to enhance ADCC may carry a silencing mutation; and whether C-terminal `K447` can be clipped depends on whether it is the end of the chain. These links are hard to see from the sequence alone.

**What the workbench does**
Every review rule is advisory: it informs and never blocks, and is classed as a **Warning** or **Info**.

### Same-chain EU 435 exclusion
`RF` (`H435R/Y436F`) and `IHH-AAA` (CH3 `H435A`) both claim EU 435 on the same chain, so direct edits are blocked. When an import combines `RF` with CH2 `I253A/H310A`, the measured residues are kept and the combination is flagged as incomplete.

### Protein A and Protein L binding
- Bilateral `RF` predicts loss of Fc-mediated Protein A binding; unilateral `RF` shows the partner's `H435/Y436`.
- ANARCI germline calls matter too: an `IGHV3` VH / VHH may contribute its own variable-domain Protein A binding (depending on the ligand).
- `IGKV1 / 3 / 4` light chains are expected to bind Protein L; `IGKV2` and `IGLV` are not.
- `IgG3` is excluded from Protein A inference.

### FcRn
- `YTE`, `LS`, `QL`, `N434A` (half-life extension) and `IHH-AAA` (reduction) are explained only when the full EU signature is confirmed.
- Different FcRn designs on the two chains of a paired Fc trigger `FCRN-ASYMMETRIC`.
- `RF` together with `N434S/A` on one chain, or `YTE` / `LS` together with `IHH`, raises a review warning.

### Effector-function goal conflicts

LPLIL (F243L/R292P/Y300L/V305I/P396L) — FcγR / ADCC.
- An **enhancing** feature (`MOD:ENHANCEADCC`, or `DE`, `DLE`, `SDIE`, `GAALIE`, `GASDALIE`, `LPLIL`) together with any **silencing** feature reports a conflict.
- Silencing features: `LALA`, `LALAPG`, `TM`, `PVA-ΔG236`, `LALAGA`, `D265A`, `G236R/L328R`, `IgG1σ`, `L235E`, `P329A/S/R`, a non-Asn `N297`, `S298P`, a non-Ser/Thr `T299`, or an IgG4 Fc.
- `S267E/L328F` (`SELF`) combined with a silencing design reports `SELF-EFFECTOR-CONFLICT`.

### HexaBody and C1q / CDC
`E430G` or `E345R` combined with a C1q-reducing site (`K322A`, `P329A/G`, or `P331S` on IgG1) or with an IgG4 background triggers `HEXABODY-CDC-CONFLICT`. Note that the IgG4 reference natively carries `S331`.

### N297 glycan glyph
The verified EU 297 triplet (`N-X-S/T`, excluding `X=P` such as `NPT`, keeping `NGTP`) is read from the CH2: wild type draws 1 glycan, `N297A/D/Q` and `T299A` hide it (0), and an explicit `!` always hides it.

### IgG4 hinge
Flags a unilateral `S228P` across a paired IgG4 hinge and suggests reviewing disulfide connectivity and Fab-arm exchange.

### C-terminal `K447`: chain end versus inside a fusion chain
A conventional IgG heavy chain ends at CH3, and its terminal `K447` is often removed by carboxypeptidase, so the workbench notes that "`K447` is at the C terminus and may be processed". When the heavy chain continues into a linker and an scFv or another fusion module, however, `K447` is an **internal** residue and cannot be clipped. The workbench therefore tells four cases apart:

| Case | Meaning |
| --- | --- |
| Chain end | Notes it may be processed |
| Inside a fusion chain | Notes the site is internal to the chain |
| Measured absence | The supplied sequence has no `K447` at its C terminus |
| Recorded deletion | From the `K447del` / `GKdel` presets |

Applying a deletion preset to a sequence that already lacks the residues names what is missing: `K447del` reports that EU K447 is absent or not verified at the end of the supplied CH3 sequence, and `GKdel` reports the same for EU G446/K447. Other presets keep the general message that backend EU numbering does not verify all reference residues. Tests: `packages/core/src/fc-sequence.test.ts`.

**Real molecules**
Dupilumab (Gallery) uses the lysine-clipped heavy-chain reference and records it as `K447del`. In Ivonescimab the heavy chain continues after CH3 into a linker and an scFv, so `K447` is internal rather than at the chain end.

> Basis and tests: `packages/core/src/engineering-review.test.ts` (terminal / missing / internal K447, IgG4 hinge and FcRn signatures, KiH and cFAE), `packages/core/src/fc-engineering.test.ts` (preset combinations and conflicts).

## 6. VH / VHH Classification and Fusion Boundary Recovery {#vh-vhh}

**Why it goes wrong**
A variable domain with no light-chain partner may be a VH or a camelid VHH, and the sequences differ only slightly. Boundaries are tricky too: cutting at the HMM alignment start can drop the first 1–3 residues of the variable domain, or let the last `S` of a linker be read as part of the next domain.

**What the workbench does**

### VH / VHH decision tree

<ScienceDiagram name="vh-vhh-tree" />

For a high-confidence, complete `VH` candidate with no resolved VL partner, the recognizer combines the HMM, IMGT hallmark positions (`42 F/Y`, `49 E/Q`, `50 R/C`, `52 G/F/L/S`, `118 R`) and chain context into graded calls (a paired conventional `VH–VL` is left unchanged):

| Rule tier | Trigger | Call | Review required |
| --- | --- | --- | --- |
| **Definite VHH** | Hits a VHH HMM profile, or meets strict IMGT evidence (at least 3 of the 4 FR2 positions 42/49/50/52) | `VHH` | No (confidence kept) |
| **Alpaca evidence** | Full-chain import finds alpaca HMM and V germline evidence, or an alpaca HMM plus uninserted R118 in a standalone or fused single domain. Adjacent CH1 and CL are assessed separately. | Candidate VHH | Review required. Single-domain refresh also flags VH when HMM, V and J all match alpaca. |
| **`contextual`** | Standalone or fused single domain with both FR2 positions 42 and 50 matched, or R118 plus at least one FR2 match. S118 requires alpaca HMM support. | Candidate VHH | Review required |
| **`topology`** | Weak or no hallmarks, but linked to a Fab/Fc through a recognized 3–40 aa linker, or sitting directly before a recognized Fc hinge | `VH` (review) | **Yes** |
| **`constant_junction`** | Within ≤3 aa of an adjacent `CH1` or `CL` with strict/relaxed IMGT evidence or HMM+V both alpaca | Keeps `VH` | **Yes** |

### N-terminal and standard-linker boundary recovery

1. **N-terminal envelope recovery**: for a high-confidence (`E-value ≤ 1e-8`, model coverage `≥ 0.8`) unsplit `VH`, `VL` or `VHH`, if the HMM alignment start skips the front of the model, up to `1–3` residues (never more than the skipped model positions) can be recovered toward the N terminus within `max(upstream hit end, HMM envelope start)`; the original alignment coordinates are kept in `junction_adjustment`.
2. **Standard linkers win**: when an exact standard linker is matched (G/S or GKPGS repeats, EAAAK repeats, single G3–5S, Whitlow 218, AP, DVD linkers), the longest standard-linker cut is preferred. For example, when `IQLTQ` / `QVLTQ` after a standard linker lacks IMGT position 1, the linker-terminal `S` still belongs to the linker.
3. **CH3 tail protection and terminal linkers**: reference-supported CH3 tails (`SLSPGK` / `SLSLGK`) are protected ahead of a downstream linker; a trailing kappa junction (`R`, `RT` or `RTVA`) after a uniquely paired VL with a verified FR4 end, as after the C-terminal scFv of the Ivonescimab heavy chain, is kept as its own `L` without affecting module count or layout.

**Real molecules**
NbALFA (alpaca review), Ozoralizumab (IMGT `R118`), Caplacizumab (strict hallmarks), Envafolimab (VHH-Fc + `C220S`), Sonelokimab (three tandem VHHs). Evaluation results are in [Benchmarks & Known Limitations](/science/benchmarks).

## 7. Engineering catalog evidence {#catalog-evidence}

New applications and sequence recognition of SELF, HEXABODY-E430G and HEXABODY-E345R are limited to IgG1 and IgG1(REM). Loading a project preserves its sequence and historical declarations. Even without ASEQ, mutually exclusive annotations on one domain include opposing ZW1 or EW-RVT roles, K447del with GKdel, and overlapping effector variants. Complementary roles on separate chains are allowed.

The table uses Google Patents bibliographic data and event histories checked on 2026-12-17. Organizations refer to filing records. Later assignments are shown separately. Current ownership, national register status and claim coverage remain unverified. Dates are anticipated or adjusted estimates. PCT publications have no single national expiry date. These records do not establish freedom to operate.

| Entry | Publication | Filing organization | Earliest priority | Filing | Estimated expiry | Locator or note |
| --- | --- | --- | --- | --- | --- | --- |
| FES | [WO2009100309A2](https://patents.google.com/patent/WO2009100309A2/en) | MedImmune | 2008-02-08 | 2009-02-06 | — | Fig. 32 |
| LALA | [US5624821A](https://patents.google.com/patent/US5624821A/en) | Scotgen | 1987-03-18 | 1995-06-07 | 2014-04-29 | 1998-08-17 → SB2 |
| LALA | [US5648260A](https://patents.google.com/patent/US5648260A/en) | Scotgen | 1987-03-18 | 1995-06-07 | 2014-07-15 | 1998-08-17 → SB2 |
| N434A | [US6737056B1](https://patents.google.com/patent/US6737056B1/en) | Genentech | 1999-01-15 | 2000-01-14 | 2020-01-14 | US |
| N434A | [WO2006053301A2](https://patents.google.com/patent/WO2006053301A2/en) | Xencor | 2004-11-12 | 2005-11-14 | — | PCT |
| LPLIL | [WO2006088494A2](https://patents.google.com/patent/WO2006088494A2/en) | MacroGenics | 2004-07-12 | 2005-07-12 | — | [00143], Table 5 |
| YTE | [US7083784B2](https://patents.google.com/patent/US7083784B2/en) | MedImmune | 2000-12-12 | 2001-12-12 | 2022-04-29 | US |
| P329G / SPLE-PG | [US8969526B2](https://patents.google.com/patent/US8969526B2/en) | Roche Glycart | 2011-03-29 | 2012-03-27 | 2032-04-24 | US |
| dsFv | [EP2480577B1](https://patents.google.com/patent/EP2480577B1/en) | UCB | 2009-09-25 | 2010-09-24 | 2030-09-24 | Fab fusion |

- **Sequence evidence.** WHO [proposed INN 120, pp. 90–91](https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/pl120.pdf#page=90) and GSRS 54534MX6Z9 support both FALA and the complete IgG4-PAA pattern on both Teclistamab heavy chains. Ixekizumab in independent full-chain set v3 retains F/L at 234/235 despite P at 228. S228P alone cannot establish PAA. [FDA pp. 2–3](https://www.accessdata.fda.gov/drugsatfda_docs/nda/2023/761345Orig1s000ChemR.pdf#page=2) identifies Elranatamab as IgG2. Residue-level confirmation remains open for Sintilimab and Talquetamab and for Tralokinumab and Teprotumumab derivatives under IgG4-PE.
- [WHO proposed INN 121, pp. 44–46](https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/pl121.pdf#page=44) and independent full-chain set v2 support Glofitamab KiH and paired cysteines. Bond formation requires experimental confirmation. [FDA section 13](https://www.fda.gov/media/157556/download#page=33) supports Sotrovimab LS. Emactuzumab KiH and Vilobelimab LS remain unverified and are omitted.
- **Related literature.** [Oganesyan 2008](https://journals.iucr.org/d/issues/2008/06/00/mh5013/index.html) and Figure 32 above describe Fc-TM directly. [WO2006019447](https://patents.google.com/patent/WO2006019447A1/en) and [US7704497](https://patents.google.com/patent/US7704497B2/en) were excluded as direct evidence. [US5834597](https://patents.google.com/patent/US5834597A/en) concerns IgG2. Its 2016-05-20 estimate cannot establish a date for IgG4 FALA. The two Scotgen histories do not support attribution to Winter/MRC. N434A references provide background only. [Stavenhagen 2007](https://pubmed.ncbi.nlm.nih.gov/17875730/) provides research context. The five positions in the [FDA review, p. 19](https://www.accessdata.fda.gov/drugsatfda_docs/nda/2020/761150Orig1s000ChemR.pdf#page=19) differ from the catalog entry, so Margetuximab is omitted.
- **Other publication dates.** YTE [US7658921](https://patents.google.com/patent/US7658921B2/en) 2022-01-17, P329G [EP2691417](https://patents.google.com/patent/EP2691417B2/en) 2032-03-27, KiH [US7695936](https://patents.google.com/patent/US7695936B2/en) 2016-12-21 and [US8216805](https://patents.google.com/patent/US8216805B2/en) 2015-03-01. The dsFv date refers only to the specified Fab fusion.

### Evidence limits in sequence review

- Between VH and VL, check known linkers and cloning flanks first (R, RT, RTV or RTVA after VL, ASTK after VH). In either orientation, accept 4–100 residues consisting of both G and S only. Automatic intrachain pairing separately requires at least 12 residues. Other candidates require 5–35 residues, at least three distinct letters, ≥85% GSTAPEKQDRNH and ≤10% FWYILVM. Segmentation preserves every residue. See `test_scfv_boundary.py` and `test_recognize.py`.
- Check IMGT 23/104, constant reference cysteines and recorded endpoints per physical chain. Flag IgG4 S228 for exchange risk and IgG1 C220 without CL for review. Missing coordinates, masks and unexplained cysteines cannot establish free thiols. Predict a CH3 bridge only for unique complementary C354/C349 sites. Check paired VH/VL even without labels at [Kabat 44/100, 105/43 and 100/50](https://patentimages.storage.googleapis.com/ba/bb/7c/d548a83574d635/US20210102001A1.pdf#page=37). See `test_disulfides.py` and `engineering-review.test.ts`.
- Check FcRn combinations and E345R/E430G per chain, bilateral RF and pairing platforms per Fc. IgG1 cFAE requires EU 405/409 L/K opposite F/R. Read shared positions from actual residues. These signatures cannot quantify half-life. See `fc-preset-rules.test.ts`, `fc-engineering.test.ts`, [Hale et al.](https://pubmed.ncbi.nlm.nih.gov/39279104/), [Namisaki et al.](https://pubmed.ncbi.nlm.nih.gov/32182240/) and `scripts/catalog-citations.json`.
- Review [DHS](https://pubmed.ncbi.nlm.nih.gov/31695028/) only with EU L309D/Q311H/N434S across adjacent CH2 and CH3. A CH3 modification explicitly annotated `[MOD:OTHER,NOTE:SEED]` triggers a platform check. [SEED](https://pubmed.ncbi.nlm.nih.gov/20299542/) uses exchanged IgG/IgA segments and cannot be assigned from an isolated substitution. Neither rule adds an editable preset.

- Unlabelled dsFv review requires a unique reciprocal pair with both cysteines in one Kabat signature. Review isolated H100 or L50 separately. Explicit designs still report missing endpoints. CH1 alone cannot establish a C220 bond. Hinge C226/C229 connectivity depends on chain stoichiometry. Review WT IgG4 S228 independently of drawn bonds.
- Report LS or N434A with RF once per chain. Bilateral H435R alone does not establish complete RF. Without sequences, check declared presets and platforms on the same Fc only. [Schlothauer et al.](https://pubmed.ncbi.nlm.nih.gov/27578889/) report combinations containing P329G, which cannot establish the effect of P329G alone.
- Regression cases are in `test_disulfides.py`, `test_scfv_boundary.py`, `test_recognize.py`, `engineering-review.test.ts` and `fc-engineering.test.ts`.

### RF combinations and IgG4 evidence

RF with N434S/A on one chain raises one RF-FCRN-NEIGHBOR warning. RF alone does not trigger that warning. Bilateral H435R is checked independently. [Namisaki 2020](https://doi.org/10.1371/journal.pone.0229027) studied acid-induced aggregation and CH3 stability in IgG4. R409K alone cannot establish a dual-mutation cFAE pair. See `engineering-review.test.ts`.

### Pairing evidence and conflict checks

- Check upper-hinge C220 for IgG1 and IgG1(REM). An IgG4 ESKYG or ESKYGP transfer requires a complementary CH1 terminus and remaining hinge. Its Fab site stays at CH1 C131. IgG2/3 declarations and intact seams are reviewed without inferring engineered bonds. Native IgG3 R435 can prompt Protein A review without an RF assignment. See `test_crossmab.py` and `abml-render.test.ts`.
- Check C226 and C229 individually for a complementary cysteine or a recorded bond. A conservative VHH screen reports one candidate intradomain bond when exactly two additional unoccupied cysteines map to IMGT 27–55 and 105–117, one in each interval. Kabat VH100–VL50 remains an experimental CDR-adjacent candidate. Candidates never establish connectivity. CHS–J is conventional. Review H, CH3 or CH4 linked to J. See `test_disulfides.py` and `engineering-review.test.ts`.
- On one domain, N297A/G/Q excludes DE, DLE, GAALIE, GASDALIE, SELF and LPLIL-CH2. SELF excludes the activating designs in this list. Review G236R/L328R from actual sequence evidence. E345R and E430G may coexist with a warning about solution assembly and complement activity. Check DHS with IHH-AAA and RF with N434S/A from the actual residues. See `effector-conflicts.test.ts` and `fc-engineering.test.ts`.
