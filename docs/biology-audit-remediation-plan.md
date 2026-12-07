# 后端与核心层抗体工程/生物学问题修复开发计划

本文档对应首轮后端与核心领域逻辑生物学审计的整改方案，覆盖 Python 序列服务（`apps/sequence_service/`）与核心抗体工程层（`packages/core/src/`）。

## 一、已确认范围与产品决策

1. **亚型与参考库边界**：继续聚焦**人 IgG1 / IgG4**（含 IgG1 同种异型参考）与人 **κ / λ** 轻链，**不重建本地 HMM 数据库**。对已有导入识别中的 IgG2 / IgG3，消除静默漏判与逻辑倒挂，统一改为显式 `pending` 复核提示，不开发 IgG2 / IgG3 完整工程预设或绘图模板。
2. **IgG4 cFAE（DuoBody）修正**：支持生物学正确的 IgG4 cFAE 互补对——**野生型 IgG4（`F405 / R409`）配双突变 `F405L + R409K`（`L405 / K409`）**；解除旧 `cFAE-F405L` 与 `cFAE-R409K` 的错误互补配对。旧项目中已保存的 `cFAE-R409K` 保留只读/可移除兼容，不再被识别为与 `F405L` 互补的 cFAE 异二聚对。
3. **IgG1 `G1m17,nG1m1` 同种异型建模**：保持 UI 亚型列表精简（不新增独立 UI 亚型项）；在后端与核心层显式尊重 `reference_version = 'G1m17,nG1m1'` 与残基级参考校验，解决 EU 356/358 校验冲突；对不含 CH1 的 Fc-fusion 不强行归入 `Y14737 (REM)`。
4. **不在本期范围（后续里程碑）**：新建或重建 HMM 数据库（如补充 `IGLC3/6/7`、鼠/兔物种可变区 HMM、IgM `CHS`/J 链 HMM）、IgG2/IgG3 完整工程规则与二硫键异构体建模、重划跨亚型 IMGT 外显子边界（`A231`/`G341`）。

---

## 二、分阶段代码实施计划

### 阶段 P0：核心生物学正确性修复（优先阻断项）

本阶段解决热力学错误、参考冲突、静默丢键及关键游离半胱氨酸漏报，确保核心生物学断言全部自洽。

