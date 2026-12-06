# 突变详情 Hover、信息透明化与工作区空间布局优化开发计划

## 1. 背景与目标

本轮改造围绕两大核心痛点——**简称/符号/元数据信息不透明**与**工作区面板空间分配失衡**——全量纳入用户提出的两项需求以及同类排查出的 13 项体验问题，共计 **15 项具体改造**：

### A. 突变详情 Hover 与信息透明化（8 项）
1. **突变简称 Hover 展示具体位点与功能说明（核心需求 #1）**：
   - 覆盖 **画布域图标**（含域内简称文字及 Knob `>` / Hole `@` / Charge `+`/`_` 图形）、**右侧 `Modification` 突变列表**、**顶部 `Applied mutations`** 以及 **左侧链选择芯片**；
   - 鼠标悬停时以统一浮层展示具体残基位点（EU / Kabat）与简短功能说明（如 `YTE` → `M252Y / S254T / T256E · Enhances FcRn binding and extends half-life`）。
2. **修复禁用按钮与原始符号按钮 Hover 失效、统一提示样式**：
   - 将 `Modification → Others` 中的 `* > @ + _ !` 按钮、`AppliedMutation`、`FrMutation` 与序列面板的 `+ Add domain / Edit / Delete` 禁用态全部包裹可聚焦/可悬停的提示容器，消除浏览器吞掉 `disabled` 按钮 hover 的问题；移除冗余原生 `title`，统一走自定义 `.button-hint` 浮层。
3. **解除全局 `ButtonHints` 112 字符硬截断并支持多行富文本结构**：
   - 让结构化突变详情与长禁用说明支持多行展示（`white-space: pre-line`）和更合理的宽度上限，不再在 112 字符处静默截断。
4. **`Info → Comments` 过滤内部 `@MultiAb:` 元数据**：
   - 默认隐藏 `@MultiAb:` 内部序列化标记，仅展示用户注释与友好的受管突变摘要（与画布 `diagramComments` 保持一致）。
5. **画布 Hover 卡片统一与 `MOD` 词条语义化、修复超长 Specificity 截断**：
   - 悬停画布域时不再因 `Comments` 存在而丢失基础身份信息（Chain / Type / ID / 完整 specificity），同时将机器码 `MOD: NOFCGR / ENHANCEFCRN / NOPROTEINA / NOGLYCOS / STABILIZATION` 映射为可读语义说明，并完整展示超过 4 字符被截断的 `.specificity`。
6. **序列面板残基 Hover 友好化与工具栏/域按钮补齐提示**：
   - 残基 tooltip 中将原始内部 ID（如 `KIH-knob`、`DDKK-pos`、`ARTIG-neg`、`IHH-AAA-CH2`、`cFAE-F405L`）映射为友好名称与完整突变说明；为 `All chains / Unique`、`IMGT / Kabat` 和域选择按钮补齐 `data-hint`。
7. **左侧链选择窗口 `DomainChip` Hover 信息增强**：
   - 悬停链列表中的域芯片时，除链号/ID 外，补充域全称、specificity 以及该域已应用的突变简称与具体位点，并在芯片上对已突变域给轻量视觉指示。
8. **统一突变命名、补全下拉域类型全称、完善 `Legend` 标签页**：
   - 统一 `FALA` 在突变列表、`Applied mutations` 与画布上的展示简称（hover 显示 `F234A / L235A`）；
   - `Info → Domain → Type` 与序列面板 `Add domain` 下拉选项附带全称（如 `CHS — Secretory tail`、`C — Chemical linker`）；
   - 右侧 `Legend` 标签页补充 6 类突变分类配色与 CDR 高亮图例。

### B. 面板空间分配与布局人体工学（7 项）
9. **左侧「链选择窗口 vs AbML 输入面板」比例重构、拖拽分隔与折叠（核心需求 #2）**：
   - 上方 `.chain-outline` 默认占左侧栏主要高度（约 60%，支持大分子多链舒展展示）；
   - 下方 AbML 输入区默认紧凑（约 150–180px）并支持**一键折叠/展开**；
   - 两者之间新增**上下拖拽分隔条**，用户可自由调节高度比例并自动持久化。
10. **左右侧栏宽度放宽与拖拽调整 + 偏好持久化**：
    - 放宽默认宽度（右栏默认约 `344px`，左栏默认约 `296px`），在桌面宽屏下新增左右拖拽分隔条（左栏 `240–460px`、右栏 `280–520px`），写入 `localStorage`，解决 `Modification` 折行、`.field` 88px 标签拥挤、`Comments` 输入框过窄与 `JunctionControls` 下拉文字截断。
