# MultiAb default reference library

The repository ships one HMMER 3.4 database with 20 profiles. Keep these eight files together. Git preserves the HMM and index bytes so the offsets in the pressed database stay valid.

- `reference.hmm` contains three human variable-domain models and 17 constant-domain models.
- `reference.hmm.h3f`, `.h3i`, `.h3m` and `.h3p` are the corresponding hmmpress indexes.
- `profiles.json` maps profile names to domain types. `eu-references.json` contains the reference sequences for numbering. `model-manifest.json` records the database digest, profile names, ANARCI source digest and HMMER version.

## Sources and attribution

The human H, K and L profiles were extracted from [ANARCI 2026.2.13.2](https://pypi.org/project/anarci/2026.2.13.2/). See the [copyright notice and license](ANARCI-LICENCE.txt).

Constant-domain sequences are adapted from the UniProt Consortium's [UniProtKB](https://www.uniprot.org/) entries P01857, P01859, P01860, P01861, P01834, P0CG04, P0DOY2, P0DOY3 and A0M8Q6 under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). MultiAb extracted domain intervals and built profile HMMs from those intervals. The [build script](../../apps/sequence_service/acceptance/build_reference_profiles.py) lists the intervals and pinned source digests.

## Maintainer refresh

From the repository root, run the following with HMMER 3.4 and the project dependencies installed. Choose a fresh directory under `reference/`. The fetch step requires network access.

```sh
.venv/bin/python -m apps.sequence_service.acceptance.fetch_reference_profiles reference/candidate
MULTIAB_NUMBERING_TEST_MODELS=reference/candidate sh scripts/test-sequence-service.sh
```

After reviewing the new inputs and test results, replace all eight files together, update attribution if needed and rerun `sh scripts/test-sequence-service.sh`. The [service tests](../../apps/sequence_service/test_api.py) check the manifest, real profile scans, numbering and library snapshots. Commit the reviewed bundle as a unit.