| 编号 | 目标文件 | 修复内容与交付行为 |
|---|---|---|
| **P0-1 IgG4 cFAE 修正** | [eu_numbering.py](../apps/sequence_service/eu_numbering.py)<br>[recognize.py](../apps/sequence_service/recognize.py)<br>[fc-preset-rules.ts](../packages/core/src/fc-preset-rules.ts)<br>[abml-presets.ts](../packages/core/src/abml-presets.ts)<br>[fc-engineering.ts](../packages/core/src/fc-engineering.ts)<br>[engineering-review.ts](../packages/core/src/engineering-review.ts)<br>[abml-edit.ts](../packages/core/src/abml-edit.ts) | 1. 新增 `cFAE-F405L-R409K`（CH3：`F405L` + `R409K`，仅适用于 IgG4 `P01861`）。<br>2. 在 `fc_role` 与 `infer_fc_pairs` 中：IgG1 / IgG1 REM 保持 `cFAE-F405L` ↔ `cFAE-K409R`；IgG4 改为识别 **双突变 `cFAE-F405L-R409K`** 与 **对侧保留 WT `F405/R409` 的 IgG4 CH3** 构成互补 cFAE 对。<br>3. 解除 `cFAE-F405L` 与单突变 `cFAE-R409K` 在 IgG4 上的互补配对；`cFAE-R409K` 保留历史注释解析与撤销兼容（不破坏旧 SVG/AbML），但不再作为新的 IgG4 cFAE 施加目标。<br>4. 在 `fc-engineering.ts` 中：对 IgG4 Fc 单元施加 cFAE 时，仅在选定单链施加 `cFAE-F405L-R409K`，对侧保持 WT IgG4（支持 Swap 切换施加侧，并提示对侧需保留 F405/R409）。<br>5. 同步修正 `engineering-review.ts` 中 `cfaeRole` 对 IgG4 的判定。 |
| **P0-2 `G1m17,nG1m1` 同种异型一致化** | [eu_numbering.py](../apps/sequence_service/eu_numbering.py)<br>[fc-sequence.ts](../packages/core/src/fc-sequence.ts)<br>[domain-annotations.ts](../packages/core/src/domain-annotations.ts) | 1. 在 `eu_numbering.py` 的 `select_rem_references` / `_check_igg1_ch1` 中：当 CH1 为 `K214` 且 CH3 具有 `E356/M358`（或 `E356K` + `M358` 伴随 `K214` 与无其他 REM 冲突证据）时，正确标定 `reference='P01857'`, `reference_version='G1m17,nG1m1'`，避免 `E356K` 场景退回 `P01857` 误报 `L358M`。<br>2. 对无 CH1 的 Fc-fusion（`ch1 is None`）且 CH3 为 `E356/M358` 时，不再无条件归入 `Y14737 (IGHG1*03)`，改为标定兼容的 `G1m17,nG1m1 / IGHG1*03`（不误报 `D356E/L358M` 工程突变，同时在 `pending` 中注明缺乏 CH1 214 位证据以区分 `G1m3` 与 `G1m17,nG1m1`）。<br>3. 在 `fc-sequence.ts` 的 `suppliedCoordinates` 与 `applyFcPreset` 中：当后端 EU 注释的 `reference_version === 'G1m17,nG1m1'` 时，校验 `site.reference` 允许匹配规则声明的备选参考残基（如 `D/E` 356），不再强行比对 `P01857` 的静态 `D356`，并保证撤销还原时回写 `site.reference`（`E` 而非 `D`）。 |
| **P0-3 IgG2/IgG3 与杂合 Fc 二硫键显式复核** | [disulfides.py](../apps/sequence_service/disulfides.py)<br>[recognize.py](../apps/sequence_service/recognize.py) | 1. 在 `_fab_ch1_site` 与 `_fab_candidates` 中消除逻辑倒挂：明确识别为 IgG2 (`P01859`) 或 IgG3 (`P01860`) 时，若存在 EU Cys131 与成熟 CL Cys214，不静默丢弃，统一写入明确的 `pending` 复核项（标明 CH1 EU Cys131 / CL Cys214 候选及亚型范围限制，IgG2 另提示存在 A/A-B/B 异构体可能）；不再出现“IgG2/IgG4 模糊冲突时反倒输出键、明确 IgG2 时反而静默无提示”的反常现象。<br>2. 在 `_fc_hinge_candidates` 中：对 IgG2/IgG3 铰链以及跨亚型杂合 Fc（如 IgG2 H + IgG4 CH2 或 IgG1 H + IgG4 CH2），不再静默返回 `[]`；当两侧均为已支持的 IgG1/IgG4 铰链且 EU 226/229 均为 `C`（仅 CH2 亚型不同）时，允许保留铰链候选并输出杂合 Fc 复核提示；IgG2/IgG3 铰链则明确输出 `pending` 复核项。<br>3. 补齐 `HEAVY_SUBCLASSES` 中对 `P01859`/`P01860` 的只读识别提示（不开放 IgG2/IgG3 预设写入，保持与核心层边界一致）。 |
| **P0-4 `EXTRA-CYS` 孤立半胱氨酸检出与 VHH 域内键豁免** | [sequence-liabilities.ts](../packages/core/src/sequence-liabilities.ts)<br>[engineering-review.ts](../packages/core/src/engineering-review.ts) | 1. 修复漏报：在 `reviewChainLiabilities` 中，将参考链间半胱氨酸位点纳入未配对检查——包括 **H EU 220（IgG1）、H EU 226/229（IgG1/IgG4）、CH1 EU 131（IgG4）、CL EU/Kabat 214**。当这些位点观察到 `C` 且不在 `annotatedCys` 中、也没有对应已声明/参考的链间键支撑时，显式报告 `EXTRA-CYS`（标注为未解析的链间 Cys 候选，例如无轻链 Fc-fusion 中裸露的 H Cys220）。<br>2. 修复未编号区漏报：对落在 `X` 域或 `ASEQ` 中未能获得变量/恒定区编号的残基位点，若观察到 `C` 且不在 `annotatedCys` 中，同样纳入 `EXTRA-CYS` 复核提示。<br>3. 消除 VHH 误报：在 `domain.type === 'VHH'` 且存在 IMGT 编号时，若非保守位点出现**偶数个**半胱氨酸且分别位于已知 VHH 经典非保守二硫键区间（如 FR2/CDR1 IMGT 33–55 与 CDR3 IMGT 105–117），单独归类为提示性的 VHH 非经典域内二硫键候选，不再当作游离 `EXTRA-CYS` 告警（奇数个时仍报 `EXTRA-CYS`）。 |

