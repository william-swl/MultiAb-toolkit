# Fc 突变工作流与分组交互开发计划

## 1. 背景与目标

当前编辑器中，右侧 Inspector 的 `Modification` 标签页依赖已选中的 Fc 链（`fcChain`），用户必须先点击某个恒定区 domain 或手动选择 `Fc chain`，才能查看和启用 Fc 突变；且突变按「Fc function presets / Fc assembly / Glycosylation / Other modifiers」分散展示，缺少针对当前选中 domain 已施加突变的集中管理（单域移除、pair 同步移除、不对称对调）。

本期改造目标：

1. **未选中 domain 即可操作 Fc 突变**：无需先选中恒定区 domain，进入 `Modification` 面板并指定全画布 `Reference subclass` 后即可直接添加或移除 Fc 突变。
2. **按功能默认分组**：统一组织为 `Disulfide`、`FcRn`、`Effector function`、`KiH / Heterodimerization`、`CrossMab`、`Others` 六个功能分组。
3. **未选中时的全画布智能应用**：直接添加 Fc 突变时自动作用于画布中所有 Fc 单元；不对称突变（如 `KiH`、`KiH disulfide`、`Charge pair`、`RF`）按预期在每个 Fc pair 两侧不对称分配。
4. **选中 domain 时的精细管理**：顶部集中列出当前 domain（及其 pair）已施加的 Fc 突变，支持**移除单个**、**移除 pair** 与**对调（不对称突变）**。

---

## 2. 已确认的设计决策

| 决策项 | 确认方案 |
|---|---|
| 未指定 `Reference subclass` 时的行为 | 在未选中 domain 时提供全画布 `Reference subclass` 选择器；**必须由用户手动先选定 subclass（IgG1 / IgG1 REM / IgG4）** 后才可启用序列级 Fc 突变（不自动静默设默认亚型）。 |
| 功能分组与纳入项 | - `N297A` / `N297Q` / `N297G` 归入 **Effector function**（取消单独 `Glycosylation` 分组）。<br>- 新增 **KiH 工程二硫键**（`S354C` / `Y349C` 成对突变）并归入 **KiH / Heterodimerization**。<br>- `Positive / Negative charge` 电荷对归入 **KiH / Heterodimerization**。<br>- **CrossMab** 分组整合现有 Fab 臂交换操作，列出画布中可交换的 Fab 臂并支持直接交换/还原，与 `Info` 面板保持同一份数据与行为。 |
| 不对称突变默认分配规则 | - **KiH**：pair 第一条链加 `KIH-knob`（T366W），第二条链加 `KIH-hole`（T366S/L368A/Y407V）。<br>- **KiH disulfide**：若该 pair 已有 KiH，自动对齐已有侧（Knob 链配 `S354C`，Hole 链配 `Y349C`）；否则第一条链 `S354C`、第二条链 `Y349C`。<br>- **Charge pair**：第一条链 `+`，第二条链 `_`。<br>- **RF（H435R/Y436F）**：若该 pair 已有 KiH，默认加在 **Hole 链**；否则默认加在 pair 的第一条链（选中后可一键对调）。<br>- **孤立单 Fc 链**（未配对成 pair）：允许加默认主侧（`KIH-knob` / `S354C` / `+` / `RF`），并在提示文案中标明该链未配对。 |
| 选中 domain 时下方分组列表的交互 | 下方仍展示**全部分组与突变**；新增操作默认作用于**当前所在 Fc pair**（对称加双侧，不对称按当前侧/对侧或已有 KiH 侧向分配；若当前链孤立则仅作用于当前链）。单域移除、pair 移除与不对称对调统一在顶部「Applied Fc mutations」区完成。 |

---

## 3. 功能分组与突变目录

