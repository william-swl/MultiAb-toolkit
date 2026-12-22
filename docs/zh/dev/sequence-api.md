# 序列服务 HTTP API 参考

本地序列服务的 HTTP 接口说明（依据 [apps/sequence_service/api.py](https://github.com/william-swl/MultiAb-toolkit/blob/main/apps/sequence_service/api.py)）：端点、三种请求格式（`fasta` / `csv` / `domain`）、响应结构、并发限制与错误码。

默认监听地址：`http://127.0.0.1:8274`（由 `just start` 或 `just dev` 启动）。

## 运行约束与保护机制

- **请求体大小限制**：`POST /v1/annotate` 最大请求体为 `2,004,096` 字节（`4 * MAX_INPUT + 4096`），超出立即返回 `413 Payload Too Large`。
- **并发槽位保护**：每进程维护两个独立的非阻塞并发信号量——全链扫描（`fasta`/`csv`）最多 **2 并发**，单域刷新（`domain`）最多 **2 并发**；槽位已满时立即返回 **`503 Service Unavailable`** 并附带响应头 `Retry-After: 2`。
- **CORS 白名单**：仅允许 `MULTIAB_WEB_ORIGINS` 中的来源执行 `GET` / `POST` 并暴露 `Retry-After` 头，拒绝通配符 `*`。
- **请求字段严格校验**：所有 Pydantic 请求模型启用 `extra="forbid"`，传入未知字段将返回 `422 Unprocessable Entity`。

---

## `GET /healthz`

检查 HMMER `hmmscan` 可执行文件、HMM 索引库（由 `hmmpress` 生成的 `.h3f` / `.h3i` / `.h3m` / `.h3p`）以及 ANARCI 运行时是否就绪。

```bash
curl -s http://127.0.0.1:8274/healthz
```

- **`200 OK`**：`{ "status": "ready" }`
- **`503 Service Unavailable`**：缺少 `hmmscan`、缺少 HMM 索引、参考库含已退役域映射或 ANARCI 不可用。

---

## `POST /v1/annotate`

统一注释入口，通过请求体中的 `format` 判别器（discriminator）支持 **全链注释（`fasta` / `csv`）** 与 **单域编号刷新（`domain`）** 两类操作。

### 1. 全链注释（`format: "fasta"` 或 `"csv"`）

::: code-group
```json [FASTA 请求体]
{
  "format": "fasta",
  "id": "Candidate-01",
  "text": ">HC1\nEVQLVESGGGLVQPGGSLRLSCAAS...\n>LC1\nDIQMTQSPSSLSASVGDRVTITC..."
}
```

```json [CSV 请求体]
{
  "format": "csv",
  "id": "Batch-1",
  "text": "ID,Chain,Sequence\nMol1,H1,EVQLVES...\nMol1,L1,DIQMTQS..."
}
```
:::

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `format` | `"fasta" \| "csv"` | 是 | 输入文本格式 |
| `text` | `string` | 是 | 非空输入文本（受最大长度与 413 请求体上限限制） |
| `id` | `string` | 否 | 分子标识，默认 `"Molecule 1"`（1–200 字符） |

#### 全链响应结构（`ChainAnnotationResponse`）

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

### 2. 单域编号刷新（`format: "domain"`）

用于在编辑器修改单个域的 `ASEQ` 后，仅针对该域（必要时附带同链有序上下文）重新生成 EU / Kabat / IMGT 编号与胚系证据。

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

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `format` | `"domain"` | 是 | 固定值 `"domain"` |
| `domain_id` | `int (> 0)` | 是 | 严格整数域 ID |
| `domain_type` | `DomainType` | 是 | `VH` / `VL` / `VHH` / `CH1` / `CH2` / `CH3` / `CH4` / `CL` / `H` / `L` / `X` / `CH5` / `CHS` / `J` / `C` |
| `aseq` | `string` | 是 | 氨基酸序列（自动规范化，长度不可超上限） |
| `context` | `{ domains: SubmittedDomain[] } \| null` | 铰链必填 | 有序链上下文；提交 `H` 域刷新时必须提供且须精确包含目标域一次 |
| `is_chain_terminal` | `boolean \| null` | 否 | 目标域是否处于物理链末端（用于末端 `K447` / 截短判定） |

- **返回结构（`DomainAnnotationResponse`）**：`{ "domain_annotation": DomainAnnotation }`。恒定域的 `eu` 字段在最优比对存在重复区缺失/替换歧义时附带 `ambiguities`，非规范 CH3 尾段标记 `tail_ambiguous: true`。
- 若域类型不适用编号（如 `L`、`X`、`C`），返回 `unavailable` 说明而不报错。

## HTTP 状态码速查

| 状态码 | 触发原因 |
| --- | --- |
| `200` | 注释或健康检查成功 |
| `413` | `POST /v1/annotate` 请求体超过 `2,004,096` 字节 |
| `422` | 字段校验失败、非法 FASTA/CSV 格式、未知字段、链上下文不含目标域或残基数超限 |
| `503` | 服务并发已满（带 `Retry-After: 2`），或本机 `hmmscan` / HMM 索引 / ANARCI 不可用 |