---

### 阶段 P1：序列识别、铰链与边界切分改进（Python 后端）

本阶段全部为纯 Python 算法逻辑改进，**不改动 HMM 数据库文件**。

| 编号 | 目标文件 | 修复内容与交付行为 |
|---|---|---|
| **P1-1 VHH 识别校准** | [recognize.py](../apps/sequence_service/recognize.py) | 1. 校准 `_vhh_hallmark`：在保留严格 4 选 3 的同时，补充识别经典 **Vincke 人源化 VHH 模式**（如 `IMGT 42∈{F,Y}` 且 `IMGT 50∈{R,C}`，伴随无轻链配对且不接 CH1 的独立/串联单域背景）以及 **`GLEW`-like VHH 模式**（`IMGT 118 == 'R'` 替代保守 `W118`）。<br>2. 放宽 `tandem_vhh` linker 校验：允许 `(EAAAK)n`、常见 PAS/GS 混合及 Whitlow 等 `_is_linker` 认可的常规接头（仍限制合理长度 3–40 aa），不再局限于纯 `G/S` 或纯 `A`。<br>3. 对 `VHH-CH1` / `VHH-CL` 工程融合：当独立 VHH hallmark 证据明确且分子中无对应 VL 与该域配对时，避免被 `select_hits` 无条件压制为普通 VH，或在冲突时输出 `pending` 提示供人工确认。 |
| **P1-2 截短与突变铰链识别** | [recognize.py](../apps/sequence_service/recognize.py) | 1. 放宽 `fusion_hinge_parts` 的最短截断限制：支持 IgG1/IgG4 常见工程短铰链至核心区（至少 6 aa，覆盖 `THTCPPCPA`、`HTCPPCPA`、`CPPCPA`、`PPCPSCPA`、`CPSCPA` 等，前提是紧邻高置信且 `model_span[0] == 0` 的对应亚型 CH2）。<br>2. 放宽铰链突变容忍：对 `HINGE_CORE` 及 `_match_igg_hinge` 补充支持常见半分子/去铰链二硫键突变（如 `C226S/C229S` 形成的 `SPPSP`/`SPPCP`/`CPPSP`、`C226A/C229A` 的 `APPAP`，限制总错配数且锚定上下游 CH1/CH2 边界），以及 `fusion_hinge_parts` 中允许 `C220S` 与少量常见点突变组合。<br>3. 对未命中完整 62 aa 的 IgG3 变长铰链（位于 `P01860_CH1` 与 `P01860_CH2` 之间且包含典型 `CPRCP` 重复单元），标为 tentative `H` 或在 `X` 域挂 `candidate: {type: 'H', evidence: 'igg3_polymorphic_hinge'}` 与 `pending` 提示。 |
| **P1-3 CH3 尾部与 `(G4S)n` 边界消歧** | [recognize.py](../apps/sequence_service/recognize.py)<br>[eu_numbering.py](../apps/sequence_service/eu_numbering.py) | 1. 修复 `ch3_tail_end` 吞并 linker 首个 `G` 的 bug：当 `SLSLSP`（EU 445）后紧跟 `G` 序列且属于非链末端融合时，检查剩余 `suffix` 是否与完整 `(G4S)n` 周期一致——若不吞 `G` 时恰好为标准 `(GGGGS)+`（4 个 G 开头）而吞掉 1 个 `G` 后变为不对称的 `GGGS-(GGGGS)+`，则保留全部 `GGGGS` 给 `L` 域，不抢占 EU 446。<br>2. 在 `extend_ch3_tail_eu` 中，当 CH3 止于 EU 445（`SLSLSP`/`SLSLSL`）且下游紧接已知融合 linker/域（`is_chain_terminal=False`）时，明确记录 `G446del` 与 `K447del`（并在单元测试中核对与 `K447del` 单缺失的区分）。<br>3. 为 IgG2/IgG3 CH3 尾部若落入链末端未编号区，在 `pending` 中给出透明提示（不静默吞掉）。 |
| **P1-4 IgG1 下铰链 `ΔG236` 规范匹配增强** | [eu_numbering.py](../apps/sequence_service/eu_numbering.py) | 1. 放宽 `IGG1_CANONICAL_GAP` 正则，允许在保留 `P232` 与 `P238/S239` 锚点下覆盖常见邻近替换（如 `L234A/L235A/ΔG236/G237A` → `PEAAAPS`、`E233P/L234V/L235A/ΔG236/G237A` → `PPVAAPS`）。<br>2. 在 `alignment_evidence` 内部（或 CH2 比对后处理），对相邻双同残基（如 `GG`）单缺失产生的等价最优比对提供确定性消歧规则（或在 CH2 236/237 处按工程惯例归于 `G236del`），避免两个位置同时丢失坐标。 |