| 分组 | 条目 | 目标域 | 类型 / 对称性 | 残基签名（EU）或 AbML 标记 | 适用亚型 / 说明 |
|---|---|---|---|---|---|
| **Disulfide** | `S228P` | `H` | 序列级 · 对称 | `S228P` | 仅 IgG4 铰链稳定化 |
| | 域间提议二硫键 (`Add / Remove S–S`) | 任意非 split 域 | 拓扑级 · 选中域交互 | 链间 `disulfides` + `designedDisulfides` | 选中 domain 后选择另一条链的 domain |
| **FcRn** | `YTE` | `CH2` | 序列级 · 对称 | `M252Y/S254T/T256E` | IgG1 / IgG1 REM / IgG4 |
| | `LS` | `CH3` | 序列级 · 对称 | `M428L/N434S` | IgG1 / IgG1 REM / IgG4 |
| **Effector function** | `LALA` | `CH2` | 序列级 · 对称 | `L234A/L235A` | IgG1 / IgG1 REM（与 `LALAPG` 互斥） |
| | `LALAPG` | `CH2` | 序列级 · 对称 | `L234A/L235A/P329G` | IgG1 / IgG1 REM（与 `LALA`/`P329G` 重叠位点互斥） |
| | `P329G` | `CH2` | 序列级 · 对称 | `P329G` | IgG1 / IgG1 REM / IgG4 |
| | `FALA` | `CH2` | 序列级 · 对称 | `F234A/L235A` | 仅 IgG4 |
| | `N297A` / `N297Q` / `N297G` | `CH2` | 序列级 · 对称 | `N297A` / `N297Q` / `N297G`（带 `!` 去糖基标记） | 三者互斥，IgG1 / IgG1 REM / IgG4 |
| **KiH / Heterodimerization** | `KiH` | `CH3` | 序列级 · 成对不对称 | `KIH-knob` (`T366W`, `>`) ↔ `KIH-hole` (`T366S/L368A/Y407V`, `@`) | IgG1 / IgG1 REM / IgG4 |
| | `KiH disulfide` | `CH3` | 序列级 · 成对不对称 | `KIH-S354C` (`S354C`) ↔ `KIH-Y349C` (`Y349C`)，关联 `@MultiAb:kihDisulfide=S354C/Y349C` | IgG1 / IgG1 REM / IgG4；序列高亮归类为 `disulfide` |
| | `Charge pair` | `CH3` | 注解级 · 成对不对称 | `charge-positive` (`+`) ↔ `charge-negative` (`_`) | annotation-only，不依赖 subclass |
| **CrossMab** | Fab 臂交换列表 | `CH1` / `CL` | 结构交换 | 复用 `crossMabDetails` / `exchangeCrossMabArm` | 未选中时列出画布全部已识别 Fab 臂；选中 `CH1`/`CL` 时同步支持注释表单 |
| **Others** | `RF` | `CH3` | 序列级 · 单侧不对称 | `H435R/Y436F`（`NOPROTEINA`） | IgG1 / IgG1 REM / IgG4；Protein A 差异纯化 |
| | `K447del` | `CH3` | 序列级 · 对称 | `K447del` | 需为链的 C 端 CH3 |
| | 通用 modifiers & `ADC` | 选中域 / 全分子 | 注解级 | `^`, `*`, `>`, `@`, `+`, `_`, `!`, `ADC` | 保留高级手动微调能力 |

---

## 4. 行为规则与边界条件

### 4.1 Fc 单元（Fc Pair 与孤立链）识别
- 一条链若包含至少一个非 split 的 `CH2` 或 `CH3`，视为一条 **Fc 链**。
- 两条不同的 Fc 链若存在互相指向（或单向声明）的 `CH3`、`CH2` 或 `H` 配对（`partners`），构成一个 **Fc pair**（保留画布链序：`(chainA, chainB)`，满足 `chainA < chainB`）。
- 若某条 Fc 链没有与任何其他 Fc 链配对，则记为 **孤立 Fc 单元（standalone）**。
- 支持同一画布存在多个 Fc pair（如串联双 Fc 构建体）；同一条链若出现多个同类型域（例如双 `CH3`）且无法唯一确定目标域时，在未选中状态下跳过或提示需选中具体 domain。

### 4.2 未选中 domain 时的操作行为
- **Reference subclass 选择器**：
  - 汇总画布所有 Fc 链上 `CH1`/`H`/`CH2`/`CH3` 的 subclass：全空显示 `Not specified`，一致显示对应亚型，不一致显示 `Mixed`。
  - 切换 subclass 时，通过单步原子事务调用 `reviewFcSubclass` 更新所有 Fc 链；若存在冲突的已管理突变（如 IgG4 切 IgG1 时的 `S228P` / `FALA`），先聚合所有链的冲突项进行一次 `window.confirm` 确认后再执行。
