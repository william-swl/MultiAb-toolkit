# MultiAb Toolkit 路线图

[文档中心](../docs/README.md)按使用、工程复核、格式与开发分流。[使用手册](../docs/user-guide.md)记录操作步骤，[功能地图](../docs/feature-map.md)保留验收与测试追溯。

## 双 scFv 与 CL–CH1 细化（已完成）

[确认原型图 3](prototype/format-layout-render.html#3) · 1,542 项测试与 32 项独立语料验收通过，工程检查 8/8 通过。

- [x] 同臂双 scFv 分向展开，重链向内、短链向外，CL–CH1 轴距由 196 恢复至 92 px。保留单侧 scFv 原布局。
- [x] 同排 CL–CH1 单键保留原字号、圆点、线宽与中轴锚点，沿域轴整体上移 14 px。同步移动命中区，不改变 CL–H 和 H–H。
- [x] 复查 51 个专项案例与 628 个既有样例，核对 SVG、Editor 和 PDF。

## Core 构型布局与渲染（已完成）

基线 `4bd3323` · [图 1–9 与 KiH 对照原型](prototype/format-layout-render.html) · 保留配对证据与输入语义。

- [x] P0 渲染（图 1–2）二硫键覆盖域边框，Knob/Hole 朝实际伴侣，电荷随臂旋转。
- [x] P0 KiH 排序 · 恰有两条含恒定区的链且形成明确的不对称 KiH 配对时，自动布局固定 Knob 左、Hole 右，保留原始链号与输入顺序。
- [x] P0 Fc 布局（图 3–5）纳入非标准短链，消除双 scFv 重叠，C 端配对 Fab 各列共轴。
- [x] P0 双体（图 6–9）嵌套 scDb 折为 2×2，非 Fc 二聚体两端镜像外展，CH2 糖链朝内。
- [x] P1 回归（图 1–9）31 条具名语料和 20 条定向案例通过。复查既有 628 个样例，未发现域框重叠或越界。全量 1,539 项测试及独立语料 32 项验收通过。

## KiH 居左、VH–VL 二硫键与 Sketch 电荷（已完成）

基线 `65dec14` · 1,545 项测试、类型检查和构建通过。

- [x] P0 带轻链 KiH · 按含 CH3/CH4 的二聚体判定（恰两条且无游离恒定链），Knob 左、Hole 右，轻链跟随，链号不变。遍历 Library 全部 KiH 验证。
- [x] P0 `VH–VL` 二硫键 · 双链 Fab、`scFv`、`scFab`、`scDb` 统一为靠下（`v = height / 2 - 14`）直连金线、两端圆点与居中 `S–S` 徽标，移除外置引出线。
- [x] P1 Sketch · 电荷徽标移入旋转分组，Sketch 与完整图一致。

## 提交版本管理（已完成）

- [x] 本地 pre-commit 钩子调用 `scripts/commit-version.mjs`，默认递增 patch，`MULTIAB_BUMP=minor` 单次递增 minor 并将 patch 归零，同步根包、Web、Core 和锁文件。
- [x] 以 `HEAD` 为基准，重试不重复递增，仅改写暂存区与工作区的版本字段，版本不由 `HEAD` 推出时报错。9 项临时仓库测试覆盖，README 双语说明启用方式与 `--amend` 限制。

## 目标（Goal）

让用户用 AbML 或抗体序列建立可编辑的构型图，复核结构与编号依据，按构型与结合单元批量设计分子，并通过全局会话保存、恢复和导出工作成果。

## 项目边界（Scope）

- **仅支持桌面浏览器。** 原型、开发和验收以鼠标、悬停、拖动及键盘操作为准。移动端与触屏不纳入兼容范围。已完成里程碑中的窄屏或触屏记录仅反映历史验收，不构成后续适配要求。

- 核心包负责 AbML 1.3 的解析、校验、布局及跨浏览器和 Node 的共享逻辑。
- 浏览器编辑器负责构型编辑、序列复核和交互渲染。浏览器端提供 Editor、Assemble 和 Collection 三个工作区，共享会话、逐分子精修与批次导出。批量解析接收表格及多 FASTA，批量设计按槽位指派结合单元。CLI 支持表格批量处理与导出。
- 序列服务负责抗体域识别、装配推断和残基编号。编辑器根据当前序列与上下文校验服务证据，再展示相应结果。

### IgG 亚型能力边界（已确认，Phase 2 落实）

| 能力 | IgG1 / IgG1(REM) / IgG4 | IgG2 / IgG3 |
|---|:---:|:---:|
| 导入识别 | ✓ | ✓ |
| 保留原始序列及用户声明 | ✓ | ✓ |
| 超范围提示 | — | ✓ |
| 专项工程推断 | ✓ | ✗ |
| 专项突变编辑 | ✓ | ✗ |
| 专项二硫键预测 | ✓ | ✗ |
| 专项效应功能及纯化判断 | ✓ | ✗ |

- **识别与授权分开。** 默认导入也需能识别 IgG2/3。模型、铰链或 EU 参考命中只提供识别证据。导入、局部刷新、项目重开、Editor 和 Batch 均按上表判定能力。IgG1(REM) 单独验收。每个预设仍须满足其亚型、残基与上下文要求。
- **保留证据。** 允许显示和导出用户声明的键、修饰与原序列。不得根据 IgG2/3 恒定区补键、套用工程预设或推断 Fc 的 Protein A 结合等专项结论。超范围提示不阻止导入和导出。证据歧义时保留不确定性，不默认套用 IgG1。
- **混合构型。** 按结论依赖的域和链判断范围。独立的受支持模块照常审核，依赖超范围链的专项结论标为未评估。Batch 中超范围行可通过警告筛选找到。

## 技术栈

- Web 和核心包使用 TypeScript、React、Vite、SVG 和 npm workspaces。
- 序列服务使用 Python、FastAPI、HMMER 和 ANARCI。
- 测试和质量门禁使用 Vitest、Python unittest、vibe-engine、Chromium 和 GitHub Actions。[本地开发与质量门禁](../docs/development.md)
- 双语文档站使用 VitePress，经 GitHub Pages 发布，源文件在 `docs/en` 与 `docs/zh`。

## 里程碑

### 561457b 后续 · scFab 边界修复与工作台交互（已完成）

[双语原型](prototype/scfab-and-workbench-polish.html) · 1,472 项测试通过。已核对实际 PDF，并通过 Editor、序列导入、Assemble 和 Collection 浏览器验收。

- [x] P0 · 同一 scFab 内的 CL–CH1、VH–VL 二硫键短直连，保留 CL–H 直连。
- [x] P0 · 旋转臂 N 端融合沿臂轴进入，垂直错位的 C 端融合保留平滑弯曲。
- [x] P0 · Export 上下方向键仅循环聚焦可用导出动作。
- [x] P1 · 名称标签与占位符统一为 Molecular name / 分子名称。
- [x] P1 · 序列导入按钮和弹窗统一为 From sequences / 从序列导入。
- [x] P1 · Editor 初载和换分子自动居中适配，以 Fit 比例定义 100%，手动缩放相对显示，Fit 和 F 恢复 100%。
- [x] P1 · Assemble CSV 支持点击和拖放，保留模板下载、解析预览与校验。
- [x] P1 · 工具栏只留复制 Diagram，悬浮卡继续支持复制 Sketch。

### scFab 内外侧修正（已完成）

- [x] 按与 Fc 的连接方向确定内侧半臂。N 端保留靠 Hinge 的后一半，C 端改为靠 CH3 的前一半，独立 scFab 保持原排列。已验证左右单侧、双侧、反向及 CrossMab，17 个布局用例与全部 1,464 项测试通过。见[修订原型](prototype/scfab-layout-and-collection-exports.html)。

### c5ff635 后续 · scFab 折叠、PDF 标注与 Excel 容错（已完成）

基线 `c5ff635`，详见[已确认原型](prototype/scfab-layout-and-collection-exports.html)。沿用现有 AbML 配对关系、序列服务判定及工程审查规则。

- [x] P0 · 双向配对的 scFab 折成两列，臂间距沿局部法线为 92 px。覆盖双臂、非对称、CrossMab、前置融合、C 端融合及无 Fc，核查 35 aa Linker 和直连的 CL–H 二硫键，允许两者交叉。
- [x] P1 · Collection 单批次和全部批次菜单共享 `.a / .b` 与 Target（靶点）切换，同步控制单行与合并 PDF，缺名回退代码。
- [x] P2 · Summary Excel 的序列与富文本不一致时，仅该格保留原始纯文本，其余格照常着色，工作簿可完整读回。

本地验证通过 1,460 项测试、类型检查、应用与文档构建、浏览器回归和 hook 8/8。双臂 KiH 使用等价拓扑样例，未取得原始 AbML。四张 SVG 共采样 2,007 个连接肽路径点，未检出域内穿越。已核查单行与合并 PDF 两种标注及 XLSX 混合异常格读回。

### 0787c8d 后续 · Collection 导出、Swap 命名与 Target 术语（已完成）

以 `0787c8d` 为基线，详见[已确认双语原型](prototype/collection-exports-and-targets.html)。本轮不改 AbML 语法、链组装或科学判定规则。

- [x] Collection 选中分子合并导出一个带分子、章节和链书签的 PDF，保留单分子导出。
- [x] Summary Excel 默认 13 个基础列，移除 Domain parts、Resolved binding sites、Conflicting disulfide pairs，在 Status 后汇总 Warning，保留诊断码与动态链列。
- [x] Excel 按类别加粗着色修饰名和链上对应残基，不给普通 CDR 残基着色。用 fflate 处理指定单元格的 OOXML 富文本，保留共享文本与构型图，行高按序列和告警估算。
- [x] 成对互换的 Format 名称统一使用 `_swap_a-b`，同步新生成的分子 ID。
- [x] 全站界面、校验、表头和双语文档统一使用 Target / Targets 与靶点 / 靶点名。

验收通过 42 个测试文件、1,443 项测试、类型检查、应用和文档构建、Editor 与 Collection 浏览器回归及本地 hook 8/8。两分子样例共 6 页，PDFKit 检查 61 个书签的目标页和纵坐标。Mac Excel 实测修饰与序列着色，WPS 和 Numbers 未安装，尚未实测。

### v0.2.1 后续 · 英文 README、Assemble 单元面板精简与 Excel Unique Chain 列（已完成）

基于 `v0.2.1`（`5e0121c`），已确认原型见 [assemble-units-and-excel-chains.html](prototype/assemble-units-and-excel-chains.html)。

- [x] 原型先行：生成并确认中英文双语原型 `.specs/prototype/assemble-units-and-excel-chains.html`（顶部 `Mutations` 按钮精简为 `Apply [i]` 与 `Remove`）。
- [x] 文档：新增根目录英文 `README.en.md` 并与 `README.md` 顶部互链，纳入 `docs-abml.test.ts` 术语校验。
- [x] Assemble `02 Specificity domains` 精简与统一：收拢 `Mutations`（`H44C / L100C`）至面板顶部一处（`Apply` 附 `info` 悬停提示「仅对支持的结合单元应用」+ `Remove`）；提升 `IMGT / Kabat` 分段切换为面板全局控制；`trimmed` 改为按需显示的轻量徽标（悬停显示 `原始 → 截断 aa`）；重做 unit 标题行（去掉 `Ready`，改用独立类型/`dsFv` 胶囊徽标与 flex `gap` 修复粘连）；移除展开后按钮栏并将 `Edit` / `Delete` 图标化置入标题行（仅失败/待复核保留条件操作）；全部 `<details>` 折叠箭头统一为 `<Icon name="expand" size={14} />`。
- [x] Summary Excel：在 `renderBatchRow` 中复用 `assembleChains` + `groupChainSequences` 记录 `uniqueChains`（含未解析片段留空，会话 JSON 序列化时剥离并由 `hydrate` 重算），`batchSummaryXlsx` 在 `Modifications` 列后动态追加 `Unique chain 1 … N` 文本换行序列列（宽约 44 字符），补全核心与 Excel 单测并同步双语文档与实机截图。

### v0.2.1 版本更新

- [x] 根包、Web、Core 与根锁文件同步至 `0.2.1`（`5e0121c`），发布 GitHub Release `v0.2.1`（包含构型库卡片/筛选统一、Editor/Collection 审查精简、批量导出精简与双语文档站 12 张高分截图全量对齐）。

### v0.2.0 版本更新

- [x] 根包、Web、Core 与根锁文件同步至 0.2.0。已在生产构建中验证工作台显示 `MultiAb-toolkit v0.2.0`。独立文档站版本保持不变。

### 6d130e9 复查

- [x] 组装单元仅显示一个拖拽手柄。导入时只对请求层识别的网络故障显示连接失败。组名随已保存值同步，Esc 取消编辑。表格重试保留对称配对策略，预设互斥表排除 SELF 自配对。
- 回归见 `verify-batch-browser.mjs`、`verify-editor-import-browser.mjs` 和 `effector-conflicts.test.ts`。

### 1598aae 后续 · 科学规则与工作台修复（已完成）

已核对 20 项科学规则与 50 项 UX 意见。[功能和验证入口](feature-map.md)与[双语原型](prototype/post-1598aae.html)保留。仅支持桌面交互，画布复制、折叠及 ＋ Swap 延续悬停与键盘操作。

- [x] M0 确认计划，制作[双语桌面原型](prototype/post-1598aae.html)。会话不保存服务地址，首次重试需确认。重名默认另存副本，覆盖需再次确认。
- [x] 评审双语原型后开始开发。
- [x] M1 核验亚型连接、Fc 冲突与风险分级，保护自定义肘部。
- [x] M2 对齐序列服务与核心包的二硫键证据、分类复核和边界识别。
- [x] M3 防止编辑草稿丢失，隔离快捷键并同步导入状态。
- [x] M4 修复布局裁切、键盘访问、模板检索与双语文案。
- [x] M5 加固组装拖放、命名、会话恢复与手动备份。
- [x] M6 完成合集导入、分页、取消和导出反馈，验收双语文档及全量回归。

- IgG2/3 保留导入与声明复核边界。天然 IgG3 R435 单独提示。IgG4 接缝支持 ESKYG 和 ESKYGP。VH100–VL50 与 VHH 域内候选不写为确定键。G236R/L328R 仅依据序列审查，无独立可编辑预设。
- 合集刷新后清空。会话恢复不自动发送序列。批量下载加 UTC 日期，部分归档提示按分子统计，PNG 透明。
- 验收通过 1,414 项 Vitest、202 项 Python、五组桌面浏览器脚本、FastAPI/HMMER 合成输入、类型检查、应用和双语文档构建、18 项目录引文检查。CI 门禁 10/10，无新增发现。

### f1f703e 后续 · 合集删除与导出边界（已完成）

- [x] 删除与活动组 ID 同步更新，验证筛选、折叠及删除后的 v3 会话往返。
- [x] 总览 PDF 和 HTML 共用错误构型诊断文本，隐藏序列与内部标记。清单复用规范构型，跳过、失败和未完成行仅保留 ID 与状态。
- [x] 无有效行时拒绝完整归档。未解析分子保留构型和报告，省略全部链序列并在结果表标记 `INCOMPLETE-CHAINS`。见[功能地图](feature-map.md#编辑组装和合集)。
- [x] 1,402 项单测、类型检查、应用与文档构建、批量浏览器验收和 10 项 CI 命令通过。

### b345cda 后续 · 组装、合集与纯构型 AbML（已完成）

[实现与验收](feature-map.md#编辑组装和合集) · 桌面双语。统一模板兼容性、批次审阅和导出，序列与构型独立保存。

- [x] M0 · 已确认逐槽位核对代码与类型（方案 A），评审[双语原型](prototype/post-b345cda-ia-abml-vhh.html)和导出样例。
- [x] M1 · 统一 Fv/VHH 槽位签名，旧输入提取序列，AbML 输出仅保留构型。核查 RF 风险分级及 IgG4 引文。
- [x] M2 · 六个价态分组保留，Library 与组装模板库共用标签、检索、兼容性及复制规则。
- [x] M3 · Editor → Assemble → Collection（编辑 → 组装 → 合集）。合并分组与结果视图，解析归入合集，保留直接导入。新会话写 v3，读取 v1/v2。清理前明确提示影响所有来源的批次。
- [x] M4 · 统一合集和单分子导出，序列 PDF 可复制构型，FASTA/PNG 包附清单，验证独立归档包、往返及双语文档。

完整归档使用全部物理链。按来源筛选后可跨批次导出。旧会话按组装、解析的顺序合并，v1 仅替换编辑器。验收通过 1,398 项单测、五组浏览器检查、双语文档构建、18 条引文核验及 CI 的 10 项命令。

### 601a43c 后续 · 科学规则回归与边界修复（已完成）

[实现及验收用例](feature-map.md#科学审查与回归)承接上一轮复查。下方 ab83ceb 检查单记录当时交付范围。

- [x] M0 · 固定复现输入、独立预期及负例，补齐[双语桌面原型](prototype/post-601a43c.html)并确认。全物种首轮出现双位点偏移时复核 VL 比对，只有备用模型恢复两处 IMGT 保守 Cys 且两套编号均可用时才采用。Gallery 6 个 VL、Library 56 个 VL 更新编号及种系证据，原始序列、构型及配对不变。
- [x] P0 · 修复双向 scFv 接头回归，核验 VL 物种模型选择，补齐 Python 与 TS 的 IgG4 风险、Cys 占用、单侧 dsFv 和无轻链 C220 审查。
- [x] P1-A · 统一上铰链作用域和删除提示，区分重复区缺失与替换，验证 IgG4、F(ab′)₂ 及 VH/VHH 边界。
- [x] P1-B · 验证 C 端交换臂、批量肘部保留及端点重定位，统一纯 AbML、编辑与导入的 Fc 冲突判断。
- [x] P2 · 引文门禁从 9 条扩至全部带链接记录，保留有实验支持的 R409K 来源，修订双语文档和跨包测试。
- [x] 验收 · 取消固定偏移豁免。197 项后端、1392 项核心及工作台测试、五组浏览器验收、两套快照复算、18 条题录离线与联网核对及本地 CI 全部通过。Sonelokimab 白蛋白结合域在独立、串联首尾和 Fc 融合时均保留复核。

### ab83ceb 后续 · 科学规则与证据核验

[双语桌面原型](prototype/post-ab83ceb-science20.html) · [实现与验收](feature-map.md#科学审查与回归) · [证据边界](../docs/zh/science/engineering-rules.md)

- [x] #1–3 · CVL006 表 4 的 W 与正式序列表不符，采用 SEQ ID 13 的 VV。两份 452/335 aa，Gallery 83、Library 318 个恒定域均无未编号残基。重复区保留多解，展示缺口不参与编辑。IgG4 PVA-ΔG236 与完整双 G 分别验证。
- [x] #4–6 · 去除序列哈希特判，单靠融合拓扑保持 VH 并提示复核。分开检查接头核心、侧翼和末端，逐链重组。接头名称来源冲突时只记录序列，不指定作者。
- [x] #7、#9–12 · C220 按臂编辑，阻止孤立 CL C214，保留历史恢复与有效自定义键。核查 WT IgG4 S228 风险、保守 Cys、未解释 Cys、CH3 互补端点与三组 Kabat dsFv 位点。Dupilumab、Bimekizumab、Glofitamab 共六个 VL 双位点偏后一位，保留原始编号并提示复核，不自动纠偏或断言游离巯基。
- [x] #8、#13–16 · F(ab′)₂ 模板止于 G236。交换臂核对同型及肘部，区分 C 端 CrossFab。批量 κ/λ 双向重定位。新 scFv 模块 LH 20 aa、HL 15 aa，旧项目保持原样。保留 42 条预设、24 张卡及两种对称 BiTE。
- [x] #17–20 · 区分同链和同 Fc，核查 FcRn、HexaBody、配对平台及 cFAE 双位点。DHS 按完整三位点审查，SEED 仅检查明确声明。LPLIL 归入 FcγR 效应组，核查九条目录引文。工程提示不预测具体药代结果。
- [x] G1–G6 · 核查恒定域覆盖、模板、无标签审查、机制规则、端点占用及离线引文。在线核对独立执行。

### 8870987 后续 · scFv 取向与桌面工作流（已完成）

[功能与验收](feature-map.md#scfv-取向与桌面交互) · 来源 50 项，纯触屏 #40 和移动端 #47 排除。保留桌面鼠标、键盘和高对比度支持。

- [x] M0 已制作[中英文桌面原型](prototype/post-8870987-scfv-ux.html)，已确认。
- [x] M1 五组 scFv 按取向拆卡，BiTE 仅保留 HL–HL、LH–LH 两种对称组合，预设 34 → 42，Editor 卡片 19 → 24。保留原 ID 与历史会话，支持同批比较。
- [x] M2 P0（11 项）保护草稿、撤销、残基访问、错误本地化和导出唯一性。后台 VH → VHH 需先复核，确认后可一步撤销。
- [x] M3 P1（24 项）完善编辑、突变预览、序列导入、取消导出和键盘交互。仅在当前页面内跨批次、跨工作区续跑，续跑缓存不写入会话。
- [x] M4 P2（13 项）统一历史提示、筛选、状态反馈、工作线程恢复及桌面视觉。生成按钮仅在悬停或聚焦时显示首个阻塞原因。
- [x] M5 同步双语文档、截图和测试索引，42 条快照复算一致，既有 34 条内容未变。1,279 个 Vitest 用例、桌面 Chromium 验收、文档构建与本地 CI 10 项检查通过。1024 和 1440 像素下选中域文字最低对比度 6.45∶1。

### d2cc29b 后续修整（已完成）

[已确认桌面双语原型](prototype/post-d2cc29b-polish-and-fixes.html) · [功能与验收](feature-map.md#桌面工作区与工程目录复核) · [工程目录证据](../docs/zh/science/engineering-rules.md#catalog-evidence)

- [x] M0 桌面鼠标与键盘操作。保留 AbML 1.3、会话 v1 导入和 v2 往返。取消触屏适配 U4。
- [x] M1 删除、去重和批量 FR 操作可撤销。仅修改元数据时保留注释。价数按特异性代码顺序显示，导出保留位点统计。SELF 和两项 HEXABODY 仅适用于 IgG1 / IgG1(REM)，保留历史输入。工程目录按具体公开号标注日期，未核实的代表实例留空。
- [x] M2 画布、缩略图、PNG 和矢量 PDF 使用同源静态字体，希腊字母无需中文字体包。[构建与许可](../docs/zh/dev/setup-and-architecture.md#构型字体与离线导出)
- [x] M3 三个工作区保持来源导航，支持精修回写、禁用原因、绑定与解绑、导入预览、共轻链复核、分类型导出提示和键盘菜单。
- [x] M4 双语指南、截图及来源同步，完成单元、浏览器、文档和 CI 验收。

### Batch Design、IGLC2 默认值与全局 Session（已完成）

[已确认双语交互原型](prototype/batch-design-and-global-session.html) · 沿用 AbML 1.3、现有注释服务和渲染器。[批量操作与会话](../docs/zh/guide/batch-and-cli.md) · [架构与测试](../docs/zh/dev/setup-and-architecture.md)。

- [x] M0 Editor 与批量设计新选 λ 默认使用 IGLC2（P0DOY2），保留四种 λ 参考与既有序列。
- [x] M1 规范共轻链 VL.ab，按构型解析槽位、复制并互换任意两个独立槽位，验证类型、CL 归属和 FR 编辑后拼装。
- [x] M2 三工作区共用顶栏和 Session v2。v1 仅恢复编辑器，v2 恢复全局状态，按需重绘。
- [x] M3 Batch 更名为 Batch Parse。取消追加／替换切换，每次解析自动新建批次。支持单批删除、清理全部解析批次、逐行回写、单批及全部批次的六种导出。
- [x] M4 Batch Design 管理构型、分组结合单元与注释。Editor 无需选择轻链即可加入。构型列表限高滚动，支持拖动排序、悬停 ＋ Swap 和一键去重。双槽直接互换，更多槽位任选两个，已有版本定位高亮。共同设计的构型须特异性数量一致且不能混用含与不含 VHH 的构型。VHH 显著标记，绑定不兼容时报警并保留原值。结合单元按 CSV group 分组，拖动序列名到抗原名旁绑定，每槽单选。复用 Editor 单域序列高亮，突变默认折叠。共轻链 VL 或目标 CL 不同时弹窗选择来源。κ/λ 与 CL 覆写冲突的条目须修正后才能生成。
- [x] M5 双语文档与自动化测试追溯，验收跨工作区恢复、导出、异常处理、桌面和窄屏。

### scFv 局部折叠与构型草图（已完成）

[操作指南](../docs/zh/guide/editor.md) · [双语原型](prototype/scfv-and-format-sketch.html) · 复用核心布局与 SVG 渲染器，保持 AbML 语义及常规导出行为。

- [x] 双语原型已确认，覆盖折叠前后、草图展开与收起、窄屏、复制和异常状态。
- [x] S1–S3 按同链唯一互配的 VH–L–VL 或 VL–L–VH 局部折叠。Fc 两端、独立链和多链增域后保持配对，连续单元不重叠，保留标准 BiTE 排布。
- [x] F1–F3 画布右下角显示可折叠的无字构型草图，跟随编辑和拖拽松手后的布局。默认只显示草图，点击图面复制透明 PNG，悬停时中央显示半透明复制图标，左上角显示折叠箭头。保留工具栏快捷复制。
- [x] F4 几何回归、双语浏览器和全量检查通过。PowerPoint 实测粘贴为独立图片，PNG 透明像素由浏览器验证。同步使用指南与开发文档。

### 工作台提示、Mini 粘贴与突变详情（已完成）

[双语原型](prototype/ux-and-catalog-fixes.html) · [操作指南](../docs/zh/guide/editor.md#在最简视图粘贴)

- [x] 普通按钮与折叠标题不再重复提示自身文字。保留图标说明、禁用原因和结构域证据，补充 Standard / Mini 的鼠标与键盘提示。
- [x] 工作台与文档演练场从 Mini 整份粘贴后切回 Standard。有效输入直接替换，工作台一次撤销恢复原项目。错误或空白输入保留原文、诊断和上次有效图。
- [x] C220S 与 H-upper-del 双语备注去除数量描述，保留实例、适用范围、来源和估算数据。
- [x] 同步中英文文档与回归测试，覆盖桌面和窄屏、撤销重做、演练场与突变详情。

### 构型图渲染与悬停修正（已完成）

[已确认双语原型](prototype/abml-svg-review.html) · 延续下方已完成的文档站修复。共用渲染器只呈现已知结构关系与编号证据，不修改配对、序列或会话数据。

- [x] 基线复核。常规 IgG4 与裸 CrossMab 的 CL–CH1 单键已补前景。编辑器交互画布默认可见备注，PNG 导出单独关闭批注。
- [x] P0 补齐独立 Fab、F(ab′)₂ 的 H–CL 和链间 dsFv 单键端点与徽章。间距不足时将 dsFv 徽章移至外侧并用引线关联，保护已定位的上铰链、已有证据及命中区。
- [x] P0 长抗原名按明确配对的 Fab 臂合并外标。同名不同臂各自保留，短名称与 scFv 维持原显示。
- [x] P1 静态图默认关闭侧边批注，交互 SVG 即使设置 `comments: false` 也会携带可见备注。二硫键提示逐端保留 EU、Kabat、插入码和无映射回退。
- [x] P2 按转移短柱实际尺寸、旋转与描边计算边界，验证画布和导出不裁切。
- [x] 已制作双语对照原型，覆盖 6 个页面及 24 个状态。
- [x] 已验证核心、工作台、双语文档、PNG 和 PDF。1,175 项自动化测试与 CI 10 项检查通过，批量 PDF 同时核对了两条声明键和无键对照。

### 文档站构型展示修复（已完成）

[已确认双语原型](prototype/docs-visual-fix.html) · 首页从本地快照离线生成，写入前校验抗原、二硫键和突变证据。截图时逐张核对语言和 Web 包版本。已在 1280px 与 375px 下检查中英文首页、演练场、快速上手、语法和编辑器指南。

- [x] V1 **P0** 首页从 Gallery 完整快照生成 Ivonescimab（PD-1 × VEGF-A）2+2 IgG1-scFv。显示四枚金色 S–S、域内抗原、正体 LALA 和 C 端接头。同步双语替代文本，移除外置引线与注释灰框。同步重拍编辑器概览、序列抽屉和批量工作台的中英文截图，共六张，左上角完整显示 `MultiAb-toolkit v0.1.0`。
- [x] V2 **P0** 让无上铰链转移定位的跨链 CL–CH1 单键清晰可见。保留已定位转移段与原有证据等级，不推断新位点。四链和五链 CrossMab 示例分别显示 5 和 6 枚 S–S。
- [x] V3 **P1** 构型展柜八张卡片开启域标签，保留糖链、隐藏链号和注释框，保证窄屏可读。
- [x] V4 **P1** 核心与文档测试按域对验证前景端点、徽章和标签，配合双语桌面及窄屏预览验收。

### 文档站（已完成）

面向抗体工程师的任务导向双语文档，部署在 GitHub Pages。

- [x] 首页与快速上手：以用户收益开篇，说明本地工作台与文档内演练场的边界，补齐 `git clone`、macOS / Linux / WSL2 与 nvm 指引，AbML 示例由最简 IgG1 逐层递进。
- [x] 新增「典型工作流与常见问题」：从双抗 FASTA 到汇报图和逐链 PDF 的完整流程，以及安装、ANARCI、端口、剪贴板、`stale` 状态等排障。
- [x] 界面截图中英各一套，由 `scripts/capture-docs-screenshots.mjs` 自动截取，已关闭 Toast 并展开工程审查；移除已下线的 SVG 导出文案，补入 Phase 10 的序列修改绿点与 `generate-gallery-snapshots.py`。
- [x] 用户指南去除开发黑话与 TL;DR 模板，效应突变按用途分组，`engineering-rules` 的长表格拆为分节；`abml/grammar` 分为速查与正式规范两部分，TypeScript 接口移至开发页；中文术语统一（构型、序列抽屉、工程审查、HMM 索引库、1-based 闭区间、实测替换）。
- [x] 定位收口为「面向多特异性抗体工程的本地工作台」，全站去除汇报 / PPT 措辞；首页图重新生成并关闭侧边注释灰框，移除会引起悬停抖动的 `translateY`；演练场 `标准 / 最简` 改为只切换 AbML 源码视图，画布标签保持不变。
- [x] 「抗体工程规则」按六个实战场景重写（位置与交界编辑、二硫键与 CrossMab、异源二聚化、dsFv、联合审查、VH / VHH），每节附对应测试文件。dsFv 一节区分后端识别（VH44–VL100 与 VH105–VL43）与网页预设 / 审查（仅 VH44 / VL100）。`PRESET-NON-WT` 暂无测试覆盖，未写入文档。
- [x] `docs-abml.test.ts` 校验中英页面对称、各语言使用本语言截图、AbML 示例零诊断，并禁止 `SVG ZIP`、TL;DR 与不统一术语回流。

### [v0.1.0](https://github.com/william-swl/MultiAb-toolkit/releases/tag/v0.1.0) · 首个正式版本

包含 Phase 10 及此前功能。项目、Core 和 Web 统一为 0.1.0。发布版由 [Release web](../.github/workflows/release.yml) 构建，产物名为 `multiab-web`。

### Phase 10 · 离线 Gallery、Library 掩码与序列面板精简（已完成）

[已确认双语原型](prototype/phase10.html) · [操作与验收](../docs/feature-map.md#phase-10-操作与验收)。9 个 Gallery 快照和 34 个 Library 模板均通过真实模型复算。载入基线保存在本地项目和会话 JSON 中。

- [x] P10.1 **P0** Gallery 全目录预注释入库，浏览、详情和载入均不请求注释服务。脚本可复算并校验快照。
- [x] P10.2 **P0** Library 可变区恢复 X 掩码，保留框架、特异性标签及必要工程设计。Unique 按整链序列合并，含 X 时还需特异性标签一致。ANARCI 失败局限于相应域，仅 IMGT 对精确匹配模板提供静态分区，Kabat 无结果时不高亮 CDR。Sequence 与 PDF 明示模板，保留既有导出规则。
- [x] P10.3 **P1** Engineering review 与 Inspector 的 Disulfide 各只需展开一次，直接显示审查信息与证据。
- [x] P10.4 **P1** Sequence 域按钮以绿点及双语文字标识载入后的变化。初始携带工程标记不亮，恢复基线后熄灭，重开沿用保存的基线。覆盖 Unique 与撤销重做。
- [x] P10.5 **P0** 移除纯序列基序扫描及相关提示，取代 P3.4 中的 CDR 基序提示约定。保留结构校验、N297 糖链图元、工程审查与操作警告。

### Phase 9 · 突变提示、单域范围、连接区表单与 Fab 二硫键同步（已完成）

[已确认双语原型](prototype/phase9.html) · [操作与验收](../docs/feature-map.md#phase-9-操作与验收)。单独回退上铰链编辑时按会话记录核验配对，缺少证据或端点冲突时提示复核。

- [x] P9.1 **P0** 可用突变按钮仅显示作用域预览或菜单，禁用按钮仍说明原因，兼顾鼠标和键盘。
- [x] P9.4 **P0** 应用 Upper hinge deletion 或 C220S 时，若会孤立 CL C214 则阻止操作，其他编辑同步序列、AbML 声明、结构注释与图形。保留可验证的其他配对，仅清理失效键和无位点的常规 H–CL 声明。撤销一次完整恢复。Remove / Revert 仅在有原始记录且端点有效时自动恢复，否则提示复核。
- [x] P9.2 **P1** Modification 随选中域过滤已应用突变、Disulfide 与 CrossMab。选中 Fab 相关域时保留所有臂，关联臂置顶高亮。手动配对双向排除 Linker，已有记录保留。取消选择恢复全分子视图。
- [x] P9.3 **P1** 简化可变区与恒定区连接处的表单，默认留空，提供目标域切换和完整前缀实时预览（RT → ST、RT → AS），保留已观察变化的只读说明。同步工程问答中的 P331 写法。

### Phase 8 · 画布提示、导出与来源信息精简（已完成）

[已确认双语原型](prototype/phase8.html) · [操作与验收](../docs/feature-map.md#phase-8-操作与验收)。34 个模板复算一致。与基线 `4b31d2a` 逐字段核对，仅 70 条二硫键来源记录中的 84 个位点改用单字母写法。保留 Phase 7 的 18 号物理链标签、模板风险提示和界面及 CSV 诊断。SVG 继续作为内部绘图格式。

- [x] P8.1 **P1** 逐链序列 PDF 跨页时只保留固定页眉、页码和分隔线，移除所有自动续行标题。
- [x] P8.2 **P1** 序列抽屉与 PDF 隐藏正常链的来源标签，保留模板拼装警示。Unique 按长度、链号、拷贝数的顺序显示，图例去掉 ASEQ 前缀。
- [x] P8.3 **P1** 下线 Batch 的 SVG ZIP，移除无用分支和文案。保留 PNG 复制与打包、AbML ZIP、PDF 和缩略图的内部渲染。
- [x] P8.4 **P0** 交互与静态 SVG 均移除全部原生 `<title>`，保留根级 `aria-label` 和 `<desc>`。画布保留自定义提示和键盘访问。
- [x] P8.5 **P0** 精简 CrossMab 臂卡并隐藏内部来源串。域检查器的上铰链转移行只列片段和范围，配对位点与状态仅在二硫键行显示一次。
- [x] P8.6 **P2** Python 接口提示与 Library 快照统一使用单字母残基位点，核对序列、编号、配对及证据不变。

### Phase 7 · 构型图、突变详情与 PDF 精简（已完成）

[已确认双语原型](prototype/phase7.html) · [操作与验收](../docs/feature-map.md#phase-7-操作与验收) · [报告与诊断](../docs/stage-5-status.md#batch-状态与导出)。按物理链核对各端构型图，预览与导出不改动分子、编号证据或编辑历史。

- [x] P7.1 **P0** 精简域悬停提示。二硫键位点只在键上显示，接头只显示连接方向和长度，抗原名只显示一次。
- [x] P7.2 **P0** Editor、SVG、PNG 和 PDF（含 Batch）统一使用 18 号物理链标签，与突变标签同字号。中英文均显示 `Chain 1`、`Chain 2` 等，位置一致，避免裁切和重叠。
- [x] P7.3 **P0** 修正突变详情的关闭按钮和专利说明间距，精简 EU 位点和已应用链信息，单独标注适用 Fc 亚类。
- [x] P7.4 **P1** 中英文界面、工程提示、Gallery 和导出中的氨基酸位点统一采用单字母写法，保留编号体系与原始证据。
- [x] P7.5 **P0** 删除单分子及 Batch 逐行序列 PDF 的 Diagnostics 章节和书签。链与域只留影响序列解读的信息，解析失败或 VH/VHH 待确认的逐行 PDF 只留一行状态或原因。Batch 汇总 PDF 去掉警告和工程信息。界面审查和 CSV 诊断保持完整。
- [x] P7.6 **P1** 更新 Library 空搜索建议，修复 dsFv 选残基时菜单提前关闭、单项预览挡住邻近按钮和反复绑定监听的问题。

### Phase 6 · 二硫键几何、突变预览与模板精简（已完成）

[已确认双语原型](prototype/phase6.html) · [操作与验收](../docs/feature-map.md#phase-6-操作与验收) · [编号与候选规则](../docs/antibody-engineering-qa.md#导入突变的证据与移除范围)。悬停和键盘聚焦只预览。无警告操作一次生效、一步撤销，覆盖或工程风险需要确认。

- [x] P6.1 **P0** 修正 IgG1 CL–H 路径，左右臂从 CL 锚点直接斜连，S–S 随线倾斜，必要时轻微弯曲避开 CL，保持 EU 220、226、229 的纵向次序。
- [x] P6.2 **P0** 按物理链汇总 Fc 的 EU 和 FR 的 Kabat 变化。无法验证编号时明确标识回退坐标。
- [x] P6.3 **P0** Revert / Remove 共用单入口。多范围通过悬停或键盘聚焦展开，逐项预览，无警告时直接执行。
- [x] P6.4 **P0** 已应用的 Swap 预览两链角色与位点变化，无警告时直接交换，RF 随 Hole 迁移等风险仍需确认。
- [x] P6.5 **P1** Add S228P 和对称 Fc 操作复用预览与警告规则。未应用的 Swap 仅切换预选方向。
- [x] P6.6 **P1** dsFv 回退合并入口，导入项保留默认候选并允许在菜单内改选。按 VH44 / VL100 的 Kabat 编号预览，保留单侧未配对风险提示。
- [x] P6.7 **P1** 仅移除 Library 的 igg1-rem 模板，35 → 34 个条目，仍为 19 张卡。保留 REM 识别、参考、编辑与导出。

### Phase 5 · 突变编辑、构型图与 Library 默认序列（已完成）

[已确认双语原型](prototype/phase5.html) · [操作与验收](../docs/feature-map.md#phase-5-操作与验收) · [工程规则](../docs/antibody-engineering-qa.md#phase-5-工程规则)。模板默认值仅影响新建分子，导入序列和已有项目保留原始证据。

**A · Modification**

- [x] P5.1 `In sequence / 序列已有` 改为 `Initial / 初始携带`
- [x] P5.2 同类突变聚合为单张卡片、按类别与目录顺序稳定排序，消除重复域与冗余 `Partner`
- [x] P5.3 彻底弃用 `Restore reference` 及平铺多按钮，收敛为单 `Revert / Remove` + 二级作用域选择
- [x] P5.4 无序列/空画布时隐藏 `Disulfide` 与 `CrossMab` 折叠组

**B · 弹窗与悬停**

- [x] P5.5 取消点击 info 按钮后的蓝色焦框；关闭按钮改为右上角 `×`；支持点击弹窗外遮罩关闭
- [x] P5.6 修复 `.applied-mutations li button` 与 `.fc-details-button:hover` 优先级倒挂导致的文字抖动

**C · 链大纲**

- [x] P5.7 左侧大纲标签改为 `Chains / 链`，移除链标题的复制按钮。
- [x] P5.8 链名统一为 `Chain N`（去掉 `Fc chain` 与 CrossMab 后缀）；芯片顺序改为 `1 VH`、`2 CH1`

**D · 构型图**

- [x] P5.9 轻链 `CL–H`（EU Cys220）连接点上移至两条 `H–H`（Cys226/229）上方
- [x] P5.10 所有二硫键统一实线 + 实框，不再以虚线区分 `predicted`（证据保留在 tooltip 与报告中）
- [x] P5.11 无修饰时不在 CH2 方块内部印出 `N297` 字样（保留糖链图标与悬浮提示）

**E · IgG4 提醒与模板**

- [x] P5.12 多条 IgG4 链合并为一条提醒，仅为已核实且可编辑的 Ser228 链一次确认添加 S228P，编号待核实的链单列
- [x] P5.13 移除“必须先有 KiH/沉默突变”的过滤门槛，使 2+2 对称 IgG4 等野生型 IgG4 均触发 S228P 提醒
- [x] P5.14 Library 中含 EU 228 的 IgG4 模板默认携带并标明 S228P，包括 F(ab′)₂。Fab 保持原样。
- [x] P5.15 六个 Fc C 端融合模板仅在接 linker 的重链删除 K447，保留 2+1 未融合侧的 K447。

**验收**

- [x] P5.16 同步规则文档与自动化测试，完成快照、双语浏览器回归和本地 CI 检查。

### Phase 4 · 工程审查、编辑交互与构型图（已完成）

[已确认双语原型](prototype/phase4.html) · [操作与验收](../docs/feature-map.md#phase-4-操作与验收) · [工程规则与证据](../docs/antibody-engineering-qa.md#phase-4-局部-fc-复核)。保留原始逐链证据，区分设计意图、序列命中和实测功能。变更前预览两侧影响，停止注释后保留用户输入。

**A · 工程审查与 CrossMab（P0）**

- [x] P4.1 补齐 GAALIE、相邻 LPLIL 和 ENHANCEFCGR 的效应冲突与 FcRn 联动提示。
- [x] P4.2 按局部 Fc 对识别 IHH-AAA、FcRn 及效应设计不对称，同方向但签名不同也提示，注明功能差异尚未证实。区分部分证据和未评估状态。
- [x] P4.3 归并 AEASS、FEA、DAPA、LALAPA，恢复 IgG2/3 融合 VHH 的额外 Cys 候选提示，维持恒定区限制。
- [x] P4.4 跨链合并等价提示，警告优先，Editor、Batch 与 PDF 使用双语可读分类，保留逐链证据。结果 CSV 将规则代码与可读说明分列导出（`Diagnostic Codes`、`Diagnostics`）。
- [x] P4.5 恢复常规 Fab 时将有证据的上铰链归还 H 域，校验序列和键坐标，精简 CrossMab 主行。

**B · 突变面板（P0）**

- [x] P4.6 整分子视图顶部汇总 Fc、铰链和 dsFv 已应用突变，支持定位与适用操作。
- [x] P4.7 无外框 Info 图标紧跟突变名称，Swap 与应用、还原操作对齐。
- [x] P4.8 已应用或序列已有的完整非对称配对可在安全检查和双链预览后交换角色。
- [x] P4.9 隐藏未命中的只读项，区分「序列已有」与「编辑新增」。
- [x] P4.10 点名冲突预设与 EU 位点，补全双链预览和警告，符合条件的 IgG4 配对支持双侧 S228P。
- [x] P4.11 Info 隐去工作簿术语，保留已核实的机制、适用范围、文献、案例及专利参考。

**C · 检视栏（P1）**

- [x] P4.12 基因型或亚型置顶，合并特异性和抗原输入，序列编辑完成后自动刷新编号，失败时提供手动重试。
- [x] P4.13 清理伪按钮和无效点击框，保留键盘、触屏访问与操作焦点。
- [x] P4.14 Notes 聚焦手写备注，受管突变在 Modification 管理，底层标签无损往返。

**D · 构型图（P1）**

- [x] P4.15 按证据统一二硫键连线与徽标虚实，核对图例和导出一致性。
- [x] P4.16 白底深色正负电荷图标放大至两倍，验证多突变标注下的遮挡与裁切。

**E · 导入、批处理与联调（P2）**

- [x] P4.17 多链 FASTA 粘贴拆分，停止注释后保留弹窗和草稿。
- [x] P4.18 表格与 FASTA 批量注释可中止，保留输入与配置，展示本轮部分结果并标明未完成行，支持重试。
- [x] P4.19 项目保存失败时提醒备份并启用离开保护，写入恢复后解除对应保护。
- [x] P4.20 补齐本机 8274 来源白名单，开发 API 禁止托管旧构建，单端口运行保留网页服务。

**验收记录**　2026-12-13 通过本地 CI、类型检查、构建、单元测试、语料回归、浏览器交互与 PDF 检查。单端口和开发模式均验证同源注释。开发 API 不再提供旧构建网页。

### Phase 3 · 本地启动与边界复核（已完成）

基线为 `3d108cb`。[启动与缓存验收](../docs/development.md#本地启动) · [工程规则与回归](../docs/antibody-engineering-qa.md#phase-2) · [导入和导出](../docs/feature-map.md#序列注释与批量导入)

- [x] P3.1 单端口运行。FastAPI 在 API 路由之后提供前端构建产物。缺少产物时保留独立 API。验收首页、静态资源、Worker、健康检查和序列注释。
- [x] P3.2 仅本机页面默认同源，其他站点继续默认连接本机 API。Vite 代理注释和健康检查。保留用户设置的合法服务地址，核对 Editor、Batch 和局部刷新。
- [x] P3.3 拆分启动命令并验证首次启动、更新与退出。具体入口见 §1.3。
- [x] P3.4 恢复 IgG2/3 同链独立的 dsFv 和有胚系证据的 IGHV3 结合风险提示，不据此推断整分子纯化行为。覆盖整链过滤和最终结果过滤，维持上表的亚型专项限制。
- [x] P3.5 验证分段 CH2 证据不完整时的 N297 绘图回退，避免以零长度代替未知长度。
- [x] P3.6 修正 IgG4 下铰链 234/235 取代合并 ΔG236 时的编号，保留其他亚型的约定。
- [x] P3.7 复核批量导出开关与 CSV、AbML ZIP 的视觉归属和窄屏排版。中英文标签已指明作用范围。
- [x] P3.8 F(ab′)₂ 末端 X 整段允许 H6 至 H10 的全部长度，可带 GS 或 LE 前缀。验证允许和拒绝案例，保留原始坐标与未知尾部的复核提示。
- [x] P3.9 2026-12-13 完成规则文档、自动化回归和双模式浏览器验收。本地 CI 10/10 通过，新增违规 0，固定语料 32 项通过。

**保留既有设计**　冲突的二硫键声明不计入总数，独立结构证据仍计入。逐链 PDF 对超过 250 aa 的 unknown 段显示带长度的占位文本。

### Phase 2 · 工程判断和导入一致性（已完成）

- [x] P2.1 按上表验证五种亚型，补齐默认导入识别，清除 IgG2/3 专项推断与编辑路径。
- [x] P2.2 保留部分胚系证据，修复 VH/VHH 证据优先级、RF 误复制及 CrossMab 往返证据丢失。 [交换证据的会话范围与恢复规则](../docs/antibody-engineering-qa.md#crossmab-交换与恢复)
- [x] P2.3 Editor、Batch 共享工程审核和严重度，表格与 FASTA 共享可选自动组装。
- [x] P2.4 统一 Fc 签名、复合预设、配对角色及编辑范围，开放指定 IgG4 预设。
- [x] P2.5 落实 scFab 短接头策略，验证编号边界和二硫键候选的证据要求。
- [x] P2.6 核对糖链、二硫键图形与摘要，统一序列导出提示及批量报告。
- [x] P2.7 完成跨语言、跨入口、项目往返和浏览器验收，同步规则文档及测试索引。

2026-12-13 通过本地 CI 全部 10 条命令。Vitest 1102 项、固定语料 32 项、默认模型 Python 179 项通过。默认与扩展模型均核对五种亚型。Editor、导入、CrossMab、逐链下载与 Batch 均通过浏览器验收。[规则及测试索引](../docs/antibody-engineering-qa.md#phase-2) · [导入与导出](../docs/feature-map.md#phase-2-导入与批量复核) · [已确认原型](prototype/phase2-engineering-review.html) · [dsFv 原型](prototype/dsfv-and-topology-review.html)

**设计约定**

1. **工程规则。** Python 负责提供可追溯的结构、序列和编号证据。核心包按局部 Fc 单元判定完整签名、互补角色和冲突。全链与单域刷新共用组合成立条件，编辑预览与最终审核使用同一判断。跨语言以相同案例核对结果。面板分类不决定自动复制资格。
2. **审核结果。** 每条规则声明所需证据。纯 AbML 也执行能成立的拓扑检查。审核返回规则码、严重度、相关链与证据，Batch 汇总时保留独立的导入、解析及校验诊断。摘要、图形与导出区分用户声明、预测和已验证证据。
3. **已确认行为。** scFab 满足其余配对条件时，24–29 aa 自动配对并提示复核，≥30 aa 沿用现行规则，<24 aa 不自动配对。IgG4 新增 HexaBody E430G、E345R 和 SELF（S267E/L328F）导入识别与一键应用，保留冲突审核。
4. **用户操作。** 风险提示允许复核后继续。对称 Fc 的施加与移除均明确操作范围。完整链序列导出统一处理模板和歧义残基，批量开关注明适用格式。

### 已交付里程碑

- [x] 2026-12-12 按[导入突变原型](prototype/imported-mutation-evidence.html)区分完整导入、部分命中和组合新增项。按实际目标确认还原，保留独立编辑，隐藏无 Fc 预设，优化铰链贴边标注。序列视图与 PDF 依据校验过的 CrossMab 记录解释边界转移。[规则与回归](../docs/antibody-engineering-qa.md#导入突变的证据与移除范围)覆盖 9 个 Gallery 样例、会话重开和 Batch 编辑，五组浏览器验收、PDF 校验及 CI 10 项检查通过。

- [x] 2026-12-12 执行[已确认的无引线原型](prototype/fc-targets-and-diagram-parity.html)。[Fc 编辑](../docs/antibody-engineering-qa.md#突变操作范围)按唯一伙伴和相邻域定位，RF 逐对指定一侧，移除和还原区分单对与全部配对。[画布、PNG、PDF 与缩略图](../docs/feature-map.md#构型导出的备注与突变标签)复用逐域标注。五组浏览器验收与 CI 10/10 通过。

- [x] 2026-12-12 按[已确认原型](prototype/modification-scope-and-labels.html)区分单域、同链组合、单对及多对操作，支持逐对换向和混合亚型筛选。[操作范围与回归](../docs/antibody-engineering-qa.md#突变操作范围) · [示例命名、外置标注及导出](../docs/feature-map.md#示例命名与可读标注)。Gallery 图标独立留位，Editor 与 Batch 的 Format 图高均限制在可用页高的 30%。CI 10/10 及五组浏览器验收通过。

- [x] 2026-12-12 按[双语原型](prototype/modification-and-recognition.html)更新 Modification。保留五组原色，VH–VL 并入 [Disulfide](../docs/feature-map.md#editor-二硫键预设)，跨域连接置底。补充[突变资料与证据范围](../docs/antibody-engineering-qa.md#突变资料的口径)。
- [x] 编辑器刷新编号时，HMM、V、J 均为 alpaca 时[自动判为 VHH](../docs/antibody-engineering-qa.md#vhvhh-分类与复核)。保留末尾单残基并统一 Ivonescimab 与 Library 的折叠布局。CrossMab 仅保留[自动识别、交换与还原](../docs/antibody-engineering-qa.md#scfv-末端与自动-fab-交换)。

- [x] Editor 抗体图采用白底、倾斜 Fab、独立 H 和等宽 CH2/CH3。KiH 轮廓与二硫键证据分开显示，CrossMab 及融合接头按物理链定位。域轮廓、字号、二硫键转角与接头波形按已确认原型做比例回归。[基础原型](prototype/editor-antibody.svg) · [扩展构型](prototype/editor-antibody-variants.html) · [渲染验收](../docs/stage-2-acceptance.md#editor-抗体图)

- [x] AbML 解析和核心校验。[阶段 1](../docs/stage-1-acceptance.md)
- [x] 构型布局与 SVG 渲染。[阶段 2](../docs/stage-2-acceptance.md)
- [x] 浏览器交互编辑与导出。[阶段 3](../docs/stage-3-acceptance.md)
- [x] 表格批量渲染和报告导出。[阶段 4](../docs/stage-4-acceptance.md)
- [x] 序列导入、域注释和编号服务接入。[阶段 5 现状和覆盖范围](../docs/stage-5-status.md)
- [x] 42 个固定序列构型离线载入，支持 24 张卡片选择完整模板、真实模型快照校验、F(ab′)₂ 铰链注释和可撤销的非 IgG 标签清理。[Library 规则和验收](../docs/antibody-engineering-qa.md#library-固定参考序列)
- [x] 分子命名随项目恢复，单分子图片、FASTA 与 PDF 显示名称。[界面及验收](../docs/feature-map.md#分子名称与单分子导出)
- [x] 单分子图片省去备注栏，Fc 突变按分类色分行贴边，空间不足才编号。[导出规则及验收](../docs/feature-map.md#构型导出的备注与突变标签)
- [x] 工作区共用顶栏，支持 FASTA 拖放、撤销重做和视口通知。批量支持多 FASTA、对称 Fc 重注、逐分子会话历史、单分子 PDF ZIP 及汇总 PDF。[工作流及验收](../docs/feature-map.md#批量预览及导出)
- [x] 轻链 VHH 融合保留 Fab 配对及对齐。Batch 和 Editor 支持待复核 VH/VHH 的确认与切换，保留 ASEQ 和编号。Batch 状态随当前异常原因更新。[原型](prototype/batch-status-and-vhh-review.html) · [分类规则](../docs/antibody-engineering-qa.md#vhvhh-分类与复核) · [状态与导出](../docs/stage-5-status.md#batch-状态与导出)
- [x] 序列识别静默 4 类常规/误报警告（CH2/CH3 跨亚类 1–2 aa 边界重叠、CH3 融合尾段、可变域边界微调及 ≥12 aa `VL–VH` 接头）；Fc C 端融合 VHH/scFv 在构型图中按画面左右向外错开约 0.8 个 CH3 宽度（scFv 整组外移），不再回到 CH3 中轴；前后端彻底剥离 AbML 内联序列，改为纯结构 AbML + 独立 `domain_sequences` / `sequences` 伴随数据。[语法与序列化](../docs/abml-grammar.md) · [识别与状态](../docs/stage-5-status.md#batch-状态与导出)
- [x] 精简序列导入与 PDF 复核项，支持 Batch 逐行下载与 ZIP 同格式的 PDF。汇总报告使用当前异常原因，并在详情大图列出密集突变。AbML ZIP 为每个有效结果导出一个标准 AbML 文件。[原型](prototype/batch-row-pdf-and-clean-review.html) · [导出验收](../docs/feature-map.md#批量预览及导出)
- [x] Library 使用六组及五链 2+1 CrossMab 快照。常用元件一键追加，保留原 Fc 支架和配对证据。[界面与验收](../docs/feature-map.md#library-固定参考序列)
- [x] Editor 与 Batch 精简工作台。顶栏语言按钮统一切换，i18next 资源校验中英文键及插值变量一致。AbML ANTI 注释支持按特异性批量编辑，画布、复制图像、Batch 构型图与链序列 PDF 共用显示模式。[原型](prototype/workbench-streamline-and-antigen.html) · [功能和验收](../docs/feature-map.md#特异性抗原标注和导出)
- [x] Mini 支持查看、复制与整份粘贴，逐字编辑在 Standard 中进行。Sequences 专注序列检视、编辑和导出，四处二元切换共享滑块。纯拓扑导入提示域级二硫键精度。[原型](prototype/abml-purity-mini-and-sequences-ux.html) · [规则与验收](../docs/zh/guide/editor.md#在最简视图粘贴)
- [x] Editor 顶栏导入和导出会话 JSON。AbML 使用 Standard / Mini 与可定位的 Valid / Error 诊断。Notes 合并 MOD 和 NOTE，也展示当前改动和证据。移除 Inspector 的 Domain actions 与重复的编辑入口，保留拆分结构的解析与渲染。[双语原型](prototype/editor-cleanup-and-session-json.html) · [语法与验收](../docs/abml-grammar.md#notes-显示规则)
- [x] AbML（含 Mini）、画布和链大纲同步域级悬停与选中，支持跨域选区。模板组装链在 Sequences 和逐分子链序列 PDF 中显示警告。[双语原型](prototype/abml-sync-highlight-and-template-warning.html) · [同步规则与验收](../docs/feature-map.md#abml-域级同步高亮) · [警告规则与验收](../docs/feature-map.md#editor-逐链序列与下载)
- [x] 工作台采用浅色单主题，Help 弹窗整合快捷键和图例。Reset 清除固定位置并适应画布，等宽选择控件稳定布局。Gallery 默认展示来源支持的抗原名，Gallery 与 Library 构型自动填充分子名。批量 FASTA 拒绝重名，逐分子 PDF 使用分子名。突变、CrossMab、序列警告及工程复核支持中英文。[原型](prototype/ui-polish-and-help-legend.html) · [工作台与验收](../docs/feature-map.md#确定性渲染与工作台)
- [x] AbML 校验、摘要和编辑统一按伙伴位置读取二硫键计数。序列识别和 Library 为兼容 Fc 输出双向 `CH3:CH3`，铰链键单独按证据判定。Fc 工程采用互指配对，排除含 `CH4` 或 `CHS` 的链，并阻止跨多条独立 Fc 链批量套用成对突变。[AbML 规则与验收](../docs/abml-grammar.md#二硫键校验和编辑) · [Fc 规则与验收](../docs/antibody-engineering-qa.md#fc-配对和工程编辑)
- [x] CH3 电荷对按参考背景残基拆成明确角色（EU356 的 G1m1 D356 与 nG1m1／IgG4 E356，EU409 的 IgG1 K409 与 IgG4 R409），`ART-Ig` 更名 `ART-S3`，配对按角色家族与正负号。上铰链 EU Cys220 提供 `C220S` 与 `H-upper-del` 两种处理，阻止孤立 CL C214 的操作；Library 中无轻链伙伴的 IgG1 链默认 `C220S`，CrossMab 按轻链同型选择恒定域。`S228P` 归入 Others。非野生型起点的预设套用改为阻断式确认，并由 `PRESET-NON-WT` 长期保留记录。[Fc 规则与验收](../docs/antibody-engineering-qa.md#fc-配对和工程编辑) · [Library 规则](../docs/antibody-engineering-qa.md#library-固定参考序列) · [预设标识符](../docs/abml-grammar.md#预设标识符)
- [x] Fc 突变目录覆盖 21 项审校和 23 项增补，保留双语技术资料与工作簿出处。交叉验证编辑器、FASTA 导入和 Batch 工程复核的亚类、组合、互补角色、EU435 互斥、IgG4 稳定性提示和 CH3 双删尾端证据。[双语原型](prototype/fc-preset-catalog.html) · [规则和验收](../docs/antibody-engineering-qa.md#fc-突变目录与编号证据)
- [x] 工作台精简。Info 只读参考与 IgV 摘要，Library 可替换选中 CL，Gallery 提供详情卡。紧凑侧栏、Notes 浮层、当前语言、AbML 版本及 Release 标签见[已确认双语原型](prototype/workbench-info-and-catalogs.html)及[验收规则](../docs/feature-map.md#inspector-参考依据)。

下文记录现行架构、前后端数据契约，以及结构域检测、切分、装配推理和残基编号的实现。

---

## 1. 总体架构与职责划分

系统采用**“后端权威计算 + 前端只读校验与交互渲染”**的分层架构：

```text
用户输入（逐链粘贴 / FASTA / 批量 CSV / 单域刷新）
        │
        ▼  POST /v1/annotate (format: fasta | csv | domain)
┌───────────────────────────────────────────────────────────────────┐
│ Python 序列注释服务 (apps/sequence_service/)                        │
│  1. HMMER hmmscan 全链扫描 → 域切分、边界/铰链/接头/拆分域/未知区   │
│  2. eu_numbering.py        → 恒定域 & 铰链 EU 编号、REM 切换、预设  │
│  3. recognize.py           → Fab / CrossMab / scFv / Fc 配对推理   │
│  4. variable_numbering.py  → ANARCI 子进程生成 Kabat、IMGT 编号与 IgV V/J 指派    │
│  5. domain_annotations.py  → 绑定 domain_id + aseq_sha256 与依赖    │
└───────────────────────────────────────────────────────────────────┘
        │
        ▼  返回 AbML 蓝图 + 结构化 JSON（domain_annotations / structure_annotations / pending）
┌───────────────────────────────────────────────────────────────────┐
│ 浏览器前端 & 核心包 (apps/web/ + packages/core/)                    │
│  1. 解析、校验、排版并渲染 AbML 为交互式 SVG / PNG / PDF            │
│  2. bindDomainAnnotations() 校对 domain_id、ASEQ 指纹与上下文依赖   │
│  3. 展示编号、工程审查提示；ASEQ 改动后标为 stale 并支持单域刷新     │
│  4. 导出两档产物：便携纯 AbML 与可离线恢复的 v1 会话 JSON             │
└───────────────────────────────────────────────────────────────────┘
```

### 1.1 后端负责什么（`apps/sequence_service/`）

| 模块 | 文件 | 核心职责 |
|---|---|---|
| **HTTP API 与并发控制** | [`api.py`](../apps/sequence_service/api.py) | 提供 `GET /healthz` 就绪检查与 `POST /v1/annotate`（支持全链 `fasta`/`csv` 与单域刷新 `domain`）；每个进程为全链扫描和单域刷新各设两个独立并发槽。服务限制请求体 ≤ 2,004,096 字节，并拒绝含退役 TCR 域的模型库。 |
| **结构域识别与装配推理** | [`recognize.py`](../apps/sequence_service/recognize.py) | 调用 `hmmscan` 扫全链，完成重叠消歧、边界微调、铰链/接头/未知区/拆分域识别、Fab/CrossMab/Fc/共轻链/scFv 配对推理、特异性分组与最终 AbML 生成。 |
| **恒定域与铰链 EU 编号** | [`eu_numbering.py`](../apps/sequence_service/eu_numbering.py) | 将高置信恒定域与已识别铰链比对到固定 UniProt 参考，输出 EU 坐标、替换、内部缺失、IgG1(REM)（`Y14737`）参考切换及 Fc/铰链工程预设签名。 |
| **可变域 Kabat / IMGT 编号** | [`variable_numbering.py`](../apps/sequence_service/variable_numbering.py) | 在独立 POSIX 子进程中调用固定版本 ANARCI，为最终 `VH`/`VL`/`VHH` 的 `ASEQ` 生成 Kabat 与 IMGT 编号及插入码。 |
| **域级证据绑定与单域刷新** | [`domain_annotations.py`](../apps/sequence_service/domain_annotations.py) | 计算标准化 `ASEQ` 的 SHA-256 指纹，把 EU 与可变域编号绑定到最终 AbML 的 `domain_id`，记录跨域上下文依赖，并处理编辑器的单域重注请求。 |
| **CrossMab 边界与链间键** | [`crossmab.py`](../apps/sequence_service/crossmab.py)、[`disulfides.py`](../apps/sequence_service/disulfides.py) | 在已解析的域拓扑和局部参考坐标上判断上铰链归属、经典键和候选键。不按药物名或整链指纹匹配。 |
| **可复现模型库构建** | [`fetch_reference_profiles.py`](../apps/sequence_service/acceptance/fetch_reference_profiles.py)<br>[`build_reference_profiles.py`](../apps/sequence_service/acceptance/build_reference_profiles.py) | 从钉死 SHA-256 的 ANARCI wheel、UniProt JSON、RCSB FASTA 本地构建并压制 `reference.hmm`、`profiles.json`、`eu-references.json` 与 `model-manifest.json`。 |

### 1.2 前端与核心包负责什么（`apps/web/` + `packages/core/`）

- **AbML 解析、校验、编辑与渲染**（`packages/core/src/abml-*.ts`）：解析 AbML 1.3 语法、拦截退役 TCR 域、确定性布局与 SVG/PNG/PDF 渲染、画布拖拽固定与撤销/重做历史。
- **后端证据的只读消费与失效校验**（[`domain-annotations.ts`](../packages/core/src/domain-annotations.ts)、[`chain-sequences.ts`](../packages/core/src/chain-sequences.ts)）：
  - **前端不承担残基重新编号**（移除了浏览器端本地 EU 生成和手工可变域编号写入路径）；
  - 通过 `bindDomainAnnotations()` 校对 `domain_id`、`domain_type`、`aseq_sha256`、逐残基一致性和 EU 上下文依赖，将每个域的状态判定为 `valid`、`stale`、`unavailable` 或 `not-annotated`；
  - 仅在 `ASEQ` 有效且编号通过校验时展示 EU/Kabat/IMGT 坐标及依赖位点的工程审查结论；上游插入残基时，前端仅动态重算当前展示用的物理链位置，不令下游未改域的编号失效。
- **编号隔离与 SVG 一致性。** 读取注释列表时隔离损坏域。重复 ID 的记录全部隔离，依赖这些记录的证据失效。导入预览用中英文列出损坏域 ID、冲突 ID 或无有效 ID 的记录位置，结构和独立编号仍可载入。项目恢复与批量诊断沿用序列导入的语言设置，批量警告写入结果 CSV。画布、工程审查与导出共用当前 AbML 的已校验映射，原始记录保留作恢复和复验。Cλ 的 Kabat 校验共用 IGLC1/2/3/7 参考表。[注释回归](../packages/core/src/variable-numbering.test.ts) · [真实服务与浏览器验收](../scripts/verify-editor-import-browser.mjs)
- **模板和价态。** 手工或旧 AbML 的 IgA、IgM、IgE 域标签仍阻止 IgG 参考投影，Editor 提供双语提醒和一次可撤销清除。拆分域仅在片段完整时贡献价态。N297 图元、图形空间和审查共用同一位点规则，CDC 替换按已确认的参考和观测残基判断。[工程规则与对照](../docs/antibody-engineering-qa.md) · [拆分语法](../docs/abml-grammar.md)
- **工程审查与序列导出**（`engineering-review.ts`、`dsfv-review.ts`、`fc-sequence.ts`、`chain-sequence-pdf.ts`）：基于有效后端编号与显式元数据生成 RF、Protein L、dsFv 和 Fc 工程提示，支持逐链 FASTA 和带配色的序列 PDF 导出。
- **Library 离线构型。** 内置 42 个参考序列构型，分为常规、1+1、2+1、1+1+1、2+2 和元件六组。24 张卡按构型与取向分组，卡内选择完整亚类模板。可变区采用 X 掩码框架。默认 IgG1、卡片及加载项目共用真实 `/v1/annotate` 生成的快照。CI 用默认 HMMER 和 ANARCI 逐项复算。IgG 卡只提供 IgG1 与 IgG4 (S228P)，导入时仍可识别 IgG1(REM)，按整链证据锁定；Fc 预设沿用已绑定的 EU 坐标。后端可为同属 IgG1 或同属 IgG4 的两条 F(ab′)₂ 重链标注两条 H–H 键，条件是两臂各有独立 Fab 配对，且两链均具备 EU Cys226 和 Cys229。混合亚类或缺关键 Cys 的构型进入复核。 [原型](prototype/library-redesign.html) · [规则、序列来源和验收](../docs/antibody-engineering-qa.md#library-固定参考序列)

- **固定模型验收。** CI 直接读取 Git 中的默认模型，服务测试和真实 Chromium 验收共用同一目录。默认模型缺失或整组用例跳过时门禁失败。覆盖 λ2/λ3 各 7 个域、损坏记录隔离、双语窄屏提示、会话恢复及批量导出。[本地质量门禁](../docs/development.md#ci-验收) · [浏览器导入验收](../scripts/verify-editor-import-browser.mjs) · [批量诊断回归](../apps/web/src/batch-worker.test.ts)

### 1.3 本地启动

**本机命令**

| 使用场景 | 命令 | 预期行为 |
|---|---|---|
| 首次安装 | `just setup` | 检查 HMMER，安装 Node 与 Python 项目依赖，直接使用 Git 参考库 |
| 日常使用 | `just start` / `just check` | 通过 `http://127.0.0.1:8274/` 使用网页与 API，检查首页和健康状态，无常驻 Vite |
| 开发联调 | `just dev` / `just dev-check` | Vite 5173 热更新，Uvicorn 8274 热重载，分别检查两个端口 |
| 独立调试 | `just web` / `just api` | 分开运行上述两个开发服务 |

两种模式共用 8274，切换前先停止当前模式。仅监听本机。Docker、局域网部署与多路径 SPA 回退不在本期范围内。

`just start` 在首页存在、构建标记与 HEAD 相同且前端和核心包构建输入无本地改动时复用。其余情况自动运行 `npm run build`。无 Git 或有源码修改时标记 dirty。构建失败则退出。

安装 Python 3.12，并让 `PATH` 找到 HMMER 3.4 的 `hmmscan`。在项目根目录运行 `sh scripts/setup-sequence-service.sh`，创建或更新 `.venv`、安装固定依赖并验证 Kabat 和 IMGT。如果已有 `.venv` 使用其他 Python 版本，请先移到备份位置。CI 使用同一初始化脚本。

`just setup` 安装依赖，`just dev` 通过 just 的 `[parallel]` 并行启动前后端，Ctrl+C 同时停止，按需运行 `just dev-check` 检查就绪状态。序列服务自行定位仓库内的默认库，可用 `MULTIAB_MODEL_DIR` 指定自定义库。以下单文件环境变量优先于目录设置。

```bash
model_dir=reference/default
export MULTIAB_HMM_DATABASE="$model_dir/reference.hmm"
export MULTIAB_HMM_PROFILES="$model_dir/profiles.json"
export MULTIAB_EU_REFERENCE="$model_dir/eu-references.json"
```

让启动环境的 `PATH` 优先找到 HMMER 3.4 的 `hmmscan`。`.claude/launch.json` 中的 `multiab-sequence-api` 统一通过该 `PATH` 为结构域识别和 ANARCI 选择 `hmmscan`，并在 `127.0.0.1:8274` 启动服务。`MULTIAB_HMMSCAN` 可显式指定两个管线共用的程序。`GET /healthz` 检查结构域模型、索引、固定 ANARCI 版本及其模型摘要和索引，以及 HMMER 3.4。

本机网页默认通过同源 `/v1/annotate` 注释，开发时由 Vite 转发。其他站点默认指向 `http://localhost:8274/v1/annotate`。Editor 和 Batch 优先使用已保存的合法 Sequence service URL。

---

## 2. 前后端信息传递与数据契约

前后端通过统一入口 `POST /v1/annotate` 通信，按请求体的 `format` 字段区分为**全链导入**和**单域刷新**两条路径（[`api.py`](../apps/sequence_service/api.py#L270-L285)、[`sequence-request.ts`](../apps/web/src/sequence-request.ts#L100-L162)）。

### 2.1 AbML 与 JSON 的职责边界

| 载体 | 定位 | 承载内容 | 不承载内容 |
|---|---|---|---|
| **AbML** | 可编辑、可复制、可跨工具交换的纯结构分子蓝图 | 链拓扑（`-` / `|`）、域类型与 ID、拆分域（`'1`/`'2`）、`[LENGTH:...]`、配对引用（`1:6`）、分组（`.a`/`.b`）、预设与修饰符（如 `LALA`/`KIH-knob`/`S228P`）、标准注释 | 逐域 `ASEQ` 序列文本、逐残基编号大表、HMM 分数/E-value、竞争参考、待复核列表 |
| **JSON** | 机器消费的权威计算结果与证据账本 | `domain_sequences`（域 ID 到最终 `ASEQ` 的映射）、`domain_metadata`（按域索引的参考亚类、轻链类型、交界观察及预设所有权）、`domain_annotations`（每域的 EU / Kabat / IMGT 逐残基映射、指纹、依赖与不可用原因）、`chains`（域扫描坐标、置信度、profile、边界调整）、`pending`（待复核项）、`*_pair_candidates`、`structure_annotations`（参考二硫键） | — |

### 2.2 全链导入（`format: "fasta" | "csv"`）

- **前端请求**：`Editor → Start from sequences` 将逐链输入或上传的 FASTA 标准化（去空白、转大写、校验合法氨基酸字母 `ACDEFGHIKLMNPQRSTVWYBXZJUO`、链名分子内唯一、每链 ≤ 2,500 残基、每次 ≤ 128 链）后发送；`Batch` 按 `ID` 完整分组，以 `csv` 格式发送。每批最多 128 条链和 400,000 个序列化 CSV 字符。前端超时预算为 **105 秒**（对应后端 60 秒扫描 + 30 秒 ANARCI 编号预算）。
- **对称 Fc 组装**：全链注释预览中，对只有一个未配对 Fc 单元、一个未拆分 CH3 且缺少异源二聚化特征的候选，用户可将 `N` 条输入链复制为 `2N ≤ 128` 条具名记录并重新注释。带异源二聚化特征的单条 Fc 提示补充互补链。服务返回预期链数后才更新预览。导入弹窗支持英文和简体中文，语言偏好保存在本地。[功能规则与验收](../docs/feature-map.md#对称-fc-序列导入)
- **后端响应**：返回 `{ molecules: [...] }`，每个分子包含：
  - `id`、`abml`（纯结构拓扑）、`domain_sequences`（逐域 `ASEQ` 映射）、`pending`（待人工复核的识别说明）、`warnings`（含代码、说明和可选域 ID）、`specificity_note`
  - `chains`（逐链域坐标、置信度、HMM 命中信息）
  - `fab_pair_candidates`、`fc_pair_candidates`、`common_light_pair_candidates`
  - `domain_metadata`（按域 ID 索引的参考亚类、轻链类型、交界观察和预设标记归属）
  - `domain_annotations`（数组，按 `domain_id` 索引，包含 `eu`、`variable_numbering`、`unavailable` 和可选的 `classification_review`）
  - `structure_annotations`（可选）包含局部证据支持的 Fab 转移记录，以及 `disulfides` 中的逐残基链间二硫键。每个端点保留输入链坐标和最终 `ASEQ` 坐标。AbML 同时记录域配对及其二硫键数量，例如 `H(3:10){2}`。已解析、符合经典位点表且两端均为半胱氨酸的键可标记为 `canonical`，符合局部工程位点或 CrossMab 拓扑的候选键标记为 `predicted`。存在配对或位点歧义时写入 `pending`；纯序列输入不会被标记为有来源确认的 `annotated`。CH3 配对本身不产生二硫键。
- **Gallery**：预览和载入使用随应用发布的预注释快照。9 个条目均使用完整序列，含 CVL006 研究构建体。
- **前端保留**：[`sequence-request.ts`](../apps/web/src/sequence-request.ts#L122-L130) 经 `readDomainAnnotations()` 和 `readStructureAnnotations()` 校验后，将结构和编号证据一并写入快照及历史。无效附加证据呈现为导入警告，拓扑仍可载入。缺少有效结构或编号证据的导入不锁定 Fc 参考选择。

### 2.3 单域刷新（`format: "domain"`）

当用户修改了某个域的 `ASEQ`（或打开缺少编号的旧项目）并点击 **Annotate domain / Re-annotate** 时：

1. **请求构造**（[`domain-annotations.ts`](../packages/core/src/domain-annotations.ts#L180-L201)）：
   - 发送 `{ format: "domain", domain_id, domain_type, aseq, context? }`。
   - 对可变域（`VH`/`VL`/`VHH`）或拆分域，只发目标域本身；
   - 对恒定域与铰链（`CH1`/`H`/`CH2`/`CH3`），自动附带物理链上**连续且未拆分且均有 `ASEQ` 的相邻域**作为 `context.domains`（不猜测缺失序列），以便后端完成铰链对齐与 CH2/CH3/CH1 联动的 REM 判定。
2. **后端处理**（[`api.py`](../apps/sequence_service/api.py#L243-L266)）：
   - 可变域直接调用 `number_variable_domains()`；
   - 恒定域/铰链将 `context.domains` 拼接为临时链，复用与全链导入完全相同的 `hmmscan` + `annotate()` 管线，再由 `refresh_eu()` 核对目标区间与依赖后返回 `{ domain_annotation }`；
   - 对不支持编号的域类型或缺少链上下文的铰链，返回带具体原因的 `unavailable`。
3. **前端请求调度与写回校验**（[`sequence-request.ts`](../apps/web/src/sequence-request.ts#L143-L162)、[`editor-state.ts`](../apps/web/src/editor-state.ts#L93-L106)）：
   - 全局两路队列统一调度单域请求。遇到 `503` 按 `Retry-After` 或 1、2 秒退避重试两次。排队和退避均可取消。
   - 收到响应后，前端先核对 `domain_id`、`domain_type`、响应中的 `aseq_sha256` 及每个 `dependency` 的指纹与本次请求一致；
   - 写回历史前，再次调用 `matchesNumberingTarget()` 确认当前画布仍处于有效文本状态且目标域与上下文未被用户继续改动、撤销或切换项目，防止迟到响应覆盖最新编辑。

### 2.4 跨语言指纹、依赖校验与两档导出

- **统一指纹规则**（[`domain_annotations.py`](../apps/sequence_service/domain_annotations.py#L19-L28)、[`domain-annotations.ts`](../packages/core/src/domain-annotations.ts#L124-L137)）：去除 ASCII 空白（`\t\n\v\f\r `）→ 校验合法氨基酸字符并转大写（保留模糊残基原字母）→ 计算 UTF-8/ASCII 字节的小写十六进制 SHA-256。
- **域级依赖失效**：若某域的 EU 编号依赖其他域（例如 REM 判定依赖相邻 `CH2`/`CH3`/`CH1`），`eu.dependencies` 记录相关域的 `{ domain_id, aseq_sha256 }`。只要任一依赖域被修改、删除或移出同一条链，对应 EU 映射即变为 `stale`，而其他独立证据继续有效；删除域时会通过 `retainDomainAnnotations()` 标记 `missing_dependency: true`，防止后续 ID 复用时误复活旧证据。
- **两档导出**：
  - **复制 / 导出纯 AbML**（[`abml-serializer.ts`](../packages/core/src/abml-serializer.ts#L45-L55) 的 `serializePortableAbml()`）：剥离所有 `@MultiAb:` 私有注释、所有权标记与内联序列，输出兼容 `abYdraw` 的标准纯结构文本 AbML。
  - **导出会话 JSON（v1）**（[字段与恢复规则](../docs/abml-grammar.md#会话-json)）。会话保存标准 AbML、域序列、结构注释、逐域编号、名称、固定位置、特异性显示和溯源。顶栏和文件拖放共用校验与恢复。

---

## 3. 后端如何检测和切分结构域（Domain）

### 3.1 模型库构建与覆盖档位

- [x] Git 托管[默认参考库](../reference/default/README.md)，含 20 个模型、四个 HMMER 索引、映射表和来源摘要。克隆或拉取后直接可用。自建库放在 `reference/` 的其他目录，继续由 Git 忽略。维护者通过[固定来源构建工具](../apps/sequence_service/acceptance/fetch_reference_profiles.py)生成候选库，再跑[模型验收](../apps/sequence_service/test_api.py)。覆盖档位不决定工程权限。

| 覆盖档（`--coverage`） | 包含的模型 |
|---|---|
| **`default`（默认）** | **可变域**：ANARCI `2026.2.13.2` `ALL.hmm` 中的 `human_H`（VH）、`human_K`（VL）、`human_L`（VL）<br>**恒定域**：IgG1（`P01857` CH1–CH3）、IgG2（`P01859` CH1–CH3）、IgG3（`P01860` CH1–CH3）、IgG4（`P01861` CH1–CH3）、κ CL（`P01834`）、λ1 CL（`P0CG04`）、λ2 CL（`P0DOY2`）、λ3 CL（`P0DOY3`）、λ7 CL（`A0M8Q6`） |
| **`original`** | 历史基准档：仅含 κ CL，用于复现早期评测 |
| **`extended`** | 在基础库上增加 IgG2（`P01859`）、IgG3（`P01860`）、λ1（`P0CG04`）、IgM（`P01871` CH1–CH4） |
| **`broad`** | 在 `extended` 上增加 λ2（`P0DOY2`）、λ3（`P0DOY3`）及基于 3 条 RCSB 骆驼科结构（`1MEL_1`、`3K1K_2`、`4KRL_1`）用 `alpaca_H` 引导比对构建的 `rcsb_camelid_VHH` |

默认库的四条 λ 参考各自命中自身且零替换，真实轻链逐条核对参考归属。[Cλ 参考与回归](../docs/antibody-engineering-qa.md#cλ-参考与回归)

开发服务、测试和 CI 统一使用 `reference/default/`。自定义库按自身的 `profiles.json` 识别。包含已知 λ CL profile、但旧 EU 文件缺少相应 CL 参考时，服务核对 HMM 共识与固定参考摘要，验证后恢复编号。

> 若 `profiles.json` 仍含退役 TCR 域（`VA`/`CA`/`VB`/`CB`/`VG`/`CG`/`VD`/`CD`），`GET /healthz` 和 `POST /v1/annotate` 的全链导入（`fasta` / `csv`）会返回 `503`，并提示重建模型库。需扫描模型库的单域 EU 刷新遇到该配置错误时，返回 `200`，并在 `domain_annotation.unavailable` 中说明本地扫描失败。单域可变域刷新直接调用 ANARCI。

### 3.2 `hmmscan` 扫描、初筛与局部补扫

1. **全链初扫**（[`recognize.py`](../apps/sequence_service/recognize.py#L194-L235)）：把整批链写成临时 FASTA，调用 `hmmscan --cpu 1 --domtblout`，单次请求初扫与补扫共享 **60 秒**总预算。
2. **候选门槛与置信度**：
   - 普通候选初筛：`E-value ≤ 10⁻³` 且模型覆盖率 `coverage ≥ 55%`；
   - 高置信度（`high`）：`E-value ≤ 10⁻⁸` 且 `coverage ≥ 80%`（覆盖率指对齐长度占参考模型长度的比例）。
3. **拆分域局部补扫**：若某条链上存在 `0.25 ≤ coverage < 0.8` 且 `E-value ≤ 10⁻⁵` 的部分可变域命中跨越到高置信锚点域之外，程序会切出锚点间的侧翼序列再次调用 `hmmscan`，以捕获被插入片段劈开的拆分可变域第二段。

### 3.3 重叠消歧与整链分段

`hmmscan` 命中后，[`recognize.py`](../apps/sequence_service/recognize.py#L245-L937) 按以下顺序把整条链切分为完整、无缝的区段：

1. **贪心去重叠**：按 `score` 从高到低选择互不重叠的命中，再恢复 N→C 顺序；若不同域类型重叠且分差接近，采纳高分者并将竞争候选写入 `pending`。
2. **拆分域识别**：
   - 通用规则：同一可变域模型的两段部分命中覆盖互补位置，且中间夹有高置信其他域；
   - 参考规则：对已收录的 **MGD21**（`PDB 5NST entity 2` 前 250 aa，校验 `MGD21_MODULE_SHA256`），按公开结构标注输出 `'1` / `'2` 拆分 VH 并记录 `split_reference`。
   - 拆分域两段共用一个 `domain_id` 和拼接后的唯一 `ASEQ(id)`，各自用 `[LENGTH:...]` 记录物理段长。
3. **边界微调（`junction_adjustment`）**：
   - 高置信、非拆分的 VH、VL 和 VHH 可在链首、前导 `X` 或接头后恢复 HMM 包络支持的 1–3 个 N 端残基，受模型起点与上游域终点约束。优先保留精确标准接头及参考支持的 CH1 上铰链、CH3 尾段，记录原始坐标和边界依据。紧邻可变域的 15–30 aa 前导若以 M 起始、前体疏水核心和末端小残基符合保守判据，则保留为带信号肽候选标记的 `X`，并允许共轻链及独立 Fv 配对。[规则和测试](../docs/antibody-engineering-qa.md#可变域-n-端与接头边界)
   - 高置信可变域与恒定域之间若差 1–2 个残基，查看 HMM 包络及已知 FR4 / 恒定域首端参考（如 κ VL–CL、Fab 交界），有支持才调整并保留原始比对坐标；已回收的恒定域残基随修正后的模型起点编号。若观察到已知 Fab 交界 `S` 插入/替换，写入 `junction_observation` 与 `@MultiAb:junction=observed:v1:...`。
4. **间隙归类（`H`、`L`、`X`）**：
   - **铰链（`H`）**：识别 `CH1`/`CL` 与 `CH2` 之间、`VHH` 之后、`CH1` 后链末端（≥7 aa 前缀）、受体–Fc 中相邻 CH2/CH3 之前、或紧跟 Gly/Ser 接头之后的已知 IgG 铰链（标为 `tentative`）；
   - **接头（`L`）**：符合长度、富 Gly/Ser 组成及上下文条件的内部区段（标为 `tentative`）；
   - **CrossMab 短接头**。对唯一互补的 `VH–CL` / `VL–CH1` 交叉臂，或整链高置信命中恰为 `VL–CH1` 的短链，以 κ / λ FR4 末端和 IgG CH1 首端参考确定边界。符合规则的 1–2 aa Gly/Ser 单列为 `L`，并写入 `@MultiAb:junction=observed:v2:...`。插入时 CH1 编号从 EU 118 起，替换 A118 时从 EU 119 起。Faricimab 的接头为 109–110 位 `SS`，Cibisatamab 的接头为 110–111 位 `SS`。仅有 `SSASTKGPS…` 片段时，开头两位保留为 `X`。[规则和回归索引](../docs/antibody-engineering-qa.md#faricimab-逐链对照)
   - **未知区段（`X`）**：证据不足则保留为 `X`，保留原始序列，有弱命中时附 `candidate` 供复核；
   - **CH3 末端延伸（`terminal_extension`）**：最后一个高置信 `CH3` 若含 `SLSLS` 锚点且至链尾匹配 `SLSLS[PL](GK?)?`，将短分泌型尾段并入该 `CH3` 的 `ASEQ` 并单独报告 `terminal_extension`。

### 3.4 亚类/轻链区分与链间装配推理

- **IgG1/2/3/4 与 κ/λ 区分**：由当前加载的 HMM profile 竞争打分（如 `P01857_CH*` vs `P01861_CH*`、`human_K` vs `human_L`、`P01834_CL` vs `P0CG04_CL`/`P0DOY2_CL`）；CH3 近似平局时可借紧邻高置信 CH2 消歧，同时保留 `alternate_reference` 告警。
- **配对推理**（宁缺毋滥，不按链名或顺序猜配对）：
  - **常规 Fab / CrossMab 交换 Fab**：跨链寻找唯一互补的 `VH–CH1` + `VL–CL` 或 `VH–CL` + `VL–CH1`；
  - **F(ab′)₂ 臂间二硫键（Phase 2）**：常规四链构型可带可靠识别的信号肽或整段匹配可选 GS 或 LE 加连续 6 至 10 个 H 的末端 X。在支持范围内，两臂亚型匹配、Fab 配对明确、两侧铰链 EU Cys226 和 Cys229 均可定位且端点无竞争时，标出两条预测的臂间键。CrossMab F(ab′)₂ 或含未知 X 的构型仅提示复核，不自动补臂间键。保留原序列、原链坐标和用户声明。
  - **链内 scFv**：同链 `VH–L–VL`（或反向）且两端高置信无竞争。优先保留另一物理链上的互补 Fab 模块所锚定的可变域；
  - **异源 Fc**：两条含相邻 `CH2–CH3` 的链在所有近似亚类参考下都支持唯一互补的 **KIH**（`T366W` ↔ `T366S/L368A/Y407V`）或 IgG1 **cFAE**（`F405L` ↔ `K409R`）角色；
  - **兼容 Fc**：全分子只有两套无竞争、相邻且高置信度的 `CH2–CH3` 模块，已知 CH3 亚型兼容且未发现冲突的异源角色时，生成双向非共价 `CH3:CH3`。铰链连接使用独立的局部证据。[推断回归](../apps/sequence_service/test_recognize.py)
  - **共轻链**：特定三链输入中，两条不同 VH 的常规重链搭配唯一高置信 `VL–CL` 轻链；
  - **CrossMab 结构推断**：从高置信 `VH–CL` 和 `VL–CH1` 域模块之间唯一的互补配对识别交叉臂。支持的 CH1 末端上铰链以 `upper_hinge` 表达，随 CH1 的 ASEQ 保存。残基级二硫键根据配对和局部坐标确定。链间配对有歧义时，仍可根据局部交界证据识别独立 `VL–CH1` 链的短接头。[配对歧义的回归测试](../apps/sequence_service/test_crossmab.py)

---

## 4. 后端如何给结构域编号（Numbering）

后端按域类型分两条管线独立生成残基编号，并最终统一收敛到 `molecules[].domain_annotations`（或单域刷新的 `domain_annotation`）。

### 4.1 恒定域与铰链：EU 编号（[`eu_numbering.py`](../apps/sequence_service/eu_numbering.py)）

适用域：`CH1`、`H`、`CH2`、`CH3`、`CL`（Cλ 使用 Kabat 坐标）（需配置 `MULTIAB_EU_REFERENCE` 指向与 `reference.hmm` 摘要一致的 `eu-references.json`）。

1. **截取参考片段**：对高置信 `CH1`/`CH2`/`CH3` 命中，按 `hmmscan` 给出的 `model_span` 切出对应 UniProt 参考子串；铰链 `H` 则按铰链识别阶段建立的偏移与 `HINGE_POSITIONS`（IgG1/2/4）对齐。
2. **全最优路径无歧义比对（`alignment_evidence`）**：
   - 使用 Needleman-Wunsch 全局比对（匹配 +3、错配 -2、空位 -4），并回溯**所有**最优路径；
   - 仅当某残基在所有最优路径中映射到**唯一**参考位点时才赋予 EU 编号，歧义位点与插入位点记入 `unnumbered`；
   - 要求一致性 ≥ 75%、与参考段长度差 ≤ 16；仅当内部缺失两端均有锚定且所有最优路径一致时才写入 `deletions`。
   - **Phase 2 局部编号约定（#22）**。保持全局评分和上述通用规则不变。在 EU 编号层对已知基序做确定性后处理。IgG4 下铰链 EU 232–239 的 PEFLGGPS 匹配 PEFLGPS 或其 234/235 位标准氨基酸取代形式时，统一记为 `G236del`（ΔG236），保留现有 IgG1 与 IgG1(REM) 约定。注明缺口位置依据编号约定选定。
   - **CH3 末端 EU 444–447（#22）**。确认 CH3 末端范围后，优先锚定存在的末尾 K447。同分且仅有取代位置歧义时优先落在 446，例如参考 GK 对应 CK 记为 G446C、K447 保留。无法唯一定位的插入或缺失保留原序列及可确定的编号，歧义处标注 `ambiguous` 并提示人工复核。全链与单域刷新共用规则。
3. **EU 坐标换算**：按 `EU_MODULES` 映射起始位点（`CH1` 从 118 起；`P01857`/`P01860` 为 CH2=232、CH3=342；`P01859` IgG2 为 CH2=231 且跳过 G236、CH3=342；`P01861` IgG4 为 CH2=232、CH3=341）。
4. **链级 IgG1 同种异型消歧**：
   - 核对相邻高置信 `P01857` CH2/CH3、至少 80% 的 CH3 覆盖及区分位点。与参考一致的 CH1 R214 支持 `Y14737`。CH1 K214 或缺少 CH1 而仍有充分区分证据时，按已知或共享的 nG1m1 背景编号 CH3，保留 E356K 等实际改变。编号依赖以域指纹记录。
5. **工程预设签名匹配（`preset_comments`）**：
   - IHH-AAA、QL 和 LPLIL 要求同链上 CH2 紧接 CH3，且两域各自的有效编号符合完整签名。IgG4-PE、IgG4-PAA 和 SPLE-PG 依赖同链 IgG4 铰链及紧邻 CH2。优先标注完整超集签名，兼顾其它独立预设；对 CH3 尾部需要已定位的锚点来识别 K447del 或 GKdel。对歧义参考，只保留在候选参考间一致的结构角色证据。[规则与验收](../docs/antibody-engineering-qa.md#fc-突变目录与编号证据)
6. **绑定到最终 `ASEQ`（[`domain_annotations.py`](../apps/sequence_service/domain_annotations.py#L70-L106)）**：
   - `bind_eu()` 将原始 `chain_position` 投影为 1-based `domain_position`，逐残基校验与最终 `ASEQ` 完全匹配，附上 `aseq_sha256`、`source: "MultiAb HMMER"`、`source_version: "1"` 与 `dependencies`。

### 4.2 可变域：Kabat 与 IMGT 编号（[`variable_numbering.py`](../apps/sequence_service/variable_numbering.py)）

适用域：最终 AbML 中的 `VH`、`VL`、`VHH`（使用各域的最终 `ASEQ`，拆分域使用拼接后的完整 `ASEQ`）。

1. **严格锁定的隔离运行环境**：
   - 必须在 POSIX 环境下运行，通过 `subprocess.Popen(..., start_new_session=True)` 启动独立子进程执行编号，超时预算 **30 秒**；超时时用 `os.killpg(..., SIGKILL)` 整组清理子进程及其派生的 `hmmscan`，并保留此前已写入 `output.jsonl` 的已完成域结果。
   - 子进程启动时严格校验三项版本与完整性：`anarci == 2026.2.13.2`、`ALL.hmm` SHA-256 匹配固定值且压制索引完整，同时确认 `MULTIAB_HMMSCAN` 或 `PATH` 选择的程序为 HMMER 3.4。失败时记录有限长度 stderr，变量编号不可用时保留已完成结果。
2. **去重、分批与二分容错**：
   - 同一批请求中相同的 `(domain_type, aseq)` 先去重再编号；每批最多 **24** 条，强制 `HMMER_NCPU=1`。
   - 若整批解析出现异常，通过递归二分（`_batch_results`）隔离异常序列，确保单条失败不吞掉同批其他域的结果。子进程为最终失败项记录异常类型和调用位置，日志中的回溯使用固定错误信息。[隔离与日志测试](../apps/sequence_service/test_api.py)
3. **双体系编号与逐残基强校验**：
   - 调用 ANARCI 的 `run_hmmer()` → `check_for_j(..., 'imgt')` → 分别以 `kabat` 和 `imgt` 执行 `number_sequences_from_alignment()`；
   - 要求仅命中 **1** 个可变域且链型匹配（`VL` 仅允许 `K`/`L`，`VH`/`VHH` 仅允许 `H`）；
   - `_numbering_map()` 强制校验编号覆盖子串与提交 `ASEQ` 逐残基一致、编号+插入码（如 `100A`、`112B`）全局唯一，最终输出带 `domain_position`、`position`、`insertion`、`observed`、`unnumbered`、`aseq_sha256`、`source: "ANARCI"` 和 `source_version: "2026.2.13.2"` 的结果。
   - 若某方案不可用，在 `unavailable` 中返回明确原因，不影响同域另一方案或其他域的结果。

---

## 5. 前端如何绑定、校验与展示编号

1. **绑定与四态判定**（[`domain-annotations.ts`](../packages/core/src/domain-annotations.ts#L203-L237)）：
   - `bindDomainAnnotations(molecule, records)` 在浏览器中通过 Web Crypto（SHA-256）计算相关 `ASEQ` 域的指纹。每份映射分别校验域 ID、域类型、序列指纹、残基坐标、观察值和未编号残基数。EU 映射还要求依赖域与目标域在同一条链上，且依赖域的指纹匹配。
     - **`valid`**：至少一份映射通过校验，且已有映射均未过期。可变域只有 Kabat 或 IMGT 其中一种可用时，域仍可为 `valid`。
     - **`stale`**：任一已有映射未通过校验，例如用户改动了 `ASEQ` 或删改了依赖域。前端保留旧证据供追溯，撤下过期映射的编号与依赖其位点的审查结论，仍可使用同域通过校验的其他映射。
     - **`unavailable`**：有后端记录，但没有可用或过期的映射。例如后端报告运行受限。
     - **`not-annotated`**：尚无后端编号记录（如手工新建域或旧纯文本 AbML）。
2. **历史手工 NOTE 兼容**（[`chain-sequences.ts`](../packages/core/src/chain-sequences.ts#L105-L107)）：
   - 若旧文件里仍残留 `@MultiAb:variableNumbering=` 手工注释，前端不再将其作为有效服务端证据使用，而是给出明确提示，引导用户通过后端刷新升级为可验证编号。
3. **不触发重注的纯编辑操作**：
   - 调整画布布局/固定位置、增删配对线、修改普通文本注释不会改变 `ASEQ` 指纹，编号与证据完整保留，**零网络请求**。

## 6. 审计回归与导出

- **可变域 N 端边界。** 默认本地模型在七套基准上逐链核对 235 条链。贝林妥欧单抗的精确区间从 5/7 提升到 7/7，Nebratamig 融合重链从 10/17 提升到 14/17。全部链的域顺序与配对结果一致。[基准记录](../docs/stage-5-patent-benchmark.md#可变域-n-端与标准接头边界回归)
- **语法和图形。** 拆分域按实际位置绑定残基证据。二硫键偏移采用每段的法向量，相邻线段在拐点斜接。SVG 最终视口纳入曲线、多键路径和标签。共轻链价态按互配 VH/VL 的特异性交集统计。[AbML 语法](../docs/abml-grammar.md) · [几何和模板测试](../packages/core/src/abml-render.test.ts)
- **工程审查。** 审查使用已绑定的编号、链结构和证据依赖，提示 Fc 效应、Protein A、FcRn 及铰链和 CrossMab 设计风险。[规则和测试索引](../docs/antibody-engineering-qa.md)
- **批量和导出。** 批量表支持在含 AbML 和序列列的表中切换映射，编辑行后更新诊断并清除过期的导入说明。逐链 PDF 和批量 PDF 共用 Unicode 字体，逐链 Unique 视图保留物理链编号与边界差异。Chromium CLI 为内容加载、渲染评估和打印各提供 120 秒预算。[批量数据测试](../apps/web/src/batch-worker.test.ts) · [逐链 PDF 验收](../scripts/verify-chain-downloads.mjs)
- **逐链序列 PDF。** 全长与逐域序列以浅琥珀底色标出当前 IMGT 或 Kabat 体系的 CDR，以分类色粗体标出突变。域后列出预设、观测替换、删除和交界编辑，合并重复删除。Unique 组的域结构一致时将不同突变清单按物理链编号展示。链与域只显示影响序列解读的信息。工程审查与完整诊断见 Editor、Batch 界面和 Results CSV。[序列 PDF 单测](../apps/web/src/chain-sequence-pdf.test.ts) · [逐链下载验收](../scripts/verify-chain-downloads.mjs)
- **历史修复回归。** 已逐一核对历史修复提交，确认每项修复都有对应测试。此前只有 CLI 参数与列名报错、等值 pins 不新增撤销步骤、Latin-1 文本不下载 Unicode 字体、批量 PDF 跨行 ID 共用图形缓存这几项缺少测试，现已补齐。Chromium 启动、清理和请求超时由 CI 真实浏览器验收间接覆盖。[CLI 测试](../bin/multiab.test.ts) · [撤销历史](../apps/web/src/editor-state.test.ts) · [PDF 字体](../apps/web/src/pdf-fonts.test.ts) · [PDF 缓存](../apps/web/src/batch-pdf.test.ts)
- **静态检查和验收。** 仓库可直接运行固定版本的 `ruff check .`。浏览器验收同时启动参考模型服务和模拟服务。模拟服务创建自己的临时 HMM 与索引，清空继承的 EU 参考路径，避免把参考模型的 EU 文件与模拟 HMM 混用。[验收工作流](../.github/workflows/vibe-engine.yml) · [模拟服务](../apps/sequence_service/mock_acceptance.py)

## 生物学准确性、AbML 往返与编辑提示（Phase 2 前基线）

- 评审规则、后端识别、批量导出与前端确认均按“只提示、不拦截”实现，规则与测试索引见 [antibody-engineering-qa.md](../docs/antibody-engineering-qa.md)。
- 原型：`.specs/prototype/guardrail-dialogs-and-warnings.html`。

## 文档站（VitePress + GitHub Pages）

- 依据前后端、核心库与 CLI 代码完成全量重构：移除早期阶段验收与开发过程文档（`stage-1~5`），将 `feature-map.md` 迁移至 `.specs/feature-map.md` 并同步更新 `engine.toml` 与测试引用；在 `docs/en/`（默认根路径 `/`）与 `docs/zh/`（`/zh/`）下建立 100% 镜像对称的 11 篇专题页（`index`、`quickstart`、`guide/*`、`abml/grammar`、`science/*`、`dev/*`），并在 `science/` 完整展开参考序列、编号四态绑定、工程规则与基准局限。
- 轻量动态与图形化体验：`docs/.vitepress/theme/custom.css` 提供纯 CSS 微动效（遵循 `prefers-reduced-motion`）；`AbmlPreview.vue` 与 `TopologyShowcase.vue` 通过 `IntersectionObserver` 视口懒渲染并仅导入 `abml-parser` + `abml-validation` + `abml-svg`（绕开 4.4MB 快照文件）；`ScienceDiagram.vue` 提供 6 张双语内联矢量图解（AbML 语法解剖、IgG1/IgG4/Cκ/Cλ 二硫键端点对照、SHA-256 四态绑定、VH/VHH 决策树、CrossMab 上铰链转移边界、单端口架构数据流）；`BenchmarkBars.vue` 展示基准指标卡；`scripts/capture-docs-screenshots.mjs` 复用 `bin/chromium.mjs` 自动生成 Hero SVG 与 3 张高分屏真实界面标注图（`AnnotatedShot.vue`）。
- 自动化校验：`packages/core/src/docs-abml.test.ts` 接入 `npm test`，检验中英文文档树 100% 对称、文档与图鉴中全部 AbML 示例零错误零警告渲染合法 SVG，以及 `docs/public/` 静态视觉资源完整性。
- 根目录提供 `just docs` / `just docs-build` / `just docs-preview`（以及 `npm run docs:*`）；`.github/workflows/deploy-docs.yml` 在 `main` 分支 `docs/**` 变更时自动构建并部署至 GitHub Pages。
## v0.2.0 后续前端布局收口

- Editor 的 AbML 源码区使用单一滚动容器，backdrop 与 textarea 共享网格尺寸，域定位通过滚动容器完成，选中态保持透明文字并仅显示背景和内描边。
- Collection 页头将主标题置于左侧主视觉位置，移除重复的会话导出按钮，空态操作按钮允许多行文案完整包裹。
- Collection 删除常驻 Advanced settings 服务地址入口，所有注释和重试请求统一读取 Editor 持久化的全局 `loadAnnotationEndpoint()`。
- 验证：`npm run typecheck`、`npm test`（1414 passed）、`npm run build` 与 `git diff --check` 已通过。浏览器验收因本地开发服务未运行而未完成。

## Collection 入口收敛

- Collection 空态移除页头快捷按钮、会话提示和重复入口卡片。
- Collection 保留顶部全局导航与会话导入导出，序列操作统一从 FASTA 与表格加载区开始。

## Editor 左侧面板渲染一致性

- Library 与 Gallery 内容现在直接由当前标签控制渲染，不再依赖额外的懒加载状态或重复的源码面板条件，避免标签可见但内容为空。

- 修复 Editor 左侧面板层级：Library 与 Gallery 已移出只对 Chains 生效的 `source-workspace` 隐藏容器，切换标签后会正常显示内容。

- Editor AbML 悬停高亮在短暂未命中 token（例如两行之间）时保持上一高亮，仅在离开源码区域时清除，避免移动闪烁。

## Editor 与 Assemble 入口收敛

- Editor 不再提供 `Save to Collection`，Collection 只通过正式的批次导入流程建立记录。
- Assemble 的 Formats 选择器隐藏 Building Blocks，Building Blocks 仍保留在 Editor Library 中用于向当前结构添加元件。
- Assemble Formats 卡片移除 `Copy AbML` 操作，避免格式选择界面承担源码导出职责。

## 会话操作菜单

- 顶部 Import session 与 Export session 合并为 Session 菜单，点击后显示导入和导出操作，并保持中英文文案同步。

## Library 筛选

- Editor → Library 与 Assemble → Library 共用 `LibraryFilterBar`、`libraryCards()`、`LibraryGroupHead` 与 `LibraryVariantSwitch`：一个构型一张卡，亚型在卡上切换；筛选只有搜索（按词、全部命中）＋ 结合域 / 特异性数两个带标签下拉框，默认任意，条件取交集。不设亚型筛选，以免滤掉无 Fc 的构型。Assemble 每张卡最多选一个版本，切换亚型时选中项原位替换。[已确认原型](prototype/library-filter-unify.html)
- 特异性数取 `formatSlotProfile().slots`，修正 Common-light KiH 曾被计为 3 的问题；有筛选时显示结果数与重置，无结果时两处同样提示并可重置。Assemble 不再有“仅显示兼容构型”复选框：与基准构型槽位签名不同的构型始终显示，置灰、禁止勾选并注明不匹配的槽位。
- Session 菜单支持操作后、外部点击和 Esc 自动收起。

## 导出时间戳、批量导出精简与 Collection 命名

- ZIP 条目时间：`storeZip` 按本地导出时刻写 DOS 时间与日期（中央目录随本地头同步），修复所有导出包内文件显示 1980-01-01；下载文件名改用本地日期。
- 批量导出只保留 **FASTA · unique chains**、**Sequence PDFs (ZIP)**、**Summary Excel (.xlsx)**；删除 Complete archive、FASTA 全部链、Batch summary PDF、Results CSV、AbML ZIP、PNG ZIP 及 `batch-pdf.ts`、worker 中无调用方的 CSV 导出。FASTA 跳过含未解析链片段的分子并提示数量。
- Summary Excel 用 write-excel-file 4.1.21（按需加载，约 55 KB），core `batchSummaryTable()` 定义 13 列，网页插入居中 Sketch 图；首行冻结，字符串不作公式。[已确认原型](prototype/collection-export-and-source.html)
- Collection：来源 Assemble / Parsed（Editor 仅旧会话），就绪筛选叫 Passed，移除表格复制 AbML（`abml-copy.tsx`），无展开批次时状态行显示批次与分子数。`Export ▾` 与 Session 菜单同样式。
- 浏览器验收顺带修复前几轮遗留的过时检查：Session 菜单中的 Export session、已删除的 Batch 服务地址输入框、已移除的 Editor「Save to Collection」流程；`verify-batch-browser.mjs` 全程通过。

## Editor / Collection 信息精简与下拉箭头统一

- Sequences 面板删除 “Sequence evidence”；工程审查只列警告级条目，计数为警告数，无警告时不显示。Sequences 与 Collection 均不再显示 “Engineering notes”，同时删除仅供其显示的 `BatchResult.information`；info 级审查（如 dsFv 成键核对、S228P、YTE）仍由 core 计算并写入 Batch 诊断。[已确认原型](prototype/editor-collection-cleanup-and-icons.html)
- 末端删除预设失败时写明缺失位点：`K447del` → EU K447，`GKdel` → EU G446/K447（CH3 末端），`H-upper-del` → EU E216–C220（铰链起始）；其他预设保留通用提示。中英文案经 `evidenceText` 翻译。
- Modification 各分组打开时均收起，用户的展开 / 收起在切换结构域后保持。已应用 Mod（含 dsFv）的链归属改为静态标签，删除 `onLocate` 跳转。
- Collection 行内 Rename / PDF 改为铅笔与下载图标按钮（保留 aria-label 与悬停提示），表头 Structure 改为 Sketch / 示意图。
- Session、Export、Mod 范围按钮、Collection 分组、Mod 分组与工程审查标题统一使用 `Icon expand`：下拉展开旋转 180°，折叠时旋转 −90°，遵循减少动态效果设置。

## Assemble 精简、Modification 防跳变、导出时间戳、轻量 Excel 与 (G4S)3 接头

- Assemble 删除底部 `Assembly preview` 区块及 `.ia-preview`、`iaPreview`。
- Modification 面板增删预设时用 `.inspector-body` 内行位置补偿 `scrollTop`，所有 `.focus()` 改 `preventScroll`；已应用卡片淡入，`.fc-chain-tag` 为浅灰胶囊。
- 导出文件名带本地 `-YYYY-MM-DD-HHmmss`（`localStamp`，无冒号）；Export session JSON 命名不变。
- `DiagramRenderOptions.sketch` 去掉全部文字、chain 标签、突变标注与 callout；`renderBatchRow` 默认 sketch，Collection 缩略图与 Excel 同为纯 Sketch；Excel 框 120×72 px，PNG 最长边约 240 px（`diagramPng(svg, maxSize)`）。
- Summary Excel 新增 `Modifications` 列：`listMoleculeModifications` 按条目名去重（KiH 的 knob/hole、dsFv 两个半胱氨酸各归并为一项），排序后 `, ` 拼接；不区分链与结构域。
- Library：Fc C 端融合（10 个模板）与 Tandem VHH（2 个）改为 15 aa (G4S)3，说明文案同步；CrossMab 2+1 与 DVD-Ig 保持 (G4S)2（10 aa），因此这些条目不再带 K447del 说明。快照已重新生成。

## 文档站 v0.2.0 全量对齐与双语截图扩展

- 按既定文档规格全量对齐 `v0.2.0`（`bfe058b`）实现：更新 `docs/{en,zh}/` 全部 12 组镜像页面、`README.md`、`docs/.vitepress/config.mts`、`BenchmarkBars.vue` 与 `ScienceDiagram.vue`；清除近 16 个提交累积的补丁式追加段落与用户指南中的单测文件名，统一中文界面术语（`构型库`、`参考抗体`、`编辑 / 组装 / 合集`、`会话`、`构型草图`），修正构型库条目数（42 条目 / 24 卡）、默认参考库（20 个 HMM profile）、修饰面板（6 个默认折叠分组 / 46 个 Fc 目录条目 + `dsFv` + `CrossMab`）、序列抽屉仅警告级工程审查、组装/合集精简导出（FASTA · 唯一链、序列 PDF ZIP、15 列汇总 Excel）与全局 v3 会话说明。
- 截图脚本 `scripts/capture-docs-screenshots.mjs` 扩展为自动生成 Hero SVG 及每语言 6 张高分屏实机标注图（共 12 张：`editor-overview`、`editor-library`、`modification-panel`、`sequence-drawer`、`assemble-workbench`、`batch-workbench`），均已完成目视核对与 pin 坐标同步。
- `packages/core/src/docs-abml.test.ts` 扩展防回归门禁，覆盖全部 12 张截图存在与引用、以及 `README.md` 与文档站中的过时数字（`34 / 34`、`23 模型`）、下线功能与不统一中文术语；`npm run typecheck`、`npm test`（1438 passed）、`npm run build`、`npm run docs:build` 与 `git diff --check` 全部通过。