---

### 阶段 P2：多特异性抗体拓扑、配对与工程二硫键改进（Python 后端）

| 编号 | 目标文件 | 修复内容与交付行为 |
|---|---|---|
| **P2-1 IgG1 scFab 含上铰链支持** | [disulfides.py](../apps/sequence_service/disulfides.py)<br>[recognize.py](../apps/sequence_service/recognize.py) | 1. 扩展 `scfab_domain_pairs` 同时匹配 5 域 `('VH', 'CH1', 'L', 'VL', 'CL')` 与 6 域 `('VH', 'CH1', 'H', 'L', 'VL', 'CL')`（当中间 `H` 为 5–6 aa 的 IgG1 上铰链如 `EPKSC(D)` 且 `L` 满足 scFab 长度要求；同样支持 `VL-CL-L-VH-CH1`）。<br>2. 在 `_fab_ch1_site` 中确保 scFab 保留的 `H`（上铰链）可正确定位到 EU Cys220 并与同链 CL Cys214 建立 predicted Fab 二硫键。 |
| **P2-2 scFv 与 Tandem scFv 配对改进** | [recognize.py](../apps/sequence_service/recognize.py) | 1. 修复 Tandem scFv 误丢弃 bug：在 `construct_pairs` 处理 `intrachain_variable_pairs` 时，对长度为偶数的连续交替模块链（如 `VH1-L1-VL1-L2-VH2-L3-VL2`）优先按相邻非重叠成对切分，或按 linker 长度与标准 scFv 模式消歧，避免因中间 `L2 >= 12 aa` 导致所有配对全部清零；若确实存在二义性则保留 `pending` 复核。<br>2. 在 `intrachain_variable_pairs` 及 `pending` 中区分 `VH–VL`（≥12 aa）与 `VL–VH`（12–17 aa 处于二聚过渡区，仍可输出 tentative 配对但显式附加 `VL–VH` 短接头二聚风险提示）。 |
| **P2-3 2H2L 共同轻链与拓扑严谨性** | [recognize.py](../apps/sequence_service/recognize.py) | 1. 扩展 `infer_common_light_pairs`：除 3 链（2H + 1L）外，支持 **4 链输入（2 条不同重链 + 2 条序列完全一致的常规 `VL-CL` 轻链）**，以及在重链 C 端/N 端带有独立融合域（如 scFv/VHH/Fc 扩展）但各自仅含唯一 `VH-CH1` Fab 臂的共同轻链双抗。<br>2. 在 `infer_common_light_pairs` 中不再盲目过滤所有 `X` 域（仅容忍已知未识别铰链或尾端标签，防止把含未知结构域的非标准链误判为常规 IgG）。 |
| **P2-4 跨链 dsFv / dsFab 与 `VH105C/VL43C`** | [disulfides.py](../apps/sequence_service/disulfides.py)<br>[recognize.py](../apps/sequence_service/recognize.py) | 1. 将 `intrachain_fv_disulfides` 泛化为 `fv_engineered_disulfides`：遍历所有唯一双向配对的 `(VH, VL)`（包括**跨链 Fab/dsFv** 与 **同链 ds-scFv**）。<br>2. 同时检测两套经典 Kabat 位点对：**`(VH 44C, VL 100C)`** 与 **`(VH 105C, VL 43C)`**，严格要求无插入码、精确 Kabat 编号且未与既有二硫键冲突；在 `source` 中标明跨链/同链及具体位点对。 |
| **P2-5 CrossMab 与通用 CH3 二硫键泛化** | [crossmab.py](../apps/sequence_service/crossmab.py)<br>[recognize.py](../apps/sequence_service/recognize.py)<br>[disulfides.py](../apps/sequence_service/disulfides.py) | 1. 移除 `crossmab.py:48` 对 Faricimab `KKV -> ERV` 的单一硬编码：在 `terminal_upper_hinge` 中允许 CH1 末端 11 aa 窗内存在最多 2 处保守电荷/同种异型替换（如 `K213E/D` + `K214R`），保留对末尾 `V215` 与紧邻 `EPKSC(D)` 锚点的严格校验。<br>2. 在 `_crossed_module_pair` 中识别 **`CrossMab Fab`** 构型（Fc 链为 `VL-CL-H-CH2-CH3`，短链为 `VH-CH1` 且末端带 `EPKSC(D)`），确保其上铰链转移与 Fab 二硫键能走一致的证据路径。<br>3. 在 `disulfides.py` 的 `_fc_candidates` 中：① 修正角色匹配兼容正逆序元组；② 当两条已配对的 CH3 链（即便不命中 KiH/DD-KK/ART-Ig，如 ZW1/EW-RVT/HA-TF）恰好存在唯一互补的 EU `Cys354 / Cys349`（一侧 `354C` 且非 `349C`，另一侧 `349C` 且非 `354C`）时，同样输出 `predicted` CH3 链间二硫键并标注来源。 |

