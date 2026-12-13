# 抗体工程规则与审查详解

> [!TIP]
> **TL;DR**：本页详述 MultiAb Toolkit 的核心抗体工程算法与科学判断依据，包括 VH/VHH 分类决策树、可变域 N 端与标准接头边界恢复、CrossMab 上铰链转移与二硫键证据、44+4 项 Fc 突变预设规则与冲突矩阵，以及所有「只提示、不拦截」的生物学工程审查项。

> [!IMPORTANT]
> **科学边界声明**：构型图中的二硫键、糖链与突变标记仅表示输入声明或序列/参考推断。具体成键、糖型占有率、结合亲和力、ADCC/CDC 与层析纯化表现均需实验验证。预设详情卡中的临床实例与专利公开号仅作检索溯源，**不构成 FTO（自由实施）法律意见**。

## 1. VH / VHH 分类决策树

<ScienceDiagram name="vh-vhh-tree" />

针对高置信、完整、且无已解析 VL 伙伴的 `VH` 候选域，识别器结合 HMM、IMGT hallmark 位点（`42 F/Y`、`49 E/Q`、`50 R/C`、`52 G/F/L/S`、`118 R`）与链拓扑执行分级判定（已配对的常规 `VH–VL` 保持不变）：

| 规则层级 | 触发条件 | 判定结果 | 是否要求人工复核 |
| --- | --- | --- | --- |
| **确定 VHH** | 命中 VHH HMM profile，或满足严格 IMGT 证据（42/49/50/52 四个 FR2 位点至少命中 3 处） | `VHH` | 否（保留检测置信度） |
| **羊驼胚系支持** | 不紧邻 `CH1`/`CL` 且满足上下文条件，全链导入中 `hmm_species` 与 `v_species` 均为 `alpaca`（编辑器单域刷新需 HMM、V、J 三项均为 `alpaca` 才自动清除复核标记） | `VHH` | 视触发路径而定 |
| **`contextual`** | 独立单域或已识别单域融合中，4 个 FR2 位点均无插入码且同时命中 `42` 和 `50`（如 NbALFA PDB `6I2G`：`Y42/R49/R50/M52/W118`），或无插入码的 IMGT `118` 位为 `R`（如 Ozoralizumab） | `VHH`（暂定） | **是**（附 `classification_review`） |
| **`topology`** | 较弱或无 hallmark，但通过已识别的 3–40 aa 接头连接至 Fab/Fc，或可变域直接位于已识别 Fc 铰链之前 | `VHH`（暂定） | **是** |
| **`constant_junction`** | 与相邻 `CH1` 或 `CL` 间隔 ≤3 aa，同时满足严格/宽松 IMGT 证据或 HMM+V 均为 alpaca | 保留 `VH` | **是** |

## 2. 可变域 N 端与标准接头边界恢复

1. **N 端包络恢复**：对高置信（`E-value ≤ 1e-8` 且模型覆盖率 `≥ 0.8`）的非拆分 `VH`、`VL`、`VHH`，若 HMM 比对起点跳过模型前段，可在 `max(上游命中终点, HMM 包络起点)` 范围内向 N 端恢复 `1–3` 个残基（不超过跳过的模型位点数），原始比对坐标保存在 `junction_adjustment`。
2. **标准接头优先保护**：若已精确匹配仓库标准接头（G/S 或 GKPGS 重复、EAAAK 重复、单个 G3–5S、Whitlow 218、Bird、DVD 接头），优先保留最长标准接头切点（例如标准接头后的 `IQLTQ`/`QVLTQ` 缺少 IMGT 第 1 位时，接头末端的 `S` 仍归属接头）。
3. **CH3 尾段保护与末端接头**：参考支持的 CH3 尾段（`SLSPGK` / `SLSLGK`）在下游接头前受保护；类似 Ivonescimab 重链 C 端 scFv 后的长度 1 游离接头（`R`）独立保留为 `L` 且不影响模块数与布局。

## 3. CrossMab 边界、上铰链转移与二硫键证据