- **添加 / 移除（Toggle）语义**：
  - **全部未应用** → 点击执行「添加」（`Apply` / `Apply all`）：一次性对所有 Fc 单元应用；任一目标因亚型不兼容、缺少已验证后端 EU 编号（supplied ASEQ）或 DSEQ 冲突而失败时，给出明确原因且不产生半成品状态（若所有单元均不可应用则按钮禁用并在 tooltip 说明原因）。
  - **部分单元已应用** → 点击默认「补齐至全部 Fc」（仅对尚未应用该突变的单元补加，避免覆盖已有侧向配置），同时按钮文案或提示清晰标明状态（如 `Apply remaining` / `Partial`）。
  - **全部 Fc 均已应用** → 点击执行「全部移除」（`Remove`），单步撤销可完整恢复。
- **不对称分配对齐**：
  - 添加 `KiH`：若 pair 中一侧已有 knob 或 hole，另一侧自动补齐互补侧；若均无，则 `chainA` 加 `KIH-knob`，`chainB` 加 `KIH-hole`。
  - 添加 `KiH disulfide`：若 pair 已有 `KIH-knob` / `KIH-hole`，则在 Knob 链加 `S354C`、Hole 链加 `Y349C`；否则 `chainA` 加 `S354C`，`chainB` 加 `Y349C`。
  - 添加 `RF`：若 pair 已有 `KIH-hole`，则优先加在 Hole 链；若仅有 `KIH-knob` 则加在对侧；若无 KiH 则默认加在 `chainA`。若该 pair 任一侧已有 `RF`，视为该 pair 已启用 `RF`（不再重复加到另一侧）。

### 4.3 选中 domain 时的「Applied Fc mutations」管理区
- 当选中的是 `H`、`CH2` 或 `CH3` 时，列出当前 domain 上已施加的所有 Fc 突变（含序列级 `@MultiAb:fcEdit` 与注解级预设）：
  - **移除单个（`Remove`）**：仅撤销当前选中 domain 上的该突变（若涉及 `KiH disulfide` 的 `@MultiAb:kihDisulfide` 注释且双侧均移除则同步清理）。
  - **移除 pair（`Remove pair`）**：当存在配对 domain 时启用，一次性移除当前 domain 及其 partner domain 上的对应突变（例如对称突变两侧一起移除；`KiH` 同时移除 knob 与 hole；`KiH disulfide` 同时移除 `S354C` 与 `Y349C`；`Charge pair` 同时移除 `+` 与 `_`）。
  - **对调（`Swap`）**：仅对不对称突变（`KiH`、`KiH disulfide`、`Charge pair`、`RF`）且存在配对 domain 时展示：
    - `KiH`：当前侧与对侧互换 `KIH-knob` ↔ `KIH-hole`（若仅单侧存在，则将该突变移到对侧并按原角色/互补角色正确切换）。
    - `KiH disulfide`：当前侧与对侧互换 `S354C` ↔ `Y349C`。
    - `Charge pair`：当前侧与对侧互换 `+` ↔ `_`。
    - `RF`：从当前侧移除 `RF`，同时添加到对侧 CH3。
  - **对侧单侧突变提示**：若当前选中的 CH3 未带 `RF`，但配对 CH3 带有 `RF`，在卡片中以只读摘要展示 `RF (on partner chain)`，并允许直接点 `Swap`（移到当前 domain）或 `Remove pair`（从对侧移除）。
- 当选中 Fc 链上的其他域（如 `VH`、`CH1`）或非 Fc 链域时：
  - 若在 Fc 链上，仍保留当前链的 `Reference subclass` 选择器与下方按当前 Fc pair 生效的突变分组列表；
  - 若在非 Fc 链上（如轻链 `VL`/`CL`），可提示“当前未选中 Fc 域”，下方仍允许切换或直接面向全画布 Fc 操作（或清晰标注当前作用域为 `All Fc`）。