---

### 阶段 P3：核心工程评审打磨（`packages/core/src/`）与文档同步

| 编号 | 目标文件 | 修复内容与交付行为 |
|---|---|---|
| **P3-1 Fc N297 保守糖基化规则修正** | [sequence-liabilities.ts](../packages/core/src/sequence-liabilities.ts) | `fcN297` 判定改为检查 CH2 EU 297 位是否满足有效 N-糖基化 sequon（`N-X-[ST]` 且 `X ≠ P`、第 4 位 `≠ P`），不再硬编码 `pair === 'NS' && third.aa === 'T'`，使 **`S298A`**（`NAT`）等经典突变仍正确归类为 `FC-N297-GLYCAN` 而非异常 `N-SEQUON`。 |
| **P3-2 降解热点与成熟 N 端优化** | [sequence-liabilities.ts](../packages/core/src/sequence-liabilities.ts) | 1. 脱酰胺/异构化基序按区域与风险精细化：在 CDR/接头区补充中风险基序（`NH`/`NN`、`DD`/`DH`）或分注高/中风险标签；对导入恒定区，过滤掉与选定参考序列一致的天然保守深埋基序（仅报恒定区新引入突变形成的新生热点，或单独归类，消除大量假阳性噪音）。<br>2. `N-TERMINUS` 焦谷氨酸检测：若 `segments[0]` 为 `X`（疑似前导肽/信号肽），对紧随其后的首个可变域（VH/VL/VHH）第 1 位 `Q/E` 给出带前提条件的焦谷氨酸候选提示（“若前导区为信号肽，成熟 N 端 Q/E 可能环化”），不再静默漏报。 |
| **P3-3 Protein A 与 ADCC 效应评审补全** | [engineering-review.ts](../packages/core/src/engineering-review.ts) | 1. **Protein A**：识别单突变 **`H435R`**（不要求必须同时有 `Y436F`）并提示可能显著降低该链 Fc 的 Protein A 结合；若段参考为天然 `P01860`（IgG3），明确注明 `R435/F436` 为野生型 IgG3 特征而非工程 RF 突变。<br>2. **ADCC 效应冲突**：在 `effectorReview` 中补全临床高频 Fc 沉默特征的识别——`TM`（`L234F/L235E/P331S`）、`PVA-ΔG236`（`E233P/L234V/L235A` + `G236del`）、`LALAGA`（`L234A/L235A/G237A`）、`D265A`、`G236R/L328R`、去糖基化 `N297D/S/H` 及 `T299A`，以及天然低效应活性的 `IgG2` Fc（`P01859`）。 |
| **P3-4 文档与 QA 同步** | [antibody-engineering-qa.md](../docs/antibody-engineering-qa.md)<br>[igg1-igg4-engineering-plan.md](../docs/igg1-igg4-engineering-plan.md) | 同步更新问答表中的 IgG4 cFAE、G1m17,nG1m1、裸露 Cys 复核、IgG2/IgG3 pending 边界、CrossMab Fab 与 VHH 识别规则说明，补充对应文献引用（Labrijn et al. *PNAS* 2013；Vincke et al. *JBC* 2009；Sydow et al. *PLoS ONE* 2014）。 |

