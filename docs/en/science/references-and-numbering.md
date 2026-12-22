# Reference Sequences & Numbering Schemes

**Use this page for reference data**: where the reference sequences come from, how allotypes are judged and how numbering stays consistent with the sequence. **For the engineering rules and conflict logic you meet in practice** (junction edits, disulfides and CrossMab, heterodimerization, dsFv, review notes, VH / VHH calls) see [Engineering Rules](/science/engineering-rules).

This page covers the bundled human reference sequences (`IgG1`, `IgG1(REM)`, `IgG4`, `IgG2`, `IgG3`, `Cκ`, `Cλ1–3,7`), why a position along the chain is not an EU / Kabat / IMGT number, what happens to numbering when a sequence is edited, and how IgV germline genes are judged.

## Physical Chain vs. Domain vs. Reference Numbering

In antibody engineering, **physical chain coordinates, domain-local positions, and reference numbering schemes are never interchangeable**:

- **Physical chain position (`chain_position`)**: 1-based inclusive index N→C along the actual polypeptide. Signal peptides, CDR length variations, or N-terminal fusions shift physical positions.
- **Domain position (`domain_position`)**: 1-based index inside a single domain's `ASEQ`.
- **Reference numbering (EU / Kabat / IMGT)**: Cross-molecule coordinates anchored by standard alignments (preserving insertion codes such as Kabat `44A` or Cλ `107A`).

> [!NOTE]
> **Worked Example (Faricimab Ang-2 Crossed Short Chain)**: The transferred upper-hinge segment `EPKSC` (5 aa) occupies physical residues `209–213` at the short-chain C-terminus. Its bonding cysteine sits at **chain position C213**, which corresponds to **EU C220**. Both the inspector and sequence drawer display physical coordinates alongside scheme-prefixed reference numbers explicitly.

## Heavy-Chain Constant References (EU Numbering)

<ScienceDiagram name="disulfide-endpoints" />

Defined in `packages/core/src/sequence-references.ts` as contiguous assembly segments (`H` spans all residues between CH1 and CH2; `CH3` includes the secreted `GK` terminus):

| Subclass | Reference Source | Coordinate Scheme | Engineering Scope | Key Reference Landmarks |
| --- | --- | --- | --- | --- |
| **IgG1** | UniProt `P01857-1` (entry 245, SV 2) | EU | Full editing & review | CH1 `K214`; CH3 `D356 / L358`; upper hinge `EPKSC` (Fab bond at `EU C220`); CH3 starts at EU 342 |
| **IgG1(REM)** | ENA `Y14737` (`IGHG1*03`) | EU | Full editing & review | CH1 `R214`; CH3 `E356 / M358` (native allotype differences are not flagged as mutations) |
| **IgG4** | UniProt `P01861-1` (entry 196, SV 2) | EU | Full editing & review | Fab bond at **CH1 `EU C131`**; hinge `EU 220` is Gly, native `S228` (no EU 221–223 slots); CH3 `R409`; CH3 starts at EU 341 |
| **IgG2** | UniProt `P01859` | EU | Recognition & numbering only (`OUT-OF-SCOPE`) | Native hinge gap at `EU G236` (strictly distinguished from engineered deletion `PVA-ΔG236`) |
| **IgG3** | UniProt `P01860` | EU | Recognition only (`OUT-OF-SCOPE`) | Recognizes 0–4 flanked hinge repeat exons (allowing ≤2 point substitutions); no Protein A or per-bond hinge inference |

### IgG1 Allotype Selection (`IgG1(REM)` vs. `G1m17,nG1m1`)
Without requiring an extra HMM profile, the bundled EU reference recognizes `IgG1(REM)` (`IGHG1*03` / `Y14737`) only when multi-site evidence holds simultaneously:
1. High-confidence adjacent IgG1 `CH2–CH3` with no competing IgG subclass CH3 hit.
2. Sufficient anchor residues in `CH3` supporting both `EU E356` and `M358`.
3. If an upstream `CH1` is adjacent (optionally separated by `H`), it must also support `EU R214`.
4. Chains with `CH1 K214` and `CH3 E356K/M358` remain on `G1m17,nG1m1` and report only `E356K`; when `CH1 EU 214` evidence is absent, `CH3` falls back to the shared background recorded in `reference_version`. **A single site or missing residue never selects REM, and the tool never infers donor genotype.**

### Non-IgG Constant Domains (`IgA` / `IgM` / `IgE`)
Chains carrying `CH4` or `CHS` are excluded from IgG Fc engineering and subclass selection. Imported constructs or legacy sessions tagged `IgA`, `IgM`, or `IgE` preserve their `ASEQ` with a bilingual notice and forbid IgG preset application. `CH4` domains containing fewer than two cysteines trigger an intra-domain disulfide review notice.

## Light-Chain Constant References (`Cκ` / `Cλ`)

The default bundle includes 5 dedicated CL HMM profiles. Conventional Fab light-chain endpoints always anchor on the verified bonding cysteine rather than assuming the terminal residue:

| Reference | Gene | UniProt Source | Mature Length | Scheme | Conventional Fab Endpoint |
| --- | --- | --- | --- | --- | --- |
| **Cκ** | `IGKC` | `P01834` (SV 2) | 107 aa | EU | Terminal **C214** (`…FNRGEC`) |
| **Cλ1** | `IGLC1` | `P0CG04` (SV 1) | 106 aa | Kabat (with `107A`) | Penultimate **C214** (`…APTECS`, retaining terminal S215) |
| **Cλ2** | `IGLC2` | `P0DOY2` (SV 1) | 106 aa | Kabat (with `107A`) | **C214** (compatible with truncations or C-terminal fusions) |
| **Cλ3** | `IGLC3` | `P0DOY3` (SV 1) | 106 aa | Kabat (with `107A`) | **C214** |
| **Cλ7** | `IGLC7` | `A0M8Q6` (SV 3) | 106 aa | Kabat (with `107A`) | **C214** (`…VAPAECS`) |