11. **`Modification` 面板按选中域精准默认展开 + 选中域头部吸顶**：
    - 选 `CH2` 默认展开 `Effector function / FcRn`；选 `CH3` 默认展开 `KiH / Heterodimerization / Disulfide / FcRn / Others`（不再展开纯 CH2 的 Effector）；选 `H` 默认展开 `Disulfide`；选 `VH / VL` 仅展开 `FR`；选 `CH1 / CL` 展开 `CrossMab / Disulfide`（有 junction 时附带 `Others`）；
    - 将 `.selection-head`（当前选中域头部）从 `.inspector-body` 滚动流中固定置顶（sticky），滚动选择突变时始终清晰可见当前编辑目标。
12. **左侧 `Gallery` 面板布局重排**：
    - 顶部抗体清单限定为紧凑可滚区域（或紧凑两列胶囊列表），让结构预览、`Open in Editor` 按钮与关键信息首屏可见，不再需要反复上下翻半屏。
13. **左侧 `Library` 面板搜索框吸顶与紧凑排布**：
    - 搜索栏固定吸顶（sticky）；优化卡片高度与网格密度（宽到阈值时自动切双列，窄宽度下压缩卡片留白），大幅缩短 42 个模板的滚动距离。
14. **底部 `Sequences` 抽屉支持拖拽增高、与 `Add domains` 互斥展开、折叠底部 Legend**：
    - 底部 `Sequences` 抽屉与 `Add domains` 面板互斥展开（打开其一时自动关闭另一方）；
    - 为 `Sequences` 抽屉顶部增加**纵向拖拽高度条**（范围 `180px` 至 `72dvh`，并记住偏好），同时保证画布保有安全最小高度；
    - 底部重复的大块 `Legend` 改为默认折叠的 `<details>` 摘要栏，释放更多序列可视行数。
15. **`Start from sequences` 弹窗序列框增高 & 折叠低频服务地址**：
    - 序列 `<textarea>` 默认高度提升至 `96px`（支持更舒适查看 450 aa 重链）；
    - 将低频使用的 `Sequence service URL` 与说明折叠入 `<details>`（“Sequence service settings”），服务报错时自动展开以便修改。

---

## 2. 已确认的设计决策

| 决策项 | 确认方案 |
|---|---|
| **纳入范围** | **全量纳入**：原始 2 项需求 + 第一类 7 项 Hover/信息透明化 + 第二类 6 项空间布局优化（共 15 项）。 |
| **突变 Hover 覆盖范围与内容** | **全覆盖**：画布域图标（含简称文本及 `>`/`@`/`+`/`_` 图形）+ 右侧 `Modification` 列表 + `Applied mutations` + 左侧链选择芯片；展示**「具体突变位点（EU/Kabat）+ 简短功能说明」**。 |
| **左侧链选择 vs AbML 交互形态** | **链选择为主 + 拖拽分隔 + AbML 可折叠**：默认链选择窗口占主要高度，AbML 输入区保持紧凑展开（兼容粘贴与自动化脚本）并支持一键折叠/展开，中间提供上下拖拽条调节比例并持久化。 |
| **侧栏宽度 & 序列抽屉高度调整** | **放宽默认尺寸 + 支持拖拽调整并记住偏好**：左右侧栏宽度与底部 `Sequences` 抽屉高度均支持指针与键盘拖拽调节，配置存入 `localStorage`（小屏响应式布局自动回退为流式宽度）。 |
| **`Info → Comments` 内部 `@MultiAb:` 元数据** | **默认隐藏 `@MultiAb:` 内部标记**：与画布保持一致，仅展示用户手写注释和受管突变的友好摘要，不暴露 `@MultiAb:fcEdit:v2:...` 原始序列化串。 |
| **底部 `Sequences` 与 `Add domains` 交互** | **互斥展开**：点击打开 `Sequences` 时自动关闭 `Add domains`，反之亦然，最大化释放画布和序列空间。 |

---

## 3. 详细技术设计

### 3.1 Core 层：统一的突变元数据与描述源（Single Source of Truth）

为避免前端与 SVG 渲染层各自硬编码突变位点，在 `@multiab/core` 建立单一数据源：