---

## 三、测试与验收计划

### 1. 需同步更新断言的既有测试（因修复错误旧行为）
- [test_eu_numbering.py](../apps/sequence_service/test_eu_numbering.py)（原 `cFAE-R409K` 单独作为 IgG4 cFAE 角色、以及 `G1m17,nG1m1` 断言）
- [test_recognize.py](../apps/sequence_service/test_recognize.py)（IgG4 cFAE 配对、VHH hallmark、scFab/tandem scFv、截短铰链、IgG2/IgG3 pending 断言）
- [fc-sequence.test.ts](../packages/core/src/fc-sequence.test.ts)、[fc-engineering.test.ts](../packages/core/src/fc-engineering.test.ts)、[abml-edit.test.ts](../packages/core/src/abml-edit.test.ts)（IgG4 cFAE 预设从 `cFAE-R409K` 改为 `cFAE-F405L-R409K` + WT 互补）
- [engineering-review.test.ts](../packages/core/src/engineering-review.test.ts)（`EXTRA-CYS`、N297 `NAT`、Protein A `H435R`、ADCC 沉默突变集合）

### 2. 必须新增的生物学正反例测试矩阵

| 用例组 | 测试输入（正例 / 反例） | 预期验收结果 |
|---|---|---|
| **B01 IgG4 cFAE** | ① IgG4 WT (`F405/R409`) + IgG4 `F405L/R409K`；② 旧错误对 IgG4 `F405L` + IgG4 `R409K`；③ 含旧 `NOTE:cFAE-R409K` 的历史 AbML 文件。 | ① 识别为互补 cFAE 对并支持编辑器单侧施加与交换；② **不**识别为互补 cFAE 对；③ 旧文件可正常解析并可安全移除旧标记。 |
| **B02 `G1m17,nG1m1`** | ① K214 + E356/M358 完整重链导入并施加 DD-KK / ART-Ig 再撤销；② 无 CH1 的 E356/M358 Fc-fusion；③ K214 + E356K/M358 重链。 | ① 不报 `D356` 校验错误，撤销恢复 `E356`；② 不强行标 `Y14737`，不报 `D356E/L358M` 突变；③ 不误报 `L358M`。 |
| **B03 IgG2/IgG3 与杂合 Fc** | ① 明确无歧义 IgG2 Fab + Fc；② 明确 IgG3 Fab + Fc；③ IgG2 铰链 + IgG4 CH2（Eculizumab-like）与 IgG1 铰链 + IgG4 CH2。 | ①② 均输出显式 `pending` 复核提示（CH1 Cys131、铰链键、C 端尾），不静默吞掉；③ 杂合 Fc 不静默丢失铰链二硫键。 |
| **B04 `EXTRA-CYS` 闭环** | ① 无轻链 IgG1 Fc-fusion（保留 `EPKSC` 裸露 Cys220）；② 孤立 IgG4 CH1 Cys131；③ 含天然 FR2/CDR1–CDR3 成对 Cys 的 VHH；④ 含奇数额外 Cys 的 VHH；⑤ 未知 `X` 域中的游离 `C`。 | ①②④⑤ 均触发 `EXTRA-CYS`；③ 不误报游离 Cys，按 VHH 域内二硫键候选提示。 |
| **B05 VHH 与铰链/CH3 边界** | ① Vincke 人源化 VHH（仅 `F42+R50`）；② `(EAAAK)3` 串联 VHH；③ `CPPCPA`/`THTCPPCPA` 短铰链 Fc-fusion；④ `C226S/C229S` 铰链；⑤ `SLSLSP` + `(GGGGS)3` 融合链；⑥ `PEAAAPS` 下铰链 `ΔG236`。 | ①② 正确识别 `VHH`；③④ 识别为 `H`；⑤ `L` 保持完整 `(GGGGS)3`，CH3 记 `G446del/K447del`；⑥ 正确归位 `G236del` 与 `G237A`。 |
| **B06 多抗拓扑与跨链 dsFv** | ① 带 `EPKSC` 的 IgG1 scFab；② 中间 linker 为 15 aa 的 Tandem scFv；③ 4 链输入（2 不同 H + 2 相同共同 L）；④ 跨链 dsFab (`VH44C/VL100C` 与 `VH105C/VL43C`)；⑤ CrossMab Fab 及 `K213D/K214R` CrossMab；⑥ 非 KiH 异二聚 Fc 带 `S354C/Y349C`。 | ① 正确配对并定位 Cys220–CL Cys214 键；② 保留两对正确 scFv；③ 无歧义完成共同轻链配对；④ 检出跨链 predicted dsFv 键；⑤ 正确识别上铰链转移；⑥ 检出 CH3 354/349 预测键。 |
| **B07 核心评审规则** | ① CH2 `S298A`（`NAT`）；② 含 `NH`/`DD` 的 CDR 与含原生 `NG` 的恒定区；③ 带 19 aa 信号肽 + N 端 `Q` 的 VH；④ 单突变 `H435R` 与野生型 IgG3 `R435/F436`；⑤ `ENHANCEADCC` 搭配 `TM` / `D265A` / `T299A` / `IgG2`。 | ① 归为 `FC-N297-GLYCAN`；② CDR 报出而原生恒定区不刷屏；③ 提示成熟 N 端焦谷氨酸候选；④ 区分单突变 `H435R` 与天然 IgG3；⑤ 全部触发 `EFFECTOR-CONFLICT`。 |

