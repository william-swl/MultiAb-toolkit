# 参考序列与编号体系

**本页查「参考数据」**：参考序列来源、同种异型判定、编号如何与序列保持一致。**实战中的工程规则与冲突逻辑**（交界编辑、二硫键与 CrossMab、异源二聚化、dsFv、审查提示、VH / VHH 判定）见[抗体工程规则](/zh/science/engineering-rules)。

本页说明工作台内置的人抗体参考序列（IgG1 / IgG1(REM) / IgG4 / IgG2 / IgG3 / Cκ / Cλ1–3,7）、为什么「链上第几位」不等于「EU / Kabat / IMGT 编号」、编号在序列被改动后如何处理，以及 IgV 胚系基因的判断依据。

## 物理链位置 vs 域内位置 vs 参考编号

在抗体工程中，**绝不能将物理链序号、域内序号与参考编号直接互换**：

- **物理链位置（`chain_position`）**：按当前多肽链 N→C 从 1 起算的闭区间。输入链是否含信号肽、可变域 CDR 长度变化或是否存在融合前缀都会改变物理链位置。
- **域内位置（`domain_position`）**：按单个结构域 `ASEQ` 从 1 起算的序号。
- **参考编号（EU / Kabat / IMGT）**：基于标准参考比对的跨分子可比坐标（保留插入码，如 Kabat `44A`、Cλ `107A`）。

> [!NOTE]
> **经典对照例（Faricimab Ang-2 交叉短链）**：上铰链转移片段 `EPKSC` 共 5 个残基，在短链末尾占物理位置 `209–213`，末端配对半胱氨酸的物理链位置是 **C213**，而参考编号对应 **EU C220**。编辑器与序列抽屉会分别展示物理坐标与带体系前缀的参考编号，不混淆二者。

## 重链恒定区参考背景（EU 编号）

<ScienceDiagram name="disulfide-endpoints" />

内置恒定区序列定义于 `packages/core/src/sequence-references.ts`（采用连续装配分段：`H` 覆盖 CH1 与 CH2 间完整残基，`CH3` 含分泌型末端 `GK`）：

| 重链亚型 | 参考来源 | 坐标体系 | 工程编辑范围 | 关键核对位点与特征 |
| --- | --- | --- | --- | --- |
| **IgG1** | UniProt `P01857-1`（entry 245, SV 2） | EU | 完整支持（按证据与预设条件） | CH1 `K214`；CH3 `D356 / L358`；上铰链 `EPKSC`（轻重链键在 `EU C220`）；CH3 起点 EU 342 |
| **IgG1(REM)** | ENA `Y14737`（`IGHG1*03`） | EU | 完整支持（按证据与预设条件） | CH1 `R214`；CH3 `E356 / M358`（原生同种异型差异不误报为工程突变） |
| **IgG4** | UniProt `P01861-1`（entry 196, SV 2） | EU | 完整支持（按证据与预设条件） | 轻重链键在 **CH1 `EU C131`**；铰链 `EU 220` 为 Gly、原生 `S228`（无 221–223 槽位）；CH3 `R409`；CH3 起点 EU 341 |
| **IgG2** | UniProt `P01859` | EU | 仅识别与编号，标 `OUT-OF-SCOPE` | 铰链天然缺失 `EU G236`（严格区分参考固有缺口与工程删除 `PVA-ΔG236`） |
| **IgG3** | UniProt `P01860` | EU | 仅识别，标 `OUT-OF-SCOPE` | 识别 0–4 段完整侧翼重复铰链（容许 ≤2 点替换），不推断 Protein A 或铰链逐键配对 |

### IgG1 同种异型（`IgG1(REM)` vs `G1m17,nG1m1`）判定规则
默认参考包在不额外增加 HMM 模型的前提下识别与 `IgG1(REM)`（`IGHG1*03`）兼容的序列，需同时满足严格的多位点证据：
1. 存在高置信且相邻的 IgG1 `CH2–CH3`，且库中其他 IgG 亚类无实质竞争。
2. `CH3` 有足量定位残基并支持 `EU E356` 与 `M358`。
3. 若上游紧邻 `CH1`（可隔一个 `H`），则 `CH1` 必须同时支持 `EU R214`。
4. 具备 `CH1 K214` 加 `CH3 E356K/M358` 时维持 `G1m17,nG1m1` 参考，仅报告 `E356K`；缺少 `CH1 EU 214` 证据时，`CH3` 使用两种同种异型共有的参考背景（记录于 `reference_version`）。**单个位点或缺失残基不触发 REM 选用，且软件不推断样本基因型。**