1. **新增/扩展突变描述元数据**（[packages/core/src/fc-preset-rules.ts](packages/core/src/fc-preset-rules.ts) & [packages/core/src/fc-engineering.ts](packages/core/src/fc-engineering.ts) & [packages/core/src/abml-presets.ts](packages/core/src/abml-presets.ts)）：
   - 统一 `ABML_PRESETS` 中 `FALA` 的 `name` 为 `'FALA'`（与 `FC_MUTATION_GROUPS` 保持一致）。
   - 为每条 preset 与每条 `FcMutationEntry` 提供结构化描述辅助函数（从 `fcRules` 的 `sites` 自动派生具体位点串，避免手工抄写与规则脱节）：
     - `formatFcRuleSites(presetId: string): string`：例如
       - `YTE` → `M252Y / S254T / T256E (EU)`
       - `LS` → `M428L / N434S (EU)`
       - `LALA` → `L234A / L235A (EU)`
       - `LALAPG` → `L234A / L235A / P329G (EU)`
       - `FALA` → `F234A / L235A (EU)`
       - `L235E` → `L235E (EU)`
       - `P329G` → `P329G (EU)`
       - `N297A` / `N297Q` / `N297G` → `N297A (EU)` 等
       - `S228P` → `S228P (EU)`
       - `K447del` → `K447del (EU)`
       - `RF` → `H435R / Y436F (EU)`
       - `IHH-AAA-CH2` → `I253A / H310A (EU)`；`IHH-AAA-CH3` → `H435A (EU)`
       - `KIH-knob` → `T366W (EU)`；`KIH-hole` → `T366S / L368A / Y407V (EU)`
       - `KIH-S354C` → `S354C (EU)`；`KIH-Y349C` → `Y349C (EU)`
       - `cFAE-F405L` → `F405L (EU)`；`cFAE-K409R` → `K409R (EU)`；`cFAE-R409K` → `R409K (EU)`
       - `DDKK-pos` → `D/E356K / D399K (EU)`；`DDKK-neg` → `K392D / K/R409D (EU)`
       - `ARTIG-pos` → `D/E356K (EU)`；`ARTIG-neg` → `K439E (EU)`
       - `DSFV-H44C` → `VH H44C (Kabat)`；`DSFV-L100C` → `VL L100C (Kabat)`
     - `describePreset(presetId: string): { name: string; sites: string; summary: string }`：补充每条 preset 的简短英文功能描述（与全站英文 UI 风格一致），如：
       - `YTE` / `LS`: `Enhances FcRn binding to extend serum half-life`
       - `IHH-AAA`: `Abrogates FcRn binding for rapid clearance`
       - `LALA` / `LALAPG` / `P329G` / `FALA` / `L235E`: `Reduces FcγR / C1q effector function`
       - `N297A` / `N297Q` / `N297G`: `Removes CH2 N-glycosylation to silence effector function`
       - `S228P`: `Stabilizes the IgG4 core hinge and prevents Fab-arm exchange`
       - `KiH`: `Knob (T366W) / Hole (T366S, L368A, Y407V) CH3 heterodimerization`
       - `KiH disulfide`: `Engineered inter-CH3 disulfide (S354C / Y349C) stabilizing KiH`
       - `cFAE`: `Controlled Fab-arm exchange heterodimerization (F405L / K409R)`
       - `DD–KK` / `ART-Ig`: `Electrostatic steering CH3 heterodimerization`
       - `RF`: `Abrogates Protein A binding on one Fc chain for asymmetric purification`
       - `K447del`: `Removes C-terminal heavy-chain Lys447`
       - `VH (H44C)-VL (L100C)`: `Engineered interchain Fv disulfide stabilizing VH–VL pairing`
     - `describeFcMutationEntry(entry: FcMutationEntry): string`：聚合单链、对称、配对（Knob+Hole / 正负电荷 / cFAE）及跨多域（`IHH-AAA` = CH2 + CH3）的完整多行 hover 文案。
     - `describeDomainMutations(molecule, chain, index, euByDomain?): readonly { id: string; name: string; sites: string; summary: string }[]`：统一汇总单个域上所有已生效突变（覆盖后端 EU 确认的 `eu.presets`、受管序列编辑 `hasFcPresetEdit`、FR 编辑 `dsFv` 以及遗留注释 `hasAbmlPreset`），供**画布 SVG**、**链选择芯片**与 **`Info → Comments` 摘要**三处复用。
     - `MOD_TERM_LABELS`：将 AbML `MOD` 词条映射为友好说明（`NOFCGR` → `Effector silencing (NOFCGR)`、`ENHANCEFCRN` → `FcRn half-life extension (ENHANCEFCRN)`、`NOPROTEINA` → `No Protein A binding (NOPROTEINA)`、`NOGLYCOS` → `Aglycosylated (NOGLYCOS)`、`STABILIZATION` → `Hinge stabilization (STABILIZATION)`、`DISULFIDE` → `Engineered disulfide (DISULFIDE)`）。
2. **导出**：在 [packages/core/src/index.ts](packages/core/src/index.ts) 导出上述描述辅助函数与类型。

### 3.2 画布 SVG Hover 升级与 E2E 兼容（[packages/core/src/abml-svg.ts](packages/core/src/abml-svg.ts) & [apps/web/src/ui.tsx](apps/web/src/ui.tsx)）