### 经典对照：IgG1 vs IgG4 常规 Fab 键与 CrossMab
- **人 IgG1 / IgG1(REM)**：常规 Fab 轻重链二硫键连接**重链上铰链 `EU C220`（`EPKSC`）** 与 **轻链 `C214`**（Cκ 末端 `…FNRGEC` 或 Cλ 倒数第二位 `…APTECS` / `…VAPAECS`）。
- **人 IgG4**：上铰链 `EU 220` 为 Gly，轻重链二硫键连接 **CH1 `EU C131`** 与 **轻链 `C214`**；两条重链间默认仍为 **2 条铰链 H–H 桥**（`S228P` 稳定铰链构象、减少 Fab 臂交换，**不会**新增一条二硫键）。

### Faricimab Ang-2 交叉臂（CH1–CL）逐链实证

<ScienceDiagram name="crossmab-hinge" />

以公开专利 `WO2025128706A1`（SEQ ID NO 1 & 3）的 Faricimab Ang-2 臂为例，上铰链 `EPKSC`（5 aa）并非“按长度对半切”，而是完整随 `CH1` 转移至短链：

| 交叉臂链（N→C） | 可变区 → 恒定区接点 | 恒定区尾部去向 | 臂内链间 S–S 端点 |
| --- | --- | --- | --- |
| **长链 `ANG2-HC`**（463 aa） | `…VTVSS│ASVAAP…`（VH 1–129 接 κ CL 130） | `…FNRGEC│DKTHTCPPC…`（237 起经剩余核心铰链接 Fc） | κ CL 末端 Cys（链位置 **236**） |
| **短链 `ANG2-LC`**（213 aa） | `…LTVL│SS│ASTKGPS…`（VL 1–108、肘部短接头 `SS` 109–110、CH1 111 起） | `…DKKV│EPKSC`（CH1 至 208，转移上铰链 **209–213**，链止） | 转移片段末端 Cys（链位置 **213** = **EU C220**） |

- **短肘部接头规则**：在 `VL–CH1` 交叉臂中，VL 止于 FR4 末端（如 IMGT 127 的 K/L），交界处的 1–2 个 Gly/Ser 残基单列为 `L`；后接 `ASTKGPSVFPLA` 记为插入（CH1 从 EU 118 编号），后接 `STKGPSVFPLA` 记为对 A118 的替换（CH1 从 EU 119 编号）。
- **IgG4 CrossMab**：铰链保留在 Fc 长链（`ESKYG…`），无需转移 `EPKSC`（如 `US20220227876A1` 抗 RANK 交叉臂短链止于 CH1 `…DKKV`）。
- **序列面板去重展示**：当 `H` 的局部缺口与已验证的 CrossMab 上铰链转移记录一致时，序列面板与 PDF 按「上铰链转移」说明一次，不把 `EU 216–220` 误报成五处独立删除。

### 上铰链游离半胱氨酸处理（`C220S` 与 `H-upper-del`）
无轻链伙伴的 IgG1 链（如 `VHH-Fc`、`Fc`、`Fab-scFv-Fc` 的 scFv 臂）若保留 `EPKSC` 会暴露游离 `C220`。MultiAb 提供两种仅对 `IgG1 / IgG1(REM)` 开放的预设：
- `C220S`：将 `EU C220` 替换为 Ser（参考 Envafolimab `EPKSSDKTHTCPPCPA`、Zanidatamab B 链）。
- `H-upper-del`：删除 `EU 216–220`（`EPKSC`）。
若目标链的 `EU 220` 已存在与 `CL` 的声明 Fab 键，应用前会触发确认对话框，并在确认后清理失效的 `H–CL` 键记录。

## 4. Fc 突变目录、异源配对与冲突矩阵

系统内置 **44 项目录预设 + 4 项补充预设**（来源见 `apps/web/src/fc-preset-catalog.json` 与 `packages/core/src/fc-preset-rules.ts`），所有规则均依据绑定 EU 坐标或参考背景精确校验：