### 非 IgG 恒定域（IgA / IgM / IgE）
含 `CH4` 或 `CHS` 的链排除在 IgG Fc 工程与参考亚型选择之外；导入或旧会话中带有 `IgA`、`IgM`、`IgE` 标签时保留原有 `ASEQ` 并给出双语提醒，禁止套用 IgG 参考。CH4 少于两个半胱氨酸时给出域内二硫键复核提示。

## 轻链恒定区参考背景（Cκ / Cλ）

默认模型为 5 种人轻链恒定区分别构建 HMM profile，常规 Fab 轻链端点严格按实际配对半胱氨酸锚定（绝不硬编码为链末位残基）：

| 参考名 | 基因 | UniProt 来源 | 成熟长度 | 坐标体系 | 常规 Fab 键轻链端点 |
| --- | --- | --- | --- | --- | --- |
| **Cκ** | `IGKC` | `P01834` (SV 2) | 107 aa | EU | 末端 **C214**（`…FNRGEC`） |
| **Cλ1** | `IGLC1` | `P0CG04` (SV 1) | 106 aa | Kabat（含 `107A`） | 倒数第二位 **C214**（`…APTECS`，保留尾部 S215） |
| **Cλ2** | `IGLC2` | `P0DOY2` (SV 1) | 106 aa | Kabat（含 `107A`） | **C214**（兼容截短或 C 端融合） |
| **Cλ3** | `IGLC3` | `P0DOY3` (SV 1) | 106 aa | Kabat（含 `107A`） | **C214** |
| **Cλ7** | `IGLC7` | `A0M8Q6` (SV 3) | 106 aa | Kabat（含 `107A`） | **C214**（`…VAPAECS`） |

> [!NOTE]
> Cλ 在 API 响应中沿用 `eu` 容器，并以 `coordinate_system: "Kabat"` 显式区分；比对确认的 107A 位点记录为 `{ eu: 107, insertion: "A" }`。

## 内置 Library 框架参考（可变域掩码）

Library 的 42 套离线构型采用公开结构（RCSB PDB / 专利）的可变域框架，利用 ANARCI 将 IMGT `27–38`（CDR1）、`56–65`（CDR2）与 `105–117`（CDR3）替换为占位符 `X` 并保留 FR1–FR4：
- **VH**：Human adalimumab VH（PDB `3WD5` entity 3）
- **Vκ**：Human adalimumab Vκ（PDB `3WD5` entity 2）
- **Vλ**：Human faricimab Ang-2 Vλ（`IGLV3-21`，`WO2025128706A1` SEQ ID NO 3；旧项目兼容 PDB `1LIL` entity 1）
- **VHH**：Dromedary enhancer VHH（PDB `3K1K` entity 2）

只有当域类型与完整序列精确匹配内置掩码时才沿用静态 IMGT 分区；静态分区**不赋予**位点编号或突变编辑资格。

## 可变域编号与 IgV 胚系基因型证据

本地序列服务通过固定版本的 **ANARCI** 与 HMMER 3.4 对每个最终 `VH`、`VL`、`VHH` 序列同时生成 **Kabat** 与 **IMGT** 两套编号（保留插入码与 `unnumbered` 残基数）：