### 4.4 Supplied ASEQ 与证据边界一致性
- 延续 [igg1-igg4-engineering-plan.md](igg1-igg4-engineering-plan.md) 中的严格证据原则：
  - 模板链（无 `ASEQ`）基于冻结参考序列投影编辑；
  - 导入 `ASEQ` 的链必须拥有已绑定且未过期的后端 EU 编号（`euByDomain`）才允许应用、移除或对调；
  - 每次批量添加、pair 移除或对调均为**单次 `edit()` 事务**，严格保证一次 `Undo` / `Redo` 完整回退或重放。

---

## 5. 模块设计与改动落点

| 层级 | 文件 | 具体改动 |
|---|---|---|
| **Core 预设与序列编辑** | [abml-presets.ts](packages/core/src/abml-presets.ts) | 新增 `KIH-S354C`、`KIH-Y349C` 预设定义；补充 `AbmlPresetGroup` 分组类型及互斥组 `['KIH-S354C', 'KIH-Y349C']`；确保 `visibleAbmlComments` 过滤内部元数据。 |
| | [fc-sequence.ts](packages/core/src/fc-sequence.ts) | 新增 `KIH-S354C`（`CH3`, `disulfide`, `S354C`）与 `KIH-Y349C`（`CH3`, `disulfide`, `Y349C`）序列规则；在应用/撤销时维护 `@MultiAb:kihDisulfide=S354C/Y349C` 或让 `engineering-review.ts` 兼容读取；导出单域已应用 fcEdit 查询辅助函数。 |
| | [chain-sequences.ts](packages/core/src/chain-sequences.ts) | `presetSites` 补充 `KIH-S354C` / `KIH-Y349C` 映射至 `disulfide` 高亮色。 |
| | [engineering-review.ts](packages/core/src/engineering-review.ts) | `kiHReview` 兼容通过 `KIH-S354C` / `KIH-Y349C` 触发的 KiH 二硫键复核（不破坏既有 `@MultiAb:kihDisulfide=S354C/Y349C` 手工注释）。 |
| **Core Fc 批量/成对编排（新增）** | `packages/core/src/fc-engineering.ts`<br>[index.ts](packages/core/src/index.ts) | 定义 `FcMutationGroup`、`FcMutationEntry`、`FcUnit`、`AppliedDomainMutation` 类型；实现：<br>- `FC_MUTATION_GROUPS`（6 个分组及元数据）<br>- `findFcUnits(molecule)`<br>- `reviewFcSubclassBatch(molecule, chains, subclass, euByDomain)`<br>- `planFcMutationAction(molecule, mutationId, scope, euByDomain)`（计算当前状态、禁用原因与目标新分子）<br>- `listDomainFcMutations(molecule, address)`<br>- `removeDomainFcMutation(molecule, address, mutation, mode, euByDomain)`<br>- `swapDomainFcMutation(molecule, address, mutation, euByDomain)` |
| **Python 序列服务** | [eu_numbering.py](apps/sequence_service/eu_numbering.py) | 在 `PRESET_RULES['CH3']` 中同步补充 `KIH-S354C`（`S354C`）与 `KIH-Y349C`（`Y349C`）识别规则，保证前后端对导入序列的识别一致。 |
| **Web Editor UI** | [editor.tsx](apps/web/src/editor.tsx) | 重构 `Modification` 标签页：<br>- 顶部上下文栏：未选中时展示全画布 Fc 作用域与全画布 `Reference subclass`；选中 Fc 链时展示所属链/pair 上下文与 subclass。<br>- 新增「Applied Fc mutations」面板（仅在选中 Fc 相关 domain 时显示，支持 `Remove` / `Remove pair` / `Swap`）。<br>- 6 个功能分组面板：`Disulfide`、`FcRn`、`Effector function`、`KiH / Heterodimerization`、`CrossMab`、`Others`（默认按功能分组展示，保留清晰的状态徽标与 tooltip）。 |
| | [crossmab-panel.tsx](apps/web/src/crossmab-panel.tsx) | 抽取可复用的 Fab 臂交换列表组件，供 `Modification` 的 `CrossMab` 分组（支持未选中 domain 时操作画布全部已识别 Fab 臂）与 `Info` 标签页共同使用。 |
| | [styles.css](apps/web/src/styles.css) | 新增已应用突变卡片（`.applied-mutations`）、分组折叠头、单删/pair 删/对调紧凑操作按钮与部分应用徽标样式，适配亮/暗主题与窄屏布局。 |