1. **属性解耦设计（严格兼容 `Comments` 开关与 E2E 断言）**：
   - 保留 `data-domain-comments` 仅在 `options.interactive && comments` 且存在可见注释时输出（保证关闭 `Comments` 按钮时 `[data-domain-comments]` 数量为 0，且测试断言 `NOTE: Unrelated retained text` 完全通过）。
   - 新增 `data-domain-mutations` 属性（在 `options.interactive` 且该域存在任意突变——包含 EU 确认的 `LALAPG` / `YTE` / `LS` / `S228P` / `RF` / `IHH-AAA` / `KIH-knob` / `KIH-hole` / `DDKK` / `ARTIG` / `cFAE` / `S354C` / `Y349C` / `dsFv`，或模板/注释级 preset——时输出），内容为格式化多行文本：
     ```text
     Chain 1, CH2 (ID 4)
     LALAPG — L234A / L235A / P329G (EU)
     Reduces FcγR / C1q effector function
     ```
   - 当 `Comments` 开启且同时存在用户自定义注释（如 `ANTI`、`NOTE`）时，将基础身份（含完整未截断的 `.specificity`）、展开后的突变位点/功能说明以及用户自定义注释（去重掉与已知 preset 重复的原始 `NOTE: LALAPG` / `MOD: NOFCGR`，保留用户手写文本如 `NOTE: Unrelated retained text`）合并呈现，既不重复刷屏也不丢失信息。
   - **子图形精细提示**：
     - 域内突变简称 `<text>` 加上 `data-mutation-label`；
     - `glyphCharge`（`+` / `_`）与 `Knob` (`>`) / `Hole` (`@`) 域自动包含具体位点（如识别为 `DD–KK (+)` 时展示 `D/E356K / D399K`，识别为 `ART-Ig (+)` 时展示 `D/E356K`，识别为 `KIH-knob` 时展示 `T366W`；仅符号无序列时标注 `Knob symbol (>) · no sequence edit`）；
     - 交互模式下，一旦 `<g data-node>` 拥有 `data-domain-comments` 或 `data-domain-mutations`，不输出子 `<title>` 避免与自定义浮层叠出双重原生 tooltip。
2. **`ButtonHints` 浮层升级（[apps/web/src/ui.tsx](apps/web/src/ui.tsx) & [apps/web/src/styles.css](apps/web/src/styles.css)）**：
   - `control()` 选择器扩展为：`button, summary, [data-hint], [data-node][data-domain-comments], [data-node][data-domain-mutations]`；
   - 新增 `data-hint-multiline` 标记：凡带有 `data-domain-comments`、`data-domain-mutations` 或 `data-hint-multiline` 的元素：
     - **不执行 112 字符截断**，启用 `white-space: pre-line`、`max-width: min(360px, calc(100vw - 16px))`；
     - 延迟缩短为 `150ms`（快速响应突变查看）；
     - 保持 `data-domain-comments` 属性仅在来自域注释时附加，兼容 E2E 选择器 `.button-hint[data-domain-comments]:popover-open`。
   - 对非多行普通 `data-hint` 放宽上限至 240 字符，避免长禁用原因被中途截断。
   - 抽取可复用的 `HintButton` / `DisabledHintWrapper`（将 [fc-mutation-panel.tsx](apps/web/src/fc-mutation-panel.tsx) 中的 `PresetButton` 提升到 [ui.tsx](apps/web/src/ui.tsx)），供以下全部禁用按钮复用并移除冗余原生 `title`：
     - `FcMutationPanel` 中的 `PresetButton`、`AppliedMutation` 操作按钮、`FrMutation` 操作按钮；
     - `Editor` 中的 `Other modifiers`（`* > @ + _ !`）按钮；
     - `ChainSequencePanel` 中的 `+ Add domain`、`Edit`、`Delete` 按钮。
   - 在 `Batch` 根容器（[apps/web/src/batch.tsx](apps/web/src/batch.tsx)）挂载 `<ButtonHints root={rootRef}/>`，替代仅在 `TopBar` 内挂载的局限。

### 3.3 右侧面板与序列面板信息透明化

1. **Mutation 列表与 `Applied mutations` 名称 Hover（[apps/web/src/fc-mutation-panel.tsx](apps/web/src/fc-mutation-panel.tsx)）**：
   - 将 `.preset-name` 设为带虚线下划线视觉暗示（`text-decoration: underline dotted` / `cursor: help`）的可聚焦/可悬停元素（`tabIndex={0}`、`data-hint={detail}`、`data-hint-multiline`）：
     - 悬停 `YTE`、`LS`、`LALA`、`LALAPG`、`FALA`、`L235E (IgG4-PE)`、`KiH`、`KiH disulfide`、`cFAE (DuoBody)`、`Charge pair (DD–KK)`、`Charge pair (ART-Ig)`、`IHH-AAA`、`RF`、`S228P`、`N297A/Q/G`、`K447del`、`VH (H44C)-VL (L100C)` 时，立即弹出多行卡片展示：**具体位点（含双链配对角色 / 跨域位点）+ 功能说明**。
   - `AppliedMutation` 中的主名称与 `Partner · ...` 标签同样附加 `data-hint` + `data-hint-multiline`，精确展示当前链和伴侣链各自应用的残基位点。