1. **IgV 胚系比对算法**：复用 ANARCI 的 128 个匹配态投影回当前域序列，按 germline 参考非缺口位点计算一致度（`相同残基数 ÷ 参考非缺口位点数`）。先在命中链型的全部可用物种中选最高一致度 V 等位基因，再在该 V 物种的 J 库中选最高一致度 J 等位基因。
2. **开放物种策略**：同时保留 `hmm_species` 与 `v_species`（例如 Sonelokimab 的 N 端 VHH 开放物种后匹配 `alpaca IGHV3-3*01` 约 84.7%，仅限 human 则会误派给 `human IGHV3-23*04` 约 81.6%）。
3. **复核阈值**：
   - `v_identity < 0.80` 时优先提示人工复核；
   - 其余情况下若 `hmm_species ≠ v_species` 提示复核；
   - 一致度仅反映与 ANARCI 随包参考的序列相似性，不能单独确证天然物种来源。

## 编号与序列如何保持一致（四种状态）

<ScienceDiagram name="binding-states" />

每个结构域的编号都与它**当时的序列**绑定：工作台为每个域的序列计算一个 SHA-256 指纹，并校验域 ID、域类型、序列、残基坐标、实测值与未编号数；EU 映射还要求它依赖的结构域在同一条链上且序列未变。校验结果只有以下四种状态：

| 状态 | 判定条件 | 编辑器与审查行为 |
| --- | --- | --- |
| **`valid`** | 至少一份映射校验通过，且已有映射均未过期（可变域仅有 Kabat 或 IMGT 其一有效仍为 `valid`） | 正常展示编号、CDR 高亮、启用依赖编号的 Fc/dsFv 预设与审查 |
| **`stale`** | 任一映射未通过校验（如手动改动了 `ASEQ` 或删改了依赖域） | 保留旧证据供追溯，撤下过期映射的编号与依赖该位点的审查结论，提示点击 **重新注释** |
| **`unavailable`** | 后端返回了记录，但无可用或过期映射（如运行受限或该域类型不适用编号） | 展示原因说明，不自动补写或伪造编号 |
| **`not-annotated`** | 尚无后端编号记录（如手工编写、仅含结构域顺序的 AbML） | 仅基于构型声明展示构型，并只做构型层面的审查 |

调整画布固定点、增删普通配对线、修改抗原名或普通备注均不改变序列指纹，因此**状态保持 `valid`，也不会产生任何网络请求**。

## 歧义比对、VL 编号重试与 CVL006 参考

- **IgG4 下铰链（`PVA-ΔG236`）**：对 `P01861` CH2，编号服务结合参考与侧翼校验（配完整 `GG` 对照）将 `PPVAGPS` 与 `PEFLGGPS` 对齐，按惯例将缺口置于 `EU 236`（报告 `E233P`、`F234V`、`L235A` 与 `G236del`）。此惯例不断定物理缺失的是哪一个连续 G；截短的高置信命中仅在起始 7 个残基内存在唯一锚点时回补起始片段。
- **歧义坐标与重复区缺失**：仅所有最优比对一致的位点允许用于编辑（`eu.ambiguities` 标记歧义位置）。`VV→V`、`GGG→GG` 按惯例在重复区末端展示缺失，而 `VV→W` 报告一次替换加一次待核实缺失。
- **VL 半胱氨酸位移重试**：若全物种 ANARCI 搜索在 `VL` 的 `IMGT 24/105` 同时出现 Cys 且 `23/104` 均无 Cys，服务会用 `human/mouse` HMM 重试，仅当 Kabat 与 IMGT 均成功且 `IMGT 23/104` 均为 Cys 时采纳新结果，否则保留初版供复核。比对模型选择本身不能证明物种来源。
- **CVL006 参考序列**：[专利表 4 与序列表](https://patentimages.storage.googleapis.com/8d/d0/d1/74bfd5f0b44f3d/US20230242645A1.pdf#page=34)在 CH1 存在差异（表中印为 `W`，正式 SEQ ID 13 第 191–192 位为 `VV`）；参考抗体库采用正式 SEQ ID 13 配 SEQ ID 14（452/335 aa 各两份，构建体对照见[补图 S3A](https://pmc-oa-opendata.s3.amazonaws.com/PMC12202206.1/supplementary_figures_tbaf012.docx)）。

> 回归测试：`apps/sequence_service/test_eu_numbering.py`、`apps/sequence_service/test_disulfides.py` 与 `apps/web/src/gallery.test.ts`（逐域核查 Dupilumab、Bimekizumab 与 Glofitamab 的六个 VL）。