### 异源二聚化配对家族
- **Knobs-into-Holes (KiH)**：经典 Knob `T366W`（可选工程键 `S354C`）配 Hole `T366S/L368A/Y407V`（可选工程键 `Y349C`）。序列导入同时兼容反向二硫键（`Y349C` knob / `S354C` hole）以及 `DD–KK`、`ART-S3`、`ZW1`、`EW-RVT` 伴随的 `S354C/Y349C` 互补对。
- **电荷对（背景残基显式分型）**：因为 EU 356 在 G1m1 为 `D356`、在 nG1m1/IgG4 为 `E356`，EU 409 在 IgG1 为 `K409`、在 IgG4 为 `R409`，系统将 `DD–KK` 拆分为 `DDKK-pos-D/E` 与 `DDKK-neg-K/R`，将 `ART-S3` 拆分为 `ARTS3-pos-D/E` 与 `ARTS3-neg`，消除含糊记法；完整 `DD–KK` 签名优先于同号 `ART-S3` 子集。
- **cFAE（控臂交换）**：`cFAE-IgG1`（F405L / K409R）与 `cFAE-IgG4`（单侧写入 `F405L+R409K`，对侧必须保留参考 `F405/R409`，不自动写入 `S228P`）。
- **其他异源平台**：`ZW1`、`EW-RVT`（仅在完整互补角色命中时用于自动 Fc 配对，单侧命中报 `fc_pairing` 提醒）。

### 核心冲突与工程审查规则表

所有工程审查规则均遵循**「只提示、不拦截」**原则，并区分 `Warning` 与 `Info`：

| 审查主题 | 触发条件与科学依据 |
| --- | --- |
| **同链 EU 435 互斥** | `RF`（`H435R/Y436F`）与 `IHH-AAA`（CH3 含 `H435A`）在同链 EU 435 互斥，直接编辑被阻止；导入时若 `RF` 与 CH2 `I253A/H310A` 并存，保留实测位点并警告组合不完整。 |
| **Protein A 与 Protein L 推断** | 双侧 `RF` 提示 Fc 介导的 Protein A 结合预计丧失；单侧 `RF` 显示对侧 `H435/Y436`；同时读取 ANARCI 胚系：**`IGHV3` 家族的 VH/VHH** 可能贡献独立的可变区 Protein A 结合（结合能力仍取决于所用配基）；**`IGKV1/3/4`** 预期结合 Protein L（`IGKV2` 与 `IGLV` 不在其内）；`IgG3` 不做 Protein A 推断。 |
| **FcRn 协同与不对称检查** | 仅当 EU 签名完整确认时说明 `YTE`、`LS`、`QL`、`N434A`、`LPLIL` 半衰期延长或 `IHH-AAA` 缩短用途；配对 Fc 两条链的 FcRn 设计不一致时报 `FCRN-ASYMMETRIC`；同链 `RF` 与 `N434S/A` 并存提示复核 FcRn 结合；`YTE/LS` 与 `IHH` 共存提示风险。 |
| **效应功能目标冲突** | `MOD:ENHANCEADCC` 或 `DE`/`DLE`/`SDIE`/`GAALIE`/`GASDALIE` 与任意低效应特征（`LALA`、`LALAPG`、`TM`、`PVA-ΔG236`、`LALAGA`、`D265A`、`G236R/L328R`、`IgG1σ`、`L235E`、`P329A/S/R`、非 Asn `N297`、`S298P`、非 Ser/Thr `T299`、或明确 IgG4 Fc）并存时报冲突。`S267E/L328F`（`SELF`）与静音设计并存时报 `SELF-EFFECTOR-CONFLICT`。 |
| **HexaBody 与 C1q/CDC 冲突** | `E430G` / `E345R` 与 C1q 降低位点（`K322A`、`P329G` 或 IgG1 上的 `P331S`；注意 IgG4 参考原生即为 `S331`）或 IgG4 背景并存时报 `HEXABODY-CDC-CONFLICT`。 |
| **N297 糖基化图元判定** | 通过可靠 EU 297 映射读取 CH2 实际连续三联体（`N-X-S/T`，排除 `X=P` 如 `NPT`，保留 `NGTP`）：WT 显示 1 个糖链图标，`N297A/D/Q` 与 `T299A` 自动隐藏为 0；显式 `!` 修饰符优先隐藏。 |
| **dsFv / ds-scFv 位点审查** | 仅对唯一双向配对的 `VH/VL` 对检查精确 Kabat 位点（`44/100` 或 `105/43`，`44A` 或 IMGT `44` 不可替代），报告后端定位的实际残基与提议二硫键状态。 |
| **IgG4 铰链与末端状态** | 核查成对 IgG4 铰链是否出现单侧 `S228P`；KiH/ART-S3 背景的 IgG4 CH3 `R409` 提示可评估 `R409K`；区分 `K447` 在链末位、融合链内部、观测缺失与已记录删除（`K447del` / `GKdel`）。 |
