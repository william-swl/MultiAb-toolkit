# 编辑器与工作台指南

> [!TIP]
> **TL;DR**：本页介绍 MultiAb Toolkit 的三栏工作区布局、34 个内置 Library 构型、9 个 Gallery 参考分子、画布交互、域级同步高亮、快捷键与单分子导出能力。

## 工作区布局

<AnnotatedShot
  src="/screenshots/editor-overview.png"
  alt="MultiAb Toolkit 三栏编辑器标注导览图"
  caption="Editor 三栏工作台实景导览"
  :pins="[
    { n: 1, x: 11, y: 26, label: '左侧面板：Chains 链大纲、Library / Gallery 模板与同步 AbML 源码区' },
    { n: 2, x: 48, y: 42, label: '中央画布：交互式 SVG 构型图、二硫键、糖链与 Fc 突变标签' },
    { n: 3, x: 87, y: 26, label: '右侧检查器：Info 摘要/抗原名映射与 Modification 工程预设' },
    { n: 4, x: 30, y: 96, label: '底部抽屉入口：Sequences 序列与审查抽屉、Add domains 结构域面板' }
  ]"
/>

打开编辑器后，界面分为顶栏、可折叠可拖拽的三栏主体和底部互斥抽屉：

- **顶部栏**：
  - 在 **Editor（单分子）** 与 **Batch（批量）** 间切换（切换期间保留 Editor 画布状态、缩放位置与内容）。
  - 提供 **Undo / Redo**、**Import session / Export session**（`.multiab.json`）以及 **EN / 中文** 语言切换（默认英文，切换后持久化）。
- **左侧面板**：
  - **Chains（链大纲）**：按物理链展示结构域芯片，支持从链标题一键复制整链序列；下方提供 **AbML 源码区**，支持 **Standard**（可编辑，保留 ID 与标准注释）与 **Mini**（只读，顺序重编 ID、省略方括号注释与内联序列）两种视图。
  - **Library（模板库）**：34 个离线可用构型与常用元件。
  - **Gallery（参考案例）**：9 个附完整公开文献/专利来源的真实分子。
- **中央画布**：
  - 顶栏包含 **分子名称（最多 80 UTF-16 字符）**、**适应画布（`F`）**、**重置布局**、**特异性显示切换（`.a/.b` ↔ 抗原名）**、**复制 PNG 图像** 与 **清空**。
  - 支持滚轮/捏合缩放、拖拽结构域固定位置（双击结构域可解除固定）、以及 **Undo / Redo** 同步恢复布局。
- **右侧检查器（Inspector）**：
  - **Info**：无选中域时显示分子摘要与参考亚类、特异性与抗原名映射（`[ANTI:名称]`）；选中单个域时显示域类型、参考亚类（只读）、IgV 胚系基因证据（`V/J` 基因与物种）、抗原名与 **Notes**（悬停画布结构域时显示）。
  - **Modification**：管理 Fab / CrossMab 交换、域间二硫键及 Fc 突变预设。
- **底部栏与互斥抽屉**：
  - **Sequences（序列抽屉）**：查看全长/逐域序列、切换 **All chains / Unique**、切换 **IMGT / Kabat** 编号、查看 **Engineering review** 并导出 FASTA 或逐链 PDF。
  - **Add domains（添加结构域）**：按重链、轻链、单域、其他四组插入结构域；选中画布结构域后按 `Delete` 删除。
  - **状态徽标（Valid / Error）** 与 **Help & Legend（`?`）**：展示快捷键、结构域图例、连接线图例与突变分类配色。

## AbML 域级同步高亮

在 **Standard** 源码、**Mini** 视图、**Chains** 链大纲与**中央画布**四处之间存在精确的域级同步：
- 悬停任一结构域时，其余视图中的对应域与 AbML 文本同步高亮。
- 在 AbML 编辑器中移动光标或拖选跨链文本时，画布实时高亮重叠的全部结构域；点选画布或链大纲会自动滚动展开的 AbML 源码区露出对应文本。
- 存在 Error 级语法错误时，画布自动保留最近一次有效构型，点击状态徽标可逐条定位原文区间；修复错误后同步恢复。

## 画布图元与配色图例

文档与软件画布共用同一套视觉语言：

| 视觉元素 | 配色标记 | 含义说明 |
| --- | --- | --- |
| 抗原特异性 A / B | <span class="glyph-pill"><span class="glyph-swatch" style="background:#2563eb" /> `.a` 蓝</span> <span class="glyph-pill"><span class="glyph-swatch" style="background:#ea580c" /> `.b` 橙</span> | 区分不同抗原结合位点；可在画布顶栏一键切换为抗原名称 |
| 链间二硫键（S–S） | <span class="glyph-pill"><span class="glyph-swatch" style="background:#d97706" /> 金色实线</span> | 表示声明或残基证据支持的二硫键（Fab、H–H 铰链、KiH CH3 等） |
| 肽段接头（`L`） | <span class="glyph-pill"><span class="glyph-swatch" style="background:#7c3aed" /> 紫色连线</span> | 标示显式或识别出的柔性/肘部接头，可单独选中检查长度 |
| N297 糖链图标 | <span class="glyph-pill"><span class="glyph-swatch" style="background:#059669" /> 绿色糖链</span> | CH2 糖基化位点示意（`N297A/Q/D`、`T299A` 或 `!` 修饰符自动隐藏） |
| 序列抽屉 CDR 底色 | <span class="glyph-pill"><span class="glyph-swatch" style="background:#fde68a;border:1px solid #d97706" /> 浅琥珀底色</span> | 标出当前所选 IMGT 或 Kabat 体系下的 CDR1 / CDR2 / CDR3 |