> [!NOTE]
> In API responses, Cλ reuses the `eu` container with `coordinate_system: "Kabat"`; verified `107A` insertions are serialized as `{ eu: 107, insertion: "A" }`.

## Bundled Library Framework References (Masked Variable Domains)

The 42 Library templates use deposited PDB/patent frameworks whose IMGT CDRs (`27–38`, `56–65`, `105–117`) are masked with `X` while keeping FR1–FR4 intact:
- **VH**: Human adalimumab VH (PDB `3WD5`, entity 3)
- **Vκ**: Human adalimumab Vκ (PDB `3WD5`, entity 2)
- **Vλ**: Human faricimab Ang-2 Vλ (`IGLV3-21`, `WO2025128706A1` SEQ ID NO 3; legacy projects retain PDB `1LIL` entity 1)
- **VHH**: Dromedary enhancer VHH (PDB `3K1K`, entity 2)

Static IMGT region partitions apply only when the domain type and full sequence exactly match a bundled mask, and **never** grant site-numbering or mutation-editing eligibility.

## Variable-Domain Numbering & IgV Germline Evidence

The local service runs pinned **ANARCI** + **HMMER 3.4** to produce both **Kabat** and **IMGT** numbering for every `VH`, `VL`, and `VHH` (retaining insertion codes and `unnumbered` counts):

1. **Germline Identity Calculation**: Projects ANARCI's 128 match states back onto the domain sequence and scores identity over non-gap reference positions (`identical residues ÷ non-gap reference positions`). The highest-identity V allele is chosen across all available species for the chain type, followed by the highest-identity J allele within that V species.
2. **Open-Species Policy**: Both `hmm_species` and `v_species` are retained (for example, Sonelokimab's N-terminal VHH matches `alpaca IGHV3-3*01` at ~84.7%, whereas restricting to human would misassign `human IGHV3-23*04` at ~81.6%).
3. **Review Thresholds**:
   - `v_identity < 0.80` triggers a germline review alert first;
   - Otherwise, any `hmm_species ≠ v_species` mismatch triggers a review notice;
   - Identity reflects similarity to ANARCI's bundled references and does not independently prove biological species origin.

## How Numbering Stays Consistent with the Sequence (Four States)

<ScienceDiagram name="binding-states" />

A domain's numbering is tied to the **sequence it was computed from**: the workbench takes a SHA-256 fingerprint of each domain's sequence and checks the domain ID, type, sequence, residue coordinates, measured residues and unnumbered count. EU mappings also require the domains they depend on to be on the same chain with unchanged sequences. The result is always one of four states:

| State | Condition | Editor & Review Behavior |
| --- | --- | --- |
| **`valid`** | At least one mapping verifies and none are stale (a variable domain with only Kabat or IMGT valid remains `valid`) | Displays numbering, CDR highlights, and enables numbering-backed Fc/dsFv presets and reviews |
| **`stale`** | Any existing mapping fails verification (e.g., `ASEQ` or a dependency domain was edited) | Keeps old evidence for audit, withdraws stale numbering and dependent warnings, prompts **Re-annotate** |
| **`unavailable`** | Backend returned a record with no usable/stale mappings (e.g., restricted runtime or non-numbered domain type) | Displays reason without fabricating coordinates |
| **`not-annotated`** | No backend record exists (e.g., hand-authored pure topology AbML) | Displays schematic and topology-only review |

Moving layout pins, editing non-sequence notes, or updating antigen names never changes a sequence fingerprint, so the state stays `valid` and **no network request is made**.

## Ambiguous Alignments, VL Retry & CVL006 Reference

- **IgG4 lower hinge (`PVA-ΔG236`)**: for `P01861` CH2, the numbering service aligns `PPVAGPS` to `PEFLGGPS` with the conventional gap at `EU 236` (reporting `E233P`, `F234V`, `L235A` and `G236del`) using reference and flank checks alongside intact `GG` controls. This convention does not claim which physical glycine was deleted; a clipped high-confidence hit requires a unique anchored start within 7 residues.
- **Ambiguous coordinates & repeat deletions**: site edits require agreement across optimal alignments (`eu.ambiguities` flags ambiguous positions). Repeat deletions such as `VV→V` and `GGG→GG` place the gap at the end of the repeat by convention, while `VV→W` reports one replacement plus one unresolved deletion.
- **VL cysteine-shift retry**: if an all-species ANARCI search places conserved `VL` cysteines at `IMGT 24/105` with neither at `23/104`, the service retries with `human/mouse` HMMs and accepts the retry only when both Kabat and IMGT succeed with cysteines at `IMGT 23/104` (otherwise keeping the initial result for review). Model choice alone never establishes biological species origin.
- **CVL006 reference sequence**: [Patent Table 4 and the sequence listing](https://patentimages.storage.googleapis.com/8d/d0/d1/74bfd5f0b44f3d/US20230242645A1.pdf#page=34) differ in CH1 (the table prints `W`, while formal SEQ ID 13 has `VV` at residues 191–192); the Gallery uses formal SEQ ID 13 paired with SEQ ID 14 (two copies each of 452/335 aa; construct context in [supplementary figure S3A](https://pmc-oa-opendata.s3.amazonaws.com/PMC12202206.1/supplementary_figures_tbaf012.docx)).

> Regression tests: `apps/sequence_service/test_eu_numbering.py`, `apps/sequence_service/test_disulfides.py`, and `apps/web/src/gallery.test.ts` (including the six VL domains of Dupilumab, Bimekizumab and Glofitamab).