### 3. 实现与用例追踪

| 用例 | 当前验收入口 | 证据边界 |
|---|---|---|
| **B01** | `test_eu_numbering.py`、`test_recognize.py`、`fc-engineering.test.ts`、`verify-editor-browser.mjs` 的 E02 | IgG4 的 WT 指 CH3 EU 405/409，不表示铰链未改造。旧单突变标记可读，不当作互补对；候选不证明实际发生交换。 |
| **B02** | `test_api.py` 的 K214/E356K 和无 CH1 Fc 导入；`fc-sequence.test.ts` 的 DD-KK/ART-Ig 撤销 | 只在支持的参考及绑定坐标上移除或恢复工程位点。 |
| **B03** | `test_recognize.py` 的 IgG2/IgG3 Fab、铰链、尾部和混合亚型对照 | IgG2/IgG3 为只读复核；有相容局部证据的混合 Fc 键仍标为预测。 |
| **B04** | `engineering-review.test.ts` 的孤立 Cys、有配对依据的 Cys、VHH 和未知长度对照 | 推测域内键与实测成键分开；未知上游长度时保留域内坐标。 |
| **B05** | [真实 VHH 验收](antibody-engineering-qa.md#vhh-真实样本验收)、`test_recognize.py`、`test_eu_numbering.py` | 同时检查 HMM 已识别和未识别载荷前的 G4S 边界；不改模型库。 |
| **B06** | `test_recognize.py`、`test_crossmab.py` 的拓扑、编号和端点断言 | 实际轻链拷贝保持独立；跨链/同链工程键及 CrossMab 转移需要局部证据，不当作实验结论。 |
| **B07** | `engineering-review.test.ts` 的糖基化、热点、成熟 N 端、Protein A 和 ADCC 矩阵 | 只提示可能的加工、降解或功能冲突；不推定样品表型。 |

### 4. 合并与验证门禁
每完成一个阶段（P0 → P1 → P2 → P3）执行全套验证，全部通过后再进入下一阶段：
1. Python 后端测试：`./scripts/test-sequence-service.sh`（覆盖 `test_eu_numbering.py`、`test_recognize.py`、`test_crossmab.py`、`test_api.py`、`test_scfv_boundary.py`）
2. 核心库测试与类型检查：`npm test`、`npm run typecheck`、`npm run build`
3. 涉及前端预设/面板联动改动（P0-1 / P0-2）时，追加执行 `scripts/verify-fc-workflow.mjs` 与 `scripts/verify-editor-browser.mjs` 回归验收。