2. **`Info → Comments` 净化（[apps/web/src/editor.tsx](apps/web/src/editor.tsx#L1318-L1343)）**：
   - 展示列表改用 `visibleAbmlComments(chosen)` 过滤掉 `@MultiAb:subclass=`、`@MultiAb:fcEdit:`、`@MultiAb:frEdit:`、`@MultiAb:variableNumbering=`、`@MultiAb:kihDisulfide=`、`@MultiAb:referenceFabBond=`、`@MultiAb:referenceFab` 等内部标记；
   - 受管 preset 产生的 `NOTE`（如 `LALAPG`）剥离 `; @MultiAb:flag` / `; @MultiAb:preset` 后缀并附带只读徽标与禁用删除提示（`"Managed by Modification panel"`），不暴露内部标记文本；
   - `MOD` 值同时附上人类可读提示（hover 解释 `NOFCGR` 等词条）；删除用户手写注释时仍通过精确原始 group/comment 索引删除，保证已有删除逻辑与单测 100% 稳定。
3. **下拉选项全称 & `Legend` 补齐（[apps/web/src/editor.tsx](apps/web/src/editor.tsx)、[apps/web/src/chain-sequence-panel.tsx](apps/web/src/chain-sequence-panel.tsx)、[apps/web/src/styles.css](apps/web/src/styles.css)）**：
   - `Info → Domain → Type` 与序列面板 `Add domain` 的 `<option>` 改为 `${type} — ${DOMAIN_NAMES[type]}`（保留 `value={type}` 不变）；
   - 右侧 `Legend` 标签页（[editor.tsx](apps/web/src/editor.tsx#L1417)）在 SVG 结构图例下方直接复用 `<SequenceColorHelp/>` 并补充 CDR 琥珀高亮说明。
4. **序列面板 Hover 升级（[apps/web/src/chain-sequence-panel.tsx](apps/web/src/chain-sequence-panel.tsx)）**：
   - `ResidueTooltip` 使用 `describePreset(change.presetId)` 展示友好名称、具体位点与功能简述；
   - 工具栏 `All chains` / `Unique`、`IMGT` / `Kabat` 按钮补齐 `data-hint`；
   - 域选择按钮（`.cs-domain-select`）在 `All chains` 与 `Unique` 模式下均展示多行 `data-hint`（域全称、链位映射、长度、亚型与该域已应用突变）。
5. **左侧链选择 `DomainChip` 增强（[apps/web/src/editor.tsx](apps/web/src/editor.tsx#L1099-L1100)）**：
   - 通过 `describeDomainMutations` 为每个链列表芯片生成丰富多行 `data-hint`：`Chain X · CH2 (ID 4) · Heavy-chain constant 2` + specificity + 已应用突变列表（名称 + 具体位点）；
   - 若该域存在突变，给 `.domain-chip` 添加 `data-mutated="true"`，在右上角渲染小圆点/色标提示，双抗多链下可一眼定位突变所在域。

### 3.4 工作区布局、拖拽调尺寸与状态持久化

1. **统一布局尺寸持久化（[apps/web/src/editor.tsx](apps/web/src/editor.tsx) & [apps/web/src/styles.css](apps/web/src/styles.css)）**：
   - 新增 `LAYOUT_KEY = 'multiab.layout.v1'`（含安全范围钳制与损坏回退）：
     ```ts
     interface LayoutPrefs {
       sourceWidth: number;       // 默认 296，范围 240..460
       inspectorWidth: number;    // 默认 348，范围 280..520
       sourceEditorHeight: number;// 默认 164，范围 96..420（底部 AbML 区高度）
       sourceEditorCollapsed: boolean; // 默认 false
       sequenceDrawerHeight: number;   // 默认 340，范围 180..720（同时受 max-height: 72dvh 限制）
     }
     ```
   - 抽取轻量通用拖拽分隔条组件 `ResizeHandle`（放在 [apps/web/src/ui.tsx](apps/web/src/ui.tsx)）：
     - 支持 `orientation: 'vertical' | 'horizontal'`、`role="separator"`、`aria-valuenow/min/max`、`tabIndex={0}`；
     - 支持指针拖拽（`setPointerCapture`，双击重置默认值）与键盘方向键微调（±16px，Shift ±48px）；
     - 拖拽期间为容器添加 `data-resizing` 禁用过渡动画并锁 `user-select: none`，仅在结束或节流时写 `localStorage`；
     - 在 `≤ 980px` 响应式断点下自动隐藏横向侧栏分隔条，保持移动端堆叠布局零回归。
2. **左侧「链选择窗口 vs AbML 输入面板」重构（[apps/web/src/editor.tsx](apps/web/src/editor.tsx#L1084-L1135) & [apps/web/src/styles.css](apps/web/src/styles.css#L419-L555)）**：
   - 布局翻转（仅在 `tab === 'source'` 时生效；切到 `Library` / `Gallery` 时仍隐藏 `.chain-outline` 让标签页占满左栏）：
     - `.chain-outline` 改为 `flex: 1 1 auto; min-height: 140px; overflow: auto;`（移除 `max-height: 33vh` 限制），成为左栏视觉主体；
     - 中间放置水平 `ResizeHandle`（可上下拖动调整链选择窗口与 AbML 输入区比例）；
     - 下方 `AbML` 面板（`.source-body`）改为 `flex: 0 0 auto; height: var(--source-editor-height, 164px);`（展开时），折叠时仅保留一行 `.source-head`（约 38px，显示 `Valid AbML` / 错误数、折叠按钮、`Tidy`、`Copy`）；
     - 当存在 AbML 语法错误时自动确保 `.source-body` 展开或高亮错误徽标方便定位；`.source` 的 `min-height` 降至 `84px`，允许紧凑排布。
3. **右侧 Inspector 宽度、吸顶头部与精准分组展开（[apps/web/src/editor.tsx](apps/web/src/editor.tsx#L1243-L1274) & [apps/web/src/fc-mutation-panel.tsx](apps/web/src/fc-mutation-panel.tsx#L207-L225)）**：
   - 右栏默认宽度提升至 `348px`（可在 `280–520px` 间拖拽），`.field` 标签列微调为 `96px`，`.annotation-form` 适配更充裕的输入宽度；
   - `.selection`（选中的域卡片与 `Domain actions`）移出 `.inspector-body` 的滚动区（或 `position: sticky; top: 0; z-index: 2;` 固定在标签栏下方），滚动浏览突变或注释时始终可见当前目标域；
   - 优化 `FcMutationPanel` 的 `disclosureDefaults`（按域精准匹配，仅展示用户手动覆盖外的默认状态）：
     - `VH / VL`：`fr: true`，其余收起；
     - `CH1 / CL`：`crossmab: true, disulfide: true, other: junctionAvailable`，其余收起；
     - `H`：`disulfide: true`，其余收起；
     - `CH2`：`effector: true, fcrn: true`，其余收起；
     - `CH3`：`kih: true, disulfide: true, fcrn: true, other: true`，`effector` 默认收起；
     - 未选中域：`kih: true`（保持简洁总览）。
   - 同时保留每个 `<details>` 上的 `disclosureOverrides`，用户手动展开/折叠任何分组后尊重用户选择。
4. **左侧 `Gallery` 与 `Library` 面板紧凑化**：
   - `Gallery`（[apps/web/src/gallery-panel.tsx](apps/web/src/gallery-panel.tsx) & [apps/web/src/styles.css](apps/web/src/styles.css#L459-L488)）：
     - 顶部抗体列表改为紧凑独立滚动区（`max-height: 152px; overflow: auto;` 或紧凑双列胶囊网格），紧随其后将**抗体标题 + `Open in Editor` 按钮**合并在同一首行，下方直接展示结构预览与属性详情，首屏即可完成切换与加载。
   - `Library`（[apps/web/src/library-panel.tsx](apps/web/src/library-panel.tsx) & [apps/web/src/styles.css](apps/web/src/styles.css#L563-L594)）：
     - 搜索框 `.search-field` 设为 `position: sticky; top: 0; z-index: 2;`（附背景遮罩防透字）；
     - `.library-grid` 使用容器查询或自适应网格 `grid-template-columns: repeat(auto-fill, minmax(128px, 1fr))`（当用户将左栏拖宽到 ≥ 310px 时自动排成 2 列，窄宽度自动 1 列），并将预览图高收紧至 `88px`，大幅减少滚动。
5. **底部 `Sequences` 与 `Add domains` 互斥 + 拖拽增高 + 折叠 Legend**：
   - [apps/web/src/editor.tsx](apps/web/src/editor.tsx#L1222-L1227)：点击 `Sequences` 时若开启则 `setPaletteOpen(false)`；点击 `Add domains`（或空画布引导按钮 `Add domains`）时若开启则 `setChainsOpen(false)`；
   - `.chain-sequence-drawer` 顶部加水平 `ResizeHandle`，高度由 `--sequence-drawer-height` 控制（默认 `min(42dvh, 360px)`，拖拽范围 `180px` 至 `calc(100dvh - 280px)`，保证画布始终有可视空间）；
   - [apps/web/src/chain-sequence-panel.tsx](apps/web/src/chain-sequence-panel.tsx#L561)：底部 `<aside className="cs-legend">` 改为默认折叠的 `<details className="cs-legend"><summary>Sequence legend &amp; residue colors</summary>...</details>`。
6. **`Start from sequences` 弹窗优化（[apps/web/src/sequence-import.tsx](apps/web/src/sequence-import.tsx#L126-L150) & [apps/web/src/styles.css](apps/web/src/styles.css#L501-L528)）**：
   - `.sequence-chains textarea` 默认 `min-height: 96px`；
   - `Sequence service URL` 与说明包裹入 `<details className="sequence-service-settings"><summary>Sequence service ({endpoint})</summary>...</details>`，默认折叠；当服务连接报错（`message` 涉及网络/超时）时自动展开。

---

## 4. 模块与文件改动清单

| 层级 | 文件 | 改动摘要 |
|---|---|---|
| **Core 引擎** | [packages/core/src/abml-presets.ts](packages/core/src/abml-presets.ts) | 统一 `FALA` 展示名；新增 `MOD_TERM_LABELS` 与可读注释辅助。 |
| | [packages/core/src/fc-preset-rules.ts](packages/core/src/fc-preset-rules.ts)<br>[packages/core/src/fc-engineering.ts](packages/core/src/fc-engineering.ts) | 新增 `formatFcRuleSites`、`describePreset`、`describeFcMutationEntry`、`describeDomainMutations` 统一导出突变位点与功能说明。 |
| | [packages/core/src/abml-svg.ts](packages/core/src/abml-svg.ts) | 交互 SVG 域节点输出 `data-domain-mutations`（含位点与功能说明）；合并身份/完整 specificity/语义化注释；为 Knob/Hole/Charge 图标提供具体位点提示；保留 `Comments` 开关语义。 |
| | [packages/core/src/index.ts](packages/core/src/index.ts) | 导出新增描述辅助函数与常量。 |
| | Core 单测（`fc-engineering.test.ts`、`abml-render.test.ts`） | 覆盖所有 preset 位点格式化、`describeDomainMutations`、交互 SVG `data-domain-mutations` 与 `Comments` 开关隔离。 |
| **Web 基础组件** | [apps/web/src/ui.tsx](apps/web/src/ui.tsx) | 升级 `ButtonHints` 支持 `data-domain-mutations`、`data-hint-multiline` 与放宽字符上限；抽取通用 `HintButton`（支持禁用态 hover）与 `ResizeHandle`（支持指针+键盘拖拽与双击复位）。 |
| | [apps/web/src/batch.tsx](apps/web/src/batch.tsx) | 在 `.batch-app` 根容器挂载 `ButtonHints`。 |
| **Web 编辑器与面板** | [apps/web/src/editor.tsx](apps/web/src/editor.tsx) | 接入左右栏/链-AbML/序列抽屉 `ResizeHandle` 与 `localStorage` 持久化；AbML 折叠开关；`DomainChip` 富 hover 与突变指示；`Info → Comments` 过滤 `@MultiAb:`；`Other modifiers` 禁用态 hover；`Domain Type` 下拉全称；`Legend` 接入 `SequenceColorHelp`；`.selection` 头部吸顶；底部 `Sequences` 与 `Add domains` 互斥。 |
| | [apps/web/src/fc-mutation-panel.tsx](apps/web/src/fc-mutation-panel.tsx) | 所有突变条目名称与 `Applied mutations` 接入多行具体位点+功能 hover；`AppliedMutation` / `FrMutation` 统一复用 `HintButton`；按选中域精准设置 `disclosureDefaults`。 |
| | [apps/web/src/chain-sequence-panel.tsx](apps/web/src/chain-sequence-panel.tsx)<br>[apps/web/src/chain-sequence-panel.css](apps/web/src/chain-sequence-panel.css) | 残基 tooltip 友好化；工具栏与域按钮补齐 `data-hint`；禁用操作按钮复用 `HintButton`；`Add domain` 下拉附全称；底部 `Legend` 改为可折叠 `<details>`。 |
| | [apps/web/src/gallery-panel.tsx](apps/web/src/gallery-panel.tsx)<br>[apps/web/src/library-panel.tsx](apps/web/src/library-panel.tsx)<br>[apps/web/src/sequence-import.tsx](apps/web/src/sequence-import.tsx) | Gallery 紧凑列表 + 置顶操作栏；Library 搜索吸顶 + 自适应网格；SequenceImport 增高序列框 + 折叠服务地址。 |
| | [apps/web/src/styles.css](apps/web/src/styles.css) | 左侧链列表主高度 + AbML 紧凑/折叠态样式；拖拽分隔条样式；侧栏放宽默认宽度与 CSS 变量驱动；`.selection` 吸顶；多行 `.button-hint` 与 `.preset-name` 可悬停视觉提示；Gallery/Library/Dialog 布局微调。 |
| **E2E 验收** | [scripts/verify-editor-browser.mjs](scripts/verify-editor-browser.mjs) | 更新底部抽屉互斥断言；新增突变简称 hover（画布 + Modification + Applied + 链芯片）、禁用符号 hover、内部 `@MultiAb:` 过滤、链选择/AbML 比例与拖拽/折叠持久化、右侧选域精准展开的真实浏览器验收用例。 |

---

## 5. 实施阶段与验收清单

### 实施顺序
1. **阶段 1 · Core 突变描述与 SVG 渲染增强**：实现 `fc-preset-rules` / `fc-engineering` / `abml-presets` 统一突变位点与功能描述 API，更新 `abml-svg.ts` 交互 hover 属性，补齐并跑通 Core 单测。
2. **阶段 2 · 通用 `ButtonHints`、`HintButton` 与 `ResizeHandle`**：升级 [ui.tsx](apps/web/src/ui.tsx) 浮层与禁用态 hover 基础设施，实现无障碍拖拽分隔条与偏好存取。
3. **阶段 3 · 突变面板、链芯片、Comments 与序列面板信息透明化**：完成 `fc-mutation-panel.tsx`、`editor.tsx`、`chain-sequence-panel.tsx`、`batch.tsx` 的 hover 细节、名称统一、下拉全称、Legend 补充与选域精准展开。
4. **阶段 4 · 全工作区空间布局与拖拽改造**：完成左栏链选择/AbML 翻转+拖拽+折叠、左右侧栏拖拽与加宽、`.selection` 吸顶、底部抽屉互斥+拖拽增高+Legend 折叠、Gallery/Library/SequenceImport 紧凑优化。
5. **阶段 5 · 全量校验与浏览器实机验收**：
   - 执行 `npm run typecheck`、`npm test`、`npm run build`；
   - 更新并执行 `node scripts/verify-editor-browser.mjs`、`node scripts/verify-chain-downloads.mjs`、`node scripts/verify-fc-workflow.mjs`；
   - 在亮/暗双主题及桌面宽屏/窄屏断点（`1440×900`、`1366×768`、`960×800`、`390×844`）下核验无溢出、无双 tooltip 叠加、刷新后拖拽尺寸持久化正常。

### 验收要点
- [x] **画布突变 Hover**：悬停带 `YTE` / `LS` / `LALAPG` / `S228P` / `RF` / `IHH-AAA` / `KiH` / `DD–KK` / `ART-Ig` / `dsFv` 的域图标（无论 `Comments` 开或关），均弹出清晰具体的残基位点（如 `L234A / L235A / P329G (EU)`）与功能说明，且关闭 `Comments` 时隐藏用户注释。
- [x] **面板突变 Hover**：悬停右侧 `Modification` 列表所有突变简称、`Applied mutations` 条目（含 Partner）以及左侧链选择窗口中的域芯片，均展示对应具体突变位点与功能说明；`FALA` 全站名称统一。
- [x] **禁用按钮与符号 Hover**：悬停禁用的 `* > @ + _ !`、`AppliedMutation`、`FrMutation`、`Edit / Delete / + Add domain` 按钮，均弹出统一样式浮层解释符号含义或禁用原因，不截断关键文本。
- [x] **Comments 净化与下拉全称**：`Info → Comments` 不再显示 `@MultiAb:fcEdit:` / `@MultiAb:subclass=` 等内部标记；域类型下拉显示全称；`Legend` 标签页包含 6 类突变配色。
- [x] **左侧链选择与 AbML 空间**：默认加载 4 链抗体时，上方链选择窗口占主要高度无需局促滚动，下方 AbML 保持紧凑且支持一键折叠/展开，中间分隔条可上下拖拽并记住高度。
- [x] **工作区拖拽与吸顶**：左右侧栏与底部 `Sequences` 抽屉均支持拖拽调尺寸且刷新保留；选中域头部在右侧滚动时保持吸顶；选 `CH3` 默认不展开纯 `CH2` 的 `Effector function`；`Sequences` 与 `Add domains` 互斥展开。
- [x] **Gallery / Library / 导入弹窗**：`Gallery` 首屏可见结构预览与 `Open in Editor`；`Library` 搜索栏吸顶且宽屏自动双列；`Start from sequences` 序列框增高且服务地址默认折叠（报错自动展开）。

### 验收记录

- `npm run typecheck`、`vibe-engine verify test`（639 项测试）、`npm run build` 通过。
- `vibe-engine verify fc-workflow` 在 Chromium 中通过，覆盖亮/暗主题及 1440×900、1366×768、960×800 和 390×844 四种尺寸。
- `node scripts/verify-chain-downloads.mjs` 在本地 Vite 与 Chromium 中通过，核对 FASTA、PDF 及序列交互。
