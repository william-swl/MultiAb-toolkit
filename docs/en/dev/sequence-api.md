# Sequence Service HTTP API Reference

HTTP contract of the local sequence service (derived from [apps/sequence_service/api.py](https://github.com/william-swl/MultiAb-toolkit/blob/main/apps/sequence_service/api.py)): endpoints, the three request formats (`fasta`, `csv`, `domain`), response models, concurrency limits and status codes.

Default local URL: `http://127.0.0.1:8274` (started via `just start` or `just dev`).

## Guardrails & Operational Limits

- **Request Body Limit**: `POST /v1/annotate` caps request bodies at `2,004,096` bytes (`4 * MAX_INPUT + 4096`), returning `413 Payload Too Large` immediately when exceeded.
- **Non-Blocking Concurrency Slots**: Each process maintains two independent semaphores—up to **2 concurrent** full-chain scans (`fasta`/`csv`) and up to **2 concurrent** single-domain refreshes (`domain`). When saturated, requests immediately receive **`503 Service Unavailable`** with `Retry-After: 2`.
- **Strict CORS Allowlist**: Permits `GET`/`POST` only from origins listed in `MULTIAB_WEB_ORIGINS` (exposing `Retry-After`); wildcard `*` is ignored.
- **Strict Schema Validation**: All Pydantic request models set `extra="forbid"`, rejecting unknown keys with `422 Unprocessable Entity`.

---

## `GET /healthz`

Verifies that `hmmscan`, the HMM index files built by `hmmpress` (`.h3f`, `.h3i`, `.h3m`, `.h3p`), and the ANARCI numbering runtime are operational.

```bash
curl -s http://127.0.0.1:8274/healthz
```

- **`200 OK`**: `{ "status": "ready" }`
- **`503 Service Unavailable`**: Missing scanner/indices, retired domain mapping in custom library, or unavailable ANARCI runtime.

---

## `POST /v1/annotate`

Discriminated union endpoint keyed on `format`, supporting **full-chain annotation (`fasta` / `csv`)** and **single-domain numbering refresh (`domain`)**.

### 1. Full-Chain Annotation (`format: "fasta"` or `"csv"`)

::: code-group
```json [FASTA Request]
{
  "format": "fasta",
  "id": "Candidate-01",
  "text": ">HC1\nEVQLVESGGGLVQPGGSLRLSCAAS...\n>LC1\nDIQMTQSPSSLSASVGDRVTITC..."
}
```

```json [CSV Request]
{
  "format": "csv",
  "id": "Batch-1",
  "text": "ID,Chain,Sequence\nMol1,H1,EVQLVES...\nMol1,L1,DIQMTQS..."
}
```
:::

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `format` | `"fasta" \| "csv"` | Yes | Input text format |
| `text` | `string` | Yes | Non-empty payload (bounded by `MAX_INPUT` and 413 body limit) |
| `id` | `string` | No | Molecule identifier, defaults to `"Molecule 1"` (1–200 chars) |

#### Full-Chain Response (`ChainAnnotationResponse`)

```json
{
  "molecules": [
    {
      "id": "Candidate-01",
      "abml": "VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3(5:12)|...",
      "domain_sequences": {
        "1": "EVQLVESGGGLVQPGGSLRLSCAAS...",
        "2": "ASTKGPSVFPLAPSSKSTSGGTAAL..."
      },
      "domain_metadata": {
        "1": { "subclass": "IgG1" }
      },
      "chains": [
        {
          "name": "HC1",
          "length": 451,
          "domains": []
        }
      ],
      "domain_annotations": [
        {
          "domain_id": 1,
          "domain_type": "VH",
          "eu": null,
          "variable_numbering": [
            {
              "aseq_sha256": "...",
              "scheme": "IMGT",
              "source": "ANARCI",
              "source_version": "2026.2.13.2",
              "residues": [{ "domain_position": 1, "position": 1, "insertion": "", "observed": "E" }],
              "unnumbered": 0
            }
          ],
          "germline": {
            "aseq_sha256": "...",
            "source": "ANARCI",
            "source_version": "2026.2.13.2",
            "hmm_species": "human",
            "v_gene": "IGHV3-23",
            "v_allele": "01",
            "v_species": "human",
            "v_identity": 0.92,
            "j_gene": "IGHJ4",
            "j_allele": "02",
            "j_species": "human",
            "j_identity": 0.93
          },
          "unavailable": null,
          "classification_review": null
        }
      ],
      "warnings": [
        {
          "code": "signal_peptide",
          "message": "...",
          "domain_ids": [1]
        }
      ]
    }
  ]
}
```

### 2. Single-Domain Refresh (`format: "domain"`)

Refreshes EU / Kabat / IMGT numbering and germline evidence for one edited domain (with ordered chain context when required).

```json
{
  "format": "domain",
  "domain_id": 3,
  "domain_type": "H",
  "aseq": "EPKSCDKTHTCPPCPA",
  "is_chain_terminal": false,
  "context": {
    "domains": [
      { "domain_id": 2, "domain_type": "CH1", "aseq": "ASTKGPSVFPLAP..." },
      { "domain_id": 3, "domain_type": "H", "aseq": "EPKSCDKTHTCPPCPA" },
      { "domain_id": 4, "domain_type": "CH2", "aseq": "PELLGGPSVFLFP..." }
    ]
  }
}
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `format` | `"domain"` | Yes | Constant `"domain"` |
| `domain_id` | `int (> 0)` | Yes | Strict positive integer domain ID |
| `domain_type` | `DomainType` | Yes | `VH` / `VL` / `VHH` / `CH1` / `CH2` / `CH3` / `CH4` / `CL` / `H` / `L` / `X` / `CH5` / `CHS` / `J` / `C` |
| `aseq` | `string` | Yes | Amino acid sequence (normalized, bounded by `MAX_RESIDUES`) |
| `context` | `{ domains: SubmittedDomain[] } \| null` | Required for `H` | Ordered chain context containing the submitted domain once with matching type and ASEQ |
| `is_chain_terminal` | `boolean \| null` | No | Whether the domain is C-terminal on its physical chain (used for terminal `K447` checks) |

- **Response (`DomainAnnotationResponse`)**: `{ "domain_annotation": DomainAnnotation }`. Constant-domain `eu` payloads include `ambiguities` when optimal alignments disagree on repeat deletions/replacements and `tail_ambiguous: true` on non-canonical CH3 tails.
- Non-numbered domain types (`L`, `X`, `C`) return `unavailable` explanations without failing the request.

## HTTP Status Codes

| Code | Meaning |
| --- | --- |
| `200` | Annotation or readiness check succeeded |
| `413` | `POST /v1/annotate` body exceeds `2,004,096` bytes |
| `422` | Schema error, invalid FASTA/CSV, unknown fields, mismatched chain context, or residue limit exceeded |
| `503` | Concurrency slots full (`Retry-After: 2`), or local `hmmscan` / pressed HMM index / ANARCI unavailable |