---

## 6. 开发顺序与测试验收矩阵

### 阶段顺序
1. **阶段 1 · Core 规则与编排引擎**：完成 `KIH-S354C`/`KIH-Y349C` 规则、`fc-engineering.ts` 批量/成对/对调事务 API 与 Python `eu_numbering.py` 同步，补齐核心单测。
2. **阶段 2 · Editor Inspector 重构**：实现未选中全画布操作、6 大功能分组、CrossMab 分组整合、选中 domain 已应用突变面板与亮/暗主题样式。
3. **阶段 3 · 浏览器与全量回归验收**：更新并运行 Vitest、TypeScript 类型检查、Python 序列服务单测以及真实浏览器验收脚本。

### 测试用例清单

| 编号 | 测试层次 | 覆盖场景与断言 |
|---|---|---|
| **U01** | Core 单测（[fc-sequence.test.ts](packages/core/src/fc-sequence.test.ts)） | `KIH-S354C`、`KIH-Y349C` 在 IgG1 / IgG1 REM / IgG4 模板及带后端 EU 编号的 supplied ASEQ 上的精确残基偏移、编辑/撤销往返与 `disulfide` 分类高亮。 |
| **U02** | Core 单测（`fc-engineering.test.ts`） | 未选中状态全画布批量设置 subclass（含混合亚型冲突汇总）；未选 subclass 时拒绝序列级突变但允许 annotation-only 电荷对。 |
| **U03** | Core 单测（`fc-engineering.test.ts`） | 未选中添加对称突变（`YTE` / `LALAPG` / `N297A` / `S228P` / `K447del`）覆盖单 Fc、串联双 Fc；再次点击全部移除；部分应用时点击补齐剩余 Fc。 |
| **U04** | Core 单测（`fc-engineering.test.ts`） | 未选中添加不对称突变：`KiH` 分配 Knob/Hole → 再加 `KiH disulfide` 自动对齐 Knob=`S354C` / Hole=`Y349C` → 再加 `RF` 自动落到 Hole 链；无 KiH 时 `RF` 落到第一条链；孤立单 Fc 链加默认主侧并返回未配对提示。 |
| **U05** | Core 单测（`fc-engineering.test.ts`） | 选中 domain 列出已施加突变：验证单域移除（另一侧保留）、pair 移除（两侧同清）、`KiH` / `KiH disulfide` / `Charge pair` / `RF` 对调，以及在无 `RF` 侧选中时对调把 `RF` 移过来。 |
| **P01** | Python 单测（`scripts/test-sequence-service.sh`） | `eu_numbering.py` 正确识别含 `S354C` / `Y349C` 的 CH3 序列，现有测试全部通过。 |
| **E01** | 浏览器验收（[verify-editor-browser.mjs](scripts/verify-editor-browser.mjs)） | 验证 6 个功能分组标题渲染；不选 domain 直接选全画布 `IgG1` → 一键加 `YTE`、`LALAPG`、`KiH`、`KiH disulfide`、`RF` → 断言两条重链 AbML 分别满足预期（RF 在 Hole 链、S354C 在 Knob 链、Y349C 在 Hole 链）。 |
| **E02** | 浏览器验收（[verify-editor-browser.mjs](scripts/verify-editor-browser.mjs)） | 选中 CH3 domain → 顶部显示已应用突变 → 执行 `Swap`（验证 Knob/Hole、RF 对调）、`Remove`（仅删当前域）、`Remove pair`（双侧同删）→ 验证单步 `Undo`/`Redo` 与序列面板高亮一致。 |
| **E03** | 浏览器验收（[verify-chain-downloads.mjs](scripts/verify-chain-downloads.mjs) & [verify-crossmab-browser.mjs](scripts/verify-crossmab-browser.mjs)） | 验证 CrossMab 分组在未选中状态下可执行 Fab 臂交换，链序列下载与 PDF 导出无回归。 |