## Library（34 个离线构型）

点击下方任意构型卡片，可直接展开并复制对应的真实 AbML 1.3 代码：

<TopologyShowcase />

Library 按 6 大分组归集为 **34 个条目（19 张亚型切换卡片）**，所有快照均通过本地 `POST /v1/annotate` 预生成，包含完整 AbML 拓扑、框架 ASEQ、EU/Kabat/IMGT 编号及二硫键证据：

| 分组 | 包含构型 | 说明 |
| --- | --- | --- |
| **Core（常规构型）** | IgG1、IgG4、VHH-Fc (IgG1/IgG4) | IgG4 默认携带铰链 `S228P`；无轻链伙伴的 IgG1 链默认带 `C220S` |
| **1+1 双抗** | KiH CrossMab (CH1–CL / Fab / VH–VL)、Common-Light KiH、Fab-scFv-Fc KiH、BiTE、Tandem VHH (1+1) | IgG1 与 IgG4 成对提供；BiTE / Tandem VHH 无恒定区 |
| **2+1 三价双抗** | KiH CrossMab (2+1)、scFv-KiH (2+1) | 5 链 CrossMab（2 条重链 + 3 条短链，价态 a:2, b:1） |
| **1+1+1 三特异** | Tandem VHH (1+1+1) | 三段串联单域抗体 |
| **2+2 四价双抗** | IgG-scFv (2+2)、IgG-VHH (2+2)、DVD-Ig | 覆盖对称融合与双可变域构型 |
| **Building Blocks（常用元件）** | Fab、F(ab′)₂、Fc、scFv | 点击**追加**到当前画布，自动重编域 ID 与配对引用，不覆盖原布局 |

> [!NOTE]
> Library 可变域的三个 IMGT CDR 使用 `X` 作为占位符。导出项目序列前，请在 **Sequences** 或通过 **Start from sequences** 替换为真实序列。仅来自 Library 且未手动修改序列的独立 `CL` 支持在 Inspector 中一键切换 `IGKC`（Cκ）与 `IGLC1`（Cλ1）。

## Gallery（9 个可溯源参考分子）

Gallery 收录了 9 个带公开成熟序列与文献/专利来源的真实分子，适合作为序列识别、CrossMab 边界、二硫键与工程审查的标杆对照：

| 分子 | 靶标 | 构型与亚型 | 关键工程特征 |
| --- | --- | --- | --- |
| **Dupilumab** | IL-4Rα | Human IgG4κ | `S228P`、N297 糖基化、C 端 K447 剪切 |
| **Abdakibart** | IL-1β | Humanized IgG4κ | `S228P`、成熟链保留 Q1 与 K447 |
| **Bimekizumab** | IL-17A/F | Humanized IgG1κ | 双重特异性等价 Fab 臂（每臂识别 IL-17A 与 IL-17F） |
| **Sonelokimab** | IL-17A/F + HSA | 三段串联 VHH（无 Fc） | 展示多价 VHH 与短 G/S 接头 |
| **Faricimab** | VEGF-A × Ang-2 | IgG1 KiH CrossMab (CH1–CL) | 上铰链 `EPKSC` 转移、`LALAPG`、`IHH-AAA`、KiH + 工程二硫键 |
| **Glofitamab** | CD20 × CD3 (2+1) | IgG1 KiH CrossMab (VH–VL) | 5 链结构、2+1 价态、6 条链间二硫键 |
| **Ivonescimab** | PD-1 × VEGF | IgG1-scFv (2+2) | C 端融合 scFv、含末端长度 1 的游离接头 `R` |
| **Pumitamig** | PD-L1 × VEGF | 双特异性融合构型 | 含重链 578 aa 融合链对照 |
| **CVL006** | VEGF × PD-L1 | 研究构建体（`W3256-U15T2.G6-1.uIgG1`） | 轻链 N 端融合 VHH（PD-L1）+ VL–CL（VEGF） |

## 快捷键与单分子导出

- **常用快捷键**：
  - `F`：适应画布居中缩放
  - `?`：打开/关闭 **Help & Legend** 弹窗（`Esc` 关闭并恢复焦点）
  - `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z`：撤销 / 重做（覆盖名称、AbML、注释与手动布局）
  - `Delete` / `Backspace`：删除画布当前选中的结构域
- **单分子导出**：
  - **Copy diagram image（PNG）**：带分子名称与 Fc 突变标签，可直接粘贴至幻灯片。
  - **FASTA（All chains / Unique）**：标题行自动附带 `copies`、`chains`、`TEMPLATE` 提示与 `molecule=<名称>`；若含模板占位符 `X` 或模糊残基（`B/Z/J/U/O/X`），导出前会弹窗提示确认。
  - **逐链序列 PDF**：首页含构型图与分子标题，后续按链展示全长与逐域序列（浅琥珀底色标当前 IMGT/Kabat CDR，分类色粗体标突变），并在域后汇总预设、观测替换、内部删除与交界编辑。
  - **Session JSON v1（`.multiab.json`）**：完整保存 AbML、分子名称、布局固定点、特异性显示模式、序列与编号证据；支持顶栏导入或直接拖入画布恢复。
