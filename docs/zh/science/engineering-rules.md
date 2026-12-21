# 抗体工程规则与审查详解

本页按抗体工程中常见的实际问题，说明 MultiAb Toolkit 的处理逻辑。每个主题先讲**为什么容易出错**，再讲**工作台怎么处理**，最后用**真实分子**对照。操作步骤见[序列导入与工程编辑](/zh/guide/sequences-and-engineering)；参考序列来源与编号绑定见[参考序列与编号体系](/zh/science/references-and-numbering)。

> [!IMPORTANT]
> **科学边界声明**：构型图中的二硫键、糖链与突变标记仅表示输入声明或序列/参考推断。具体成键、糖型占有率、结合亲和力、ADCC/CDC 与层析纯化表现均需实验验证。预设详情中的临床实例与专利公开号仅作检索溯源，**不构成 FTO（自由实施）法律意见**。

**按问题找章节**

| 你遇到的问题 | 章节 |
| --- | --- |
| 链上第几位、EU 编号、交界处改 1–2 个残基 | [1](#position-and-junction) |
| IgG1 / IgG4 的 Fab 键、CrossMab、游离 C220、F(ab′)₂ | [2](#disulfides-and-crossmab) |
| KiH、电荷对、cFAE 的配对与错配 | [3](#heterodimerization) |
| dsFv 二硫键 | [4](#dsfv) |
| Protein A / L、FcRn、ADCC / CDC、C 端 K447 | [5](#joint-review) |
| VH 还是 VHH、可变域边界被切错 | [6](#vh-vhh) |
| 工程预设、临床实例与专利依据 | [7](#catalog-evidence) |

## 1. 「链上第几位」不等于「参考编号」：位置、编号与交界编辑 {#position-and-junction}

**为什么容易出错**
同一个半胱氨酸，在融合链里是第 213 位，在 EU 编号里却是 C220。换一个信号肽、改一个 CDR 的长度、加一段融合前缀，物理位置都会变，而参考编号不变。把两者混用，突变位点、二硫键和 CDR 高亮都会错位。

**工作台怎么处理**

- 物理链位置、域内位置与 EU / Kabat / IMGT 参考编号分开保存和显示，定义见[参考序列与编号体系](/zh/science/references-and-numbering)。
- 序列被改动后，原编号是否仍然适用，由「编号与序列是否一致」的四种状态判断（同页说明）。
- **可变域—恒定域（V–C）交界编辑**。真实构建体常在 `VL–CL`、`VH–CH1` 或 CrossMab 的 `VL–CH1` 交界处改 1–2 个残基，例如 CH1 起点是 `ASTKGPS` 还是 `STKGPS`。选中交界后，在右侧 **修饰 → 其他** 的 **可变域与恒定域连接处** 中可以：
  - **替换恒定域起始残基**；
  - **在恒定域之前插入**；
  - **删除恒定域起始残基**。

  每次操作 1–2 个标准氨基酸。需要相邻、未拆分的 VH / VL 与 CH1 / CL，恒定域基准能确定，且序列证据没有冲突，否则该区域不可编辑并提示原因。
- 编辑后，恒定域里的参考半胱氨酸仍落在各自的 EU 编号行上（物理位置随之位移），Fab 与 CrossMab 臂的二硫键端点会自动重算。**重置**可还原到编辑前的序列。
- 插入未配对的 Cys 或 Pro 时会给出警告：前者可能形成意外二硫键，后者可能改变肘部柔性。

**真实分子对照**
Faricimab 的 Ang-2 短链：上铰链 `EPKSC` 转移到链尾，末端半胱氨酸的物理位置是 **C213**，对应 **EU C220**（详见下一节）。

> 依据与测试：`packages/core/src/junction-sequence.test.ts`（插入 / 替换 / 删除、重开项目、还原、二硫键端点重算）。

## 2. 二硫键与 CrossMab：IgG1、IgG4 与 F(ab′)₂ 的真实差异 {#disulfides-and-crossmab}

**为什么容易出错**
不同亚型的 Fab 键位置不同，CrossMab 又把 CH1 与 CL 互换。按「长度对半切」或「照搬 IgG1 的位置」去推断，会把二硫键连错，或把铰链残基误判成缺失。

**工作台怎么处理**

### IgG1、IgG4 与轻链的 Fab 键

| 重链 | 重链上的 Fab 键位 |
| --- | --- |
| **人 IgG1 / IgG1(REM)** | 上铰链 `EU C220`（`EPKSC`） |
| **人 IgG4** | `CH1 EU C131`（上铰链 `EU 220` 为 Gly） |

轻链一侧与重链亚型无关，只取决于轻链类型，二硫键位点都是 `C214`：**Cκ** 的 `C214` 是末端残基（`…FNRGEC`）；**Cλ1–3,7** 的 `C214` 是倒数第二位（`…VAPTECS` / `…VAPAECS`，其后还有 `S215`）。

两种亚型的重链之间默认都是 **2 条铰链 H–H 桥**。IgG4 的 `S228P` 稳定铰链构象，**不会**新增第三条二硫键。

### CrossMab 上铰链转移（以 Faricimab Ang-2 臂为例）

<ScienceDiagram name="crossmab-hinge" />

以公开专利 `WO2025128706A1`（SEQ ID NO 1 & 3）的 Faricimab Ang-2 臂为例，上铰链 `EPKSC`（5 aa）并不是「按长度对半切」，而是完整随 `CH1` 转移到短链：

| 交叉臂链（N→C） | 可变区 → 恒定区接点 | 恒定区尾部去向 | 臂内链间 S–S 端点 |
| --- | --- | --- | --- |
| **长链 `ANG2-HC`**（463 aa） | `…VTVSS│ASVAAP…`（VH 1–129 接 κ CL 130） | `…FNRGEC│DKTHTCPPC…`（237 起经剩余核心铰链接 Fc） | κ CL 末端 Cys（链位置 **236**） |
| **短链 `ANG2-LC`**（213 aa） | `…LTVL│SS│ASTKGPS…`（VL 1–108、肘部短接头 `SS` 109–110、CH1 111 起） | `…DKKV│EPKSC`（CH1 至 208，转移上铰链 **209–213**，链止） | 转移片段末端 Cys（链位置 **213** = **EU C220**） |

- **短肘部接头规则**：在 `VL–CH1` 交叉臂中，VL 止于 FR4 末端（如 IMGT 127 的 K/L），交界处的 1–2 个 Gly/Ser 残基单列为 `L`。后接 `ASTKGPSVFPLA` 记为插入（CH1 从 EU 118 编号），后接 `STKGPSVFPLA` 记为对 A118 的替换（CH1 从 EU 119 编号）。
- **IgG4 CrossMab**：铰链保留在 Fc 长链（`ESKYG…`），无需转移 `EPKSC`（如 `US20220227876A1` 抗 RANK 交叉臂，短链止于 CH1 `…DKKV`）。
- **序列抽屉去重展示**：当 `H` 的局部缺口与已验证的 CrossMab 上铰链转移记录一致时，序列抽屉与 PDF 按「上铰链转移」说明一次，不把 `EU 216–220` 误报成五处独立删除。

### 没有轻链的臂：游离 C220 与 Fab 键同步

`VHH-Fc`、`Fc`、`Fab-scFv-Fc` 的 scFv 臂等没有轻链伙伴的 IgG1 链，如果保留 `EPKSC`，应检查可能未配对的 `C220`。工作台提供两个仅对 `IgG1 / IgG1(REM)` 开放的预设：

- `C220S`：把 `EU C220` 换成 Ser（如 Envafolimab 的 `EPKSSDKTHTCPPCPA`、Zanidatamab B 链）。
- `H-upper-del`：删除 `EU 216–220`（`EPKSC`）。若所提供的铰链已缺少这些残基，或编号无法核实，则拒绝编辑并提示「输入铰链序列的起始处缺少 EU E216–C220，或这些位点尚待验证」。

对所选臂应用预设若会移除 Fab 配对并孤立 CL C214，工作台以 `UNPAIRED-CL-C214` 阻止操作。可单独选择无 CL 的臂。旧项目移除预设时仅在原记录及端点仍有效时恢复原键。

### 没有 Fc 的双臂分子：F(ab′)₂ 铰链二硫键

由 4 条链（2 条 `VH–CH1–铰链` + 2 条 `VL–CL`）组成、不含 CH2 / CH3 的 F(ab′)₂，两条重链之间的铰链二硫键同样会被推断：在两条重链铰链的 **EU C226** 与 **C229** 各给出一条**预测**的 H–H 键，来源标注为 `Paired F(ab′)₂ hinges`。 新模板保留至 EU G236，仅末端无 CH2 时检查至多 24 aa 的铰链。

只有同时满足以下条件才会给出：两臂是同一参考亚型（IgG1 或 IgG4）、Fab 配对唯一、两处半胱氨酸都存在。混合亚型、缺少 C226 / C229，或末端片段无法识别时，只提示复核，不会猜测。

**真实分子对照**
Faricimab（IgG1 KiH CrossMab，CH1–CL）、`US20220227876A1` 抗 RANK 交叉臂（IgG4）、Envafolimab（VHH-Fc + `C220S`）。

> 依据与测试：`packages/core/src/fc-engineering.test.ts`（上铰链预设与 Fab 键同步、再次移除时恢复）、`apps/sequence_service/test_api.py`（F(ab′)₂ 铰链二硫键与复核提示）、`apps/sequence_service/test_eu_numbering.py`（`C220S` / `H-upper-del` 识别）。

## 3. 异源二聚化平台与隐蔽的错配陷阱 {#heterodimerization}

**为什么容易出错**
KiH 的工程二硫键只有一对 Cys，放错链或缺一侧，Fc 就不能可靠配对。电荷对依赖背景残基，而同一个 EU 位点在不同同种异型和亚型里的原生残基并不相同，用单一起点字母去写突变，容易把原生差异误当成突变，或漏掉配对。

**工作台怎么处理**

- **Knobs-into-Holes（KiH）**：Knob `T366W`（可选工程键 `S354C`）配 Hole `T366S/L368A/Y407V`（可选工程键 `Y349C`）。导入序列时同时兼容**反向**二硫键（`Y349C` 在 knob 侧、`S354C` 在 hole 侧），以及搭配 `DD–KK`、`ART-S3`、`ZW1`、`EW-RVT` 的 `S354C/Y349C` 互补对。
- **KiH 二硫键审查**：只在你选择了该设计时检查。要求 `S354C` 与 `Y349C` 能唯一对应到**不同的两条链**，并且两条链带有互补的 KiH 或电荷设计。如果一侧缺少 Cys，或两个 Cys 落在同一条链上，会提示「未能唯一确认配对」；找到唯一配对时会注明正向或反向设计，并说明连接尚未确认（除非有残基证据支持）。
- **电荷对按背景显式分型**：EU 356 在 G1m1 是 `D356`、在 nG1m1 / IgG4 是 `E356`；EU 409 在 IgG1 是 `K409`、在 IgG4 是 `R409`。因此 `DD–KK` 被拆成 `DDKK-pos-D/E` 与 `DDKK-neg-K/R`，`ART-S3` 被拆成 `ARTS3-pos-D/E` 与 `ARTS3-neg`，不再使用含糊的 `D/E356K` 记法。完整的 `DD–KK` 签名优先于同号的 `ART-S3` 子集。
- **cFAE（控制性 Fab 臂交换）**：`cFAE-IgG1` 为 `F405L` / `K409R`；`cFAE-IgG4` 在被选的一侧写入 `F405L+R409K`，**对侧必须保留参考的 `F405 / R409`**，工作台不会自动写入 `S228P`。KiH / ART-S3 背景下的 IgG4 CH3 若仍是 `R409`，会提示评估 `R409K`。
- **CrossMab 的 Fc 必须能异源配对**：两条 Fab 臂都做了交叉会提示 `CROSSMAB-SYMMETRY`；存在交叉臂，但 Fc 没有互补的异源二聚设计时提示 `CROSSMAB-FC-PAIRING`。互补的定义是：IgG1 一侧 `F405L`、另一侧 `K409R`；IgG4 一侧 `F405L+R409K`、另一侧野生型。两侧都是野生型、两侧都是双突变，或混用 IgG1 与 IgG4 的角色，都会提示。
- **其他平台**：`ZW1`、`EW-RVT` 仅在完整的互补角色都命中时才用于自动 Fc 配对；只命中一侧时给出 `fc_pairing` 复核提示。

**真实分子对照**
Faricimab（Gallery）：KiH + 工程二硫键（`S354C` / `Y349C`），Fc 带 `LALAPG` 与 `IHH-AAA`，是 CrossMab 的 Fc 需要异源配对的典型例子。

> 依据与测试：`packages/core/src/engineering-review.test.ts`（KiH 二硫键审查、cFAE 互补角色、ZW1 + `S354C/Y349C`）、`packages/core/src/fc-sequence.test.ts` 与 `apps/sequence_service/test_eu_numbering.py`（电荷对分型）。

## 4. dsFv：稳定 Fv 的二硫键设计 {#dsfv}

**为什么容易出错**
dsFv（以及 ds-scFv）依赖 VH 与 VL 之间引入的一对 Cys，位置必须落在精确的 Kabat 位点上。一个插入码（如 `44A`）、一个换了体系的编号（IMGT `44`），都会让「第 44 位」指向另一个残基。

**工作台怎么处理**

- **序列导入时的识别**：后端会识别 VH44–VL100 与 VH105–VL43 两对位点，以「预测」证据记录；scFv 内部为链内键，Fv 分链时为链间键。
- **网页里的 dsFv 预设与审查只管理 VH44 / VL100 这一对**：预设为 `VH H44C (Kabat)` 与 `VL L100C (Kabat)`。
- **只认精确的 Kabat 位点**：只在序列已有「已验证的 Kabat 编号」时才允许编辑。编号过期、缺失、只有插入码位点，或只有 IMGT 编号，都会被拒绝，并且不会留下半截编辑。
- **审查只针对唯一配对的 VH / VL**：报告后端定位到的实际残基和建议的二硫键状态。
- **移除时还原框架残基**：
  - 由工作台应用的编辑，移除后恢复为所选参考框架的残基；切换 κ / λ 时，已应用的 VL 框架编辑会跟着重映射。
  - 导入的序列里**本来就带 Cys** 时，工作台并不知道原来是什么残基，因此移除时要你**从短列表里选一个还原残基**：VH 为 `G / A / E / R / S`，κ 型 VL 为 `Q / P / G`，λ 型 VL 为 `G / T / S`。

> 依据与测试：`packages/core/src/fr-sequence.test.ts`（精确 Kabat 位点、拒绝过期 / 插入码 / 仅 IMGT 证据、导入 Cys 的还原、κ ↔ λ 切换）、`packages/core/src/engineering-review.test.ts`（dsFv 位点审查）、`apps/sequence_service/test_recognize.py`（两对位点的识别）。

## 5. 效应功能、纯化、半衰期与 C 端加工的联合审查 {#joint-review}

**为什么容易出错**
一个 Fc 上的突变常常同时影响几件事：同一位点既关系 Protein A 纯化，又关系 FcRn 半衰期；想增强 ADCC 的设计里又混进了静音突变；C 端的 `K447` 是否会被切掉，取决于它是不是链的末端。这些联动单看序列很难发现。

**工作台怎么处理**
所有审查规则都遵循**只提示、不拦截**的原则，并分为 **警告** 与 **信息** 两级。

### 同链 EU 435 互斥
`RF`（`H435R/Y436F`）与 `IHH-AAA`（CH3 含 `H435A`）在同一条链上争用 EU 435，直接编辑时会被阻止。导入时若 `RF` 与 CH2 的 `I253A/H310A` 并存，保留实测位点，并警告该组合不完整。

### Protein A 与 Protein L 结合
- 双侧 `RF`：提示 Fc 介导的 Protein A 结合预计丧失；单侧 `RF`：显示对侧的 `H435/Y436`。
- 读取 ANARCI 胚系：`IGHV3` 家族的 VH / VHH 可能贡献独立的可变区 Protein A 结合（实际取决于所用配基）。
- `IGKV1 / 3 / 4` 轻链预期结合 Protein L；`IGKV2` 与 `IGLV` 不在其内。
- `IgG3` 不做 Protein A 推断。

### FcRn
- 只有 EU 签名完整确认时，才说明 `YTE`、`LS`、`QL`、`N434A`（延长半衰期）或 `IHH-AAA`（缩短半衰期）的用途。
- 成对 Fc 两条链的 FcRn 设计不一致时，报 `FCRN-ASYMMETRIC`。
- 同链 `RF` 与 `N434S/A` 并存，提示复核 FcRn 结合；`YTE` / `LS` 与 `IHH` 共存，提示风险。

### 效应功能目标冲突

LPLIL（F243L/R292P/Y300L/V305I/P396L）归入 FcγR 结合与 ADCC 增强组。
- **增强类**（`MOD:ENHANCEADCC`，或 `DE`、`DLE`、`SDIE`、`GAALIE`、`GASDALIE`、`LPLIL`）与任一**低效应特征**并存时报冲突。
- 低效应特征包括：`LALA`、`LALAPG`、`TM`、`PVA-ΔG236`、`LALAGA`、`D265A`、`G236R/L328R`、`IgG1σ`、`L235E`、`P329A/S/R`、非 Asn 的 `N297`、`S298P`、非 Ser/Thr 的 `T299`，以及明确的 IgG4 Fc。
- `S267E/L328F`（`SELF`）与静音设计并存时，报 `SELF-EFFECTOR-CONFLICT`。

### HexaBody 与 C1q / CDC
`E430G` / `E345R` 与 C1q 降低位点（`K322A`、`P329A/G`，或 IgG1 上的 `P331S`）或 IgG4 背景并存时，报 `HEXABODY-CDC-CONFLICT`。注意 IgG4 参考序列本身就是 `S331`。

### N297 糖链图元
通过可靠的 EU 297 映射读取 CH2 实际的连续三联体（`N-X-S/T`，排除 `X=P`，如 `NPT`；保留 `NGTP`）：野生型显示 1 个糖链图标；`N297A/D/Q` 与 `T299A` 自动隐藏为 0；显式的 `!` 修饰符优先。

### IgG4 铰链
核查成对 IgG4 铰链是否出现单侧 `S228P`，并提示复核二硫键连接与 Fab 臂交换。

### C 端 `K447`：链末端与融合链内部不同
常规 IgG 的重链止于 CH3，末端 `K447` 常被羧肽酶切除，所以工作台提示「`K447` 位于 C 端，可能被加工」。但当重链 C 端还接着接头与 scFv 等融合模块时，`K447` 是**链内部**的残基，不存在被切除的问题。因此工作台严格区分四种情况：

| 情况 | 说明 |
| --- | --- |
| 链末端 | 提示可能被加工 |
| 融合链内部 | 提示该位点位于链内部 |
| 实测缺失 | 说明所给序列的 C 端没有 `K447` |
| 已记录的删除 | 来自 `K447del` / `GKdel` 预设 |

对已缺少相应残基的序列应用删除预设时，提示会写明缺失位点：`K447del` 提示 CH3 末端缺少 EU K447 或尚待验证，`GKdel` 提示 CH3 末端缺少 EU G446/K447 或尚待验证。其他预设仍提示后端 EU 编号未能核实全部参考残基。测试：`packages/core/src/fc-sequence.test.ts`。

**真实分子对照**
Dupilumab（Gallery）采用 C 端赖氨酸已切除的参考重链，并记录为 `K447del`；Ivonescimab 的重链在 CH3 之后还接着接头和 scFv，`K447` 位于链内部，而不是链末端。

> 依据与测试：`packages/core/src/engineering-review.test.ts`（K447 的末端 / 缺失 / 内部三种读取、IgG4 铰链与 FcRn 签名、KiH 与 cFAE），`packages/core/src/fc-engineering.test.ts`（预设组合与冲突）。

## 6. VH / VHH 分类与融合边界恢复 {#vh-vhh}

**为什么容易出错**
一个没有轻链伙伴的可变域，既可能是 VH，也可能是骆驼科的 VHH，序列上的差别很小。边界上也有坑：如果直接按 HMM 比对的起点去切，可能丢掉可变域开头的 1–3 个残基，也可能把接头最后的 `S` 误当成下一个域的一部分。

**工作台怎么处理**

### VH / VHH 决策树

<ScienceDiagram name="vh-vhh-tree" />

针对高置信、完整、且无已解析 VL 伙伴的 `VH` 候选域，识别器结合 HMM、IMGT hallmark 位点（`42 F/Y`、`49 E/Q`、`50 R/C`、`52 G/F/L/S`、`118 R`）与链结构执行分级判定（已配对的常规 `VH–VL` 保持不变）：

| 规则层级 | 触发条件 | 判定结果 | 是否要求人工复核 |
| --- | --- | --- | --- |
| **确定 VHH** | 命中 VHH HMM profile，或满足严格 IMGT 证据（42/49/50/52 四个 FR2 位点至少命中 3 处） | `VHH` | 否（保留检测置信度） |
| **羊驼证据** | 全链导入时，HMM 与 V 胚系均匹配羊驼，或独立及融合单域具有羊驼 HMM 与无插入码的 R118。相邻 CH1 或 CL 另行判断。 | VHH 候选 | 需复核。编辑器单域刷新时，HMM、V、J 三项均匹配羊驼的 VH 也需复核。 |
| **`contextual`** | 独立或融合单域的 FR2 同时命中 42 和 50，或 R118 至少伴随一个 FR2 特征。S118 需有羊驼 HMM 支持。 | VHH 候选 | 需复核 |
| **`topology`** | 较弱或无 hallmark，但通过已识别的 3–40 aa 接头连接至 Fab/Fc，或可变域直接位于已识别 Fc 铰链之前 | `VH`（待复核） | **是** |
| **`constant_junction`** | 与相邻 `CH1` 或 `CL` 间隔 ≤3 aa，同时满足严格/宽松 IMGT 证据或 HMM+V 均为 alpaca | 保留 `VH` | **是** |

### 可变域 N 端与标准接头的边界恢复

1. **N 端包络恢复**：对高置信（`E-value ≤ 1e-8` 且模型覆盖率 `≥ 0.8`）的非拆分 `VH`、`VL`、`VHH`，若 HMM 比对起点跳过了模型的前段，可在 `max(上游命中终点, HMM 包络起点)` 范围内向 N 端恢复 `1–3` 个残基（不超过跳过的模型位点数），原始比对坐标保存在 `junction_adjustment`。
2. **标准接头优先保护**：若已精确匹配仓库中的标准接头（G/S 或 GKPGS 重复、EAAAK 重复、单个 G3–5S、Whitlow 218、AP、DVD 接头），优先保留最长的标准接头切点。例如标准接头后的 `IQLTQ` / `QVLTQ` 缺少 IMGT 第 1 位时，接头末端的 `S` 仍归属接头。
3. **CH3 尾段保护与末端接头**：参考支持的 CH3 尾段（`SLSPGK` / `SLSLGK`）在下游接头前受保护；类似 Ivonescimab 重链 C 端 scFv 后的κ 接头（`R`、`RT` 或 `RTVA`）在 VL 唯一配对且 FR4 末端匹配时会独立保留为 `L`，不影响模块数与布局。

**真实分子对照**
NbALFA（羊驼证据复核）、Ozoralizumab（IMGT `R118`）、Caplacizumab（严格位点）、Envafolimab（VHH-Fc + `C220S`）、Sonelokimab（三段串联 VHH）。评测结果见[识别基准与已知局限](/zh/science/benchmarks)。

## 7. 工程目录复核记录 {#catalog-evidence}

SELF、HEXABODY-E430G 和 HEXABODY-E345R 的新应用与序列识别只支持 IgG1 和 IgG1(REM)。打开项目时保留历史声明和原序列。AbML 无 ASEQ 时也检查同域冲突，例如 ZW1、EW-RVT 的两种角色，K447del 与 GKdel，以及占用相同位点的效应功能组合。不同链可分别声明互补角色。

下表按 2026-12-17 查阅的 Google Patents 著录信息和事件记录整理。机构为申请时记录，后续转让单列。当前权利人、各国登记状态及权利要求覆盖范围未独立确认。期限为网页预计或调整后日期。PCT 公开没有统一的各国到期日。日期不能用于判断自由实施。

| 项目 | 公开号 | 申请机构 | 最早优先权 | 申请日 | 预计期限 | 定位或备注 |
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

- **直接序列依据**。WHO [拟议 INN 120，第 90–91 页](https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/pl120.pdf#page=90)与 GSRS 54534MX6Z9 的 Teclistamab 两条重链均满足 FALA 和完整 IgG4-PAA。仓库独立全链 v3 的 Ixekizumab 在 228 为 P，234/235 仍为 F/L。仅有 S228P 不足以确认 PAA。[FDA 第 2–3 页](https://www.accessdata.fda.gov/drugsatfda_docs/nda/2023/761345Orig1s000ChemR.pdf#page=2)将 Elranatamab 列为 IgG2。Sintilimab 和 Talquetamab 未取得本次逐位确认，IgG4-PE 的 Tralokinumab 与 Teprotumumab 衍生物同样留空。
- [WHO 拟议 INN 121，第 44–46 页](https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/pl121.pdf#page=44)与独立全链 v2 支持 Glofitamab 的 KiH 和配对半胱氨酸。实际成键需实验核实。[FDA 第 13 节](https://www.fda.gov/media/157556/download#page=33)支持 Sotrovimab 的 LS。本次未核实 Emactuzumab 的 KiH 或 Vilobelimab 的 LS，故不列为实例。
- **文献与相关技术**。[Oganesyan 2008](https://journals.iucr.org/d/issues/2008/06/00/mh5013/index.html)和上表图 32 直接描述 Fc-TM。[WO2006019447](https://patents.google.com/patent/WO2006019447A1/en)与 [US7704497](https://patents.google.com/patent/US7704497B2/en)未用作该组合的直接依据。[US5834597](https://patents.google.com/patent/US5834597A/en)涉及 IgG2，其 2016-05-20 预计日期不适用于 IgG4 FALA。两件 Scotgen 文献的登记链无依据归给 Winter/MRC。N434A 两件仅作相关技术索引。[Stavenhagen 2007](https://pubmed.ncbi.nlm.nih.gov/17875730/)提供研究背景。[FDA 第 19 页](https://www.accessdata.fda.gov/drugsatfda_docs/nda/2020/761150Orig1s000ChemR.pdf#page=19)与目录的五个位点未完全对应，暂不列 Margetuximab。
- **逐件日期**。另见 YTE [US7658921](https://patents.google.com/patent/US7658921B2/en) 2022-01-17，P329G [EP2691417](https://patents.google.com/patent/EP2691417B2/en) 2032-03-27，KiH [US7695936](https://patents.google.com/patent/US7695936B2/en) 2016-12-21 和 [US8216805](https://patents.google.com/patent/US8216805B2/en) 2015-03-01。dsFv 日期仅关联该 Fab 融合构型。

### 序列审查的证据边界

- VH/VL 间先识别标准接头和克隆侧翼（VL 后 R、RT、RTV、RTVA，VH 后 ASTK）。双向均接受同时含 G 和 S 且仅含这两种残基的 4–100 aa 接头。同链自动配对另要求至少 12 aa。其他候选长 5–35 aa，至少三种残基，GSTAPEKQDRNH 占比 ≥85%，FWYILVM ≤10%。边界划分保留全部残基。见 `test_scfv_boundary.py`、`test_recognize.py`。
- 逐链检查可变域 IMGT 23/104、恒定区参考 Cys 和已记录端点。保留 IgG4 S228 时提示交换风险，无 CL 的 IgG1 C220 提示复核。缺号、掩码和未解释 Cys 不能证明游离巯基。CH3 仅在唯一互补 C354/C349 时预测成键。无标签 VH/VL 也核查 [Kabat 44/100、105/43、100/50](https://patentimages.storage.googleapis.com/ba/bb/7c/d548a83574d635/US20210102001A1.pdf#page=37)。见 `test_disulfides.py`、`engineering-review.test.ts`。
- 同链检查 FcRn 组合与 E345R/E430G，同一 Fc 检查双侧 RF 与配对平台叠加。IgG1 cFAE 需两臂 EU 405/409 分别为 L/K 和 F/R。重叠位点以实际残基为准，不能据此量化半衰期。见 `fc-preset-rules.test.ts`、`fc-engineering.test.ts`。目录证据见 [Hale 等](https://pubmed.ncbi.nlm.nih.gov/39279104/) 和 [Namisaki 等](https://pubmed.ncbi.nlm.nih.gov/32182240/)，逐条关联见 `scripts/catalog-citations.json`。
- 相邻 CH2 和 CH3 同时具备 EU L309D/Q311H/N434S 才将 [DHS](https://pubmed.ncbi.nlm.nih.gov/31695028/) 纳入组合审查。[SEED](https://pubmed.ncbi.nlm.nih.gov/20299542/) 涉及 IgG/IgA 片段交换，仅对明确标注 `[MOD:OTHER,NOTE:SEED]` 的 CH3 检查平台冲突，不从单个替换推断。二者均不新增编辑预设。

- 无标签 dsFv 需唯一互配且同组 Kabat 两端均为 Cys。单侧 H100 或 L50 未找到配对时提示复核。显式标注的设计仍检查缺失端点。仅有 CH1 不能证明 C220 已配对。铰链 C226/C229 的真实配对还取决于链拷贝数，WT IgG4 S228 风险独立于键图显示。
- 同一条链的 LS 或 N434A 与 RF 组合只报告一次。双侧 H435R 单点不代表完整 RF。无序列时仅核查预设声明及相同 Fc 上的配对平台。LALAPG 和 P329G 的组合证据见 [Schlothauer 等](https://pubmed.ncbi.nlm.nih.gov/27578889/)，不将组合结果外推至单点。
- 回归用例见 `test_disulfides.py`、`test_scfv_boundary.py`、`test_recognize.py`、`engineering-review.test.ts` 和 `fc-engineering.test.ts`。

### RF 组合与 IgG4 证据

同链 RF 与 N434S/A 的组合触发一次 RF-FCRN-NEIGHBOR 警告。RF 单用不触发邻位警告，双侧 H435R 另行检查。[Namisaki 2020](https://doi.org/10.1371/journal.pone.0229027) 研究 IgG4 酸诱导聚集与 CH3 稳定性。单点 R409K 不能证明 cFAE 双突变配对。回归见 `engineering-review.test.ts`。

### 配对证据与冲突判定

- IgG1 和 IgG1(REM) 检查上铰链 C220。IgG4 转移 ESKYG 或 ESKYGP 需短链 CH1 末端与长链剩余铰链互补，仍检查 CH1 C131。IgG2/3 仅复核声明和完整接缝，保留原序列，不推定工程键。IgG3 的天然 R435 可触发 Protein A 提示，不标为 RF。见 `test_crossmab.py` 和 `abml-render.test.ts`。
- C226、C229 逐位检查对侧 Cys 或已有键。VHH 在 IMGT 27–55 和 105–117 各有一个未占用的额外 Cys，且无其他额外 Cys 时，仅提示一个候选域内键。这是保守筛选规则。Kabat VH100–VL50 只列为邻近 CDR 的实验候选。候选不写入已确认键。J 链与 CHS 的连接按常规处理，连接 H、CH3 或 CH4 时提示复核。见 `test_disulfides.py` 和 `engineering-review.test.ts`。
- 同域 N297A/G/Q 与 DE、DLE、GAALIE、GASDALIE、SELF、LPLIL-CH2 互斥。SELF 与上述激活型增强互斥，另复核序列中的 G236R/L328R。E345R 与 E430G 可共存，需复核溶液组装与补体活性。按真实位点检查 DHS 与 IHH-AAA、RF 与 N434S/A。见 `effector-conflicts.test.ts` 与 `fc-engineering.test.ts`。
