# Benchmarks, Validation Coverage & Known Limitations

This page describes how well the default reference library recognises public patent and clinical antibodies, and what its known limits are. In short: on conventional IgGs, fusion proteins and bispecifics, domain order and Fab pairing were all correct in the evaluation; support for IgG2 / IgG3 and IgA / IgM / IgE is limited (see [known limitations](#known-boundaries-limitations)).

## Bundled Reference Library Coverage

Distributed offline in `reference/default/` (~2.2 MB in Git: `reference.hmm` with its 4 `hmmpress` indices, `profiles.json`, `eu-references.json`, and `model-manifest.json`), containing **20 HMMER 3.4 profiles** (3 variable + 17 constant):
- **Heavy Constant (12 profiles)**: `IgG1` (`P01857`), `IgG1(REM)` (multi-site matched to `Y14737` via the bundled `P01857` EU package), `IgG4` (`P01861`), `IgG2` (`P01859`, recognition), and `IgG3` (`P01860`, recognition) across `CH1`, `CH2`, and `CH3`.
- **Light Constant (5 profiles)**: `Cκ` (`P01834`), `Cλ1` (`P0CG04`), `Cλ2` (`P0DOY2`), `Cλ3` (`P0DOY3`), and `Cλ7` (`A0M8Q6` v3).
- **Variable & Single-Domain (3 profiles)**: `human_H`, `human_K`, and `human_L` (extracted from pinned **ANARCI 2026.2.13.2**) for `VH`, `VL` (κ/λ), and `VHH` recognition, paired with ANARCI and **HMMER 3.4** for Kabat/IMGT numbering and germline alignment.

## Key Benchmark Results

<BenchmarkBars />

| Validation Cohort | Scope | Observed Result |
| --- | --- | --- |
| **Independent Full-Chain Evaluation** | 32 molecules, 61 distinct full chains (IgG, fusions, receptor-Fc, bispecifics), fixed in advance and not used to tune the reference library | **61/61 chains, 32/32 molecules** correct; **19/19** annotated domain boundaries hit exactly, **29/29** Fab pairs correct, and no false split calls across 61 negative chains |
| **Public Split-Domain Positive (MGD21, PDB `5NST`)** | N-terminal 250 aa split VH with internal inserted domain | **1/1 chain, 1/1 split group, 3/3 exact boundaries**; Editor reconstructs all 360 aa using shared `ASEQ` + middle `X` |
| **7-Cohort Variable N-Terminal & Linker Regression** | 235 chains checked chain-by-chain for N-terminal and standard linker seams | 100% domain-order and pairing agreement across all 235 chains; Blinatumomab exact spans 7/7; Nebratamig fusion heavy chain 14/17 |
| **Real VHH & Negative-Control Regression** | Ozoralizumab (IMGT R118), Caplacizumab (strict hallmarks), Envafolimab (VHH-Fc + C220S), NbALFA (PDB `6I2G`, 42/50 contextual rule), Trastuzumab (conventional VH/VL negative control) | End-to-end pass via real HMMER + ANARCI with zero residue loss on sequence reconstruction |
| **42 Library Snapshots Consistency** | All 42 templates (49 distinct chain sequences) recomputed through the local annotation pipeline | Verified in CI via `generate-library-snapshots.py --check` for 100% field-level parity |
| **Cλ 1/2/3/7 & 108 Real Light Chains** | 4 mature Cλ self-regressions + 9 λ / 99 κ real chains | All 4 Cλ references self-match with zero spurious substitutions; consistent reference assignment across all 108 real chains |

## Known Boundaries & Limitations

Keep these explicit limitations in mind when interpreting results:

1. **IgG2 & IgG3 Constant Regions**: Recognized and flagged `OUT-OF-SCOPE` while preserving input sequences and manual declarations; specialized Fc presets, per-bond hinge pairing, and Protein A inference are intentionally omitted.
2. **IgA / IgM / IgE**: Hand-authored AbML and legacy sessions preserve real `ASEQ`, but IgG reference numbering and Fc presets are disabled.
3. **Additional Allotypes & EU Insertions**: Heavy-chain allotypes beyond `IgG1(REM)` and EU insertion numbering in constant domains are not yet modeled; unmapped residues stay verbatim and increment `unnumbered` without guessing.
4. **Signal Peptides & Terminal Processing**: Putative signal peptides raise `signal_peptide` warnings while keeping all raw residues intact; C-terminal K447 clipping or N-terminal pyroglutamate causes require analytical (e.g., MS) confirmation.
5. **General Split Domains & Unmodeled Insertions**: Beyond MGD21, split candidates containing unmodeled short insertions remain tentative and require manual boundary verification.
6. **Experimental Ground Truth**: All predicted disulfides, heterodimer pairings, glycan icons, Protein A/L flags, and ADCC/CDC/FcRn notices are rule-based engineering aids—never substitutes for wet-lab assays.

## Running Local Benchmarks

Use `apps/sequence_service/benchmark.py` with an `ID,Chain,Sequence,Domains` ground-truth CSV and optional annotation JSON to score domain order, boundaries, pairings, and EU calls (also outputs checksums of both the truth and model files):

```bash
.venv/bin/python -m apps.sequence_service.benchmark path/to/truth.csv --details
```
