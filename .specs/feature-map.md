# 功能地图

先按[使用手册](user-guide.md)操作，再从本页查找对应的实现、限制和验收用例。[文档中心](README.md)


## 编辑、组装和合集

- [工作台原型](prototype/post-1598aae.html)对应编辑草稿、组装恢复、合集归档。见 [编辑指南](../docs/zh/guide/editor.md)、[批量指南](../docs/zh/guide/batch-and-cli.md) 与 `verify-editor-browser.mjs`、`verify-batch-browser.mjs`、`app-session.test.ts`。
- [配对与工程审查](../docs/zh/science/engineering-rules.md)对应 `engineering-review.ts`、`disulfides.py`、`recognize.py`，由 `engineering-review.test.ts`、`effector-conflicts.test.ts`、`test_crossmab.py`、`test_disulfides.py` 验证。

- 删除后 v3 会话往返见 `app-session.test.ts`。报告错误源码、序列隐藏和清单缓存见 `abml-batch.test.ts`。归档拒绝空选择、混合批次逐分子省略未解析序列见 `batch-export.test.ts` 和 `verify-batch-browser.mjs`。

- [确认原型](prototype/post-b345cda-ia-abml-vhh.html)与[合集指南](../docs/zh/guide/batch-and-cli.md)对应 `main.tsx`、`batch-design.tsx`、`batch.tsx`。槽位、互换与 v1–v3 会话见 `batch-design-state.test.ts`、`app-session.test.ts`。
- 纯构型导出、失败行清单与分页由 `abml.test.ts`、`batch-export.test.ts`、`verify-chain-downloads.mjs` 和 `verify-batch-browser.mjs` 验证。RF 联合提示见 `engineering-review.test.ts`。

## 科学审查与回归

- [601a43c 后续原型](prototype/post-601a43c.html)覆盖受保护臂、编号歧义、单侧 Cys、Fc 冲突和批量肘部。模型选择见 `variable_numbering.py`，链内及额外 Cys 见 `disulfides.py`。由 `test_api.py`、`test_disulfides.py` 和 `gallery.test.ts` 交叉核对。新增带链接目录项须同步题录。GitHub Actions 手动运行时执行联网核对。

- 在 Gallery 或 Library 打开分子，选择恒定域核对参考坐标，再查看工程审查。[编号与证据](../docs/zh/science/references-and-numbering.md)对应 `eu_numbering.py`、`domain-annotations.ts`、`inspector-reference.tsx`，由 `test_eu_numbering.py`、`editor-state.test.ts`、`inspector-reference.test.ts` 验证候选位置与会话往返。
- [工程规则](../docs/zh/science/engineering-rules.md)对应 `recognize.py`、`scfv_boundary.py`、`disulfides.py` 及同名 Python 测试。模板和轻链替换见 `abml-library.test.ts`、`crossmab.test.ts`、`batch-design.test.ts`。通过 `sh scripts/test-sequence-service.sh` 与 `npm test` 核验。
- 编辑与导入分别由 `fc-engineering.test.ts` 和 `engineering-review.test.ts` 覆盖。G1–G5 另查 `gallery.test.ts`、`fc-preset-rules.test.ts` 和 `test_disulfides.py`。G6 执行 `python3 scripts/verify-catalog-citations.py`，发版前加 `--online` 对照 NCBI，主张仍需人工阅读来源。

## 应用入口与核心包

- 使用者怎么到达：运行 `npm run dev`，在浏览器打开 Vite 输出的地址。
- 入口：`apps/web/src/main.tsx`、`packages/core/src/index.ts`
- 前置条件：使用 `.nvmrc` 指定的 Node 版本，运行 `npm ci`。
- 怎么运行：`npm test`、`npm run typecheck`、`npm run build`。
- 验证命令：`test`
- 什么结果算通过：Vitest 通过核心包公共入口读取 AbML 版本。两个工作区通过类型检查，Vite 生成 `apps/web/dist/index.html` 及其 JS 资源。
- 证据：命令输出和 `.engine/evidence/test.json`。

## 确定性渲染与工作台

- **Editor** 左侧的 **Chains** 列出链及结构域，可从每条链的标题复制整链。**Info** 提供域属性、靶点标注和 **Notes**。备注在悬停结构域时显示。**Modification** 管理 Fab、CrossMab、二硫键与 Fc 预设。**Help & Legend** 在居中弹窗内展示快捷键、结构域和连接图例及残基配色。画布工具栏包含分子名、适应画布、重置布局、特异性显示、复制图像和清空。底栏提供 **Sequences**、**Add domains**、状态和帮助入口，两个抽屉互斥。左右侧栏、AbML 输入区和序列抽屉可用鼠标或键盘调整。双击结构域可解除固定。会话 JSON 可保存并恢复手动布局。
- 验证命令：`test`、`fc-workflow`。浏览器检查 50%、100%、200% 下四方向拖拽、连续 L 命中、取消拖拽和一次撤销、负坐标会话 JSON 往返，以及桌面和窄屏的画板与底部面板。验收还检查四处分隔条拖动、键盘调整、刷新保留偏好和抽屉互斥。
- 什么结果算通过：42 个序列构型保持确定性渲染，Editor 域面板提供重链、轻链、单域和其他四组。拖入含退役语法的 AbML 会报告退役项，格式错误的会话 JSON 会报告对应字段。当前结构保留。两侧面板可分别折叠，清空后可恢复已固定位置和设计注释，复制保留序列，单键编辑保留原有普通配对，手工添加的声明键以实线绘制，保存重开后保留。Reset layout 图标清除固定域位置并适应画布，Undo 恢复原有固定点。Help 支持 Escape 关闭和焦点恢复，窄屏中英文快捷键与说明可换行。成对 Fc 糖链分别向外，计入结构图边界，配对线避开第三域。浏览器脚本检查 会话 JSON、复制图片和链序列 PDF，并检查通用 IgG 在切换与撤销亚型时仍不凭空新增键；显式启用参考 Fab 键的模板按亚型更新端点。普通 `NOTE` 只用于备注展示。域内预设标签、二硫键证据和 CrossMab 上铰链由传入的注释提供。工作台使用浅色单主题。[界面原型](../.specs/prototype/ui-polish-and-help-legend.html) · [工作台浏览器验收](../scripts/verify-editor-browser.mjs)

## Inspector 参考依据

- Info 只读显示 CH1、H、CH2、CH3 的参考亚类。摘要汇总参考值，缺失时可导入序列。域类型由选区标题显示，保留 VH/VHH 专项复核。只有来自 Library 且仍匹配模板的独立 CL 可切换 κ / λ，替换范围限选中域。
- VH、VL、VHH 显示 IgV 的 物种和去等位号的 V、J 基因，如 human IGKV1-16, IGKJ1。物种不同时分别标记，复核原因放在警示浮层。V 一致度低于 80% 时提示复核。其余情况在物种不一致时提示复核。拆分域、未注释及指派不可用各有空状态。清除选区回到分子摘要。
- [双语原型](../.specs/prototype/workbench-info-and-catalogs.html) · [科学规则和验证](antibody-engineering-qa.md#igv-基因型证据) · [Inspector 回归](../apps/web/src/inspector-reference.test.ts) · [浏览器选区回归](../scripts/verify-editor-browser.mjs)

## Library 固定参考序列

- **Editor → Library** 分为常规构型、1+1、2+1、1+1+1、2+2 和常用元件，共 42 个条目。按构型合为 24 张卡。分段按钮预览完整模板，点卡片加载当前版本。搜索亚类同步过滤预览和加载项。选中 IgG4 条目即可使用适用的 IgG4 预设，参考亚类按整链证据锁定。搜索按词匹配两种语言的分组名、构型名和亚型，所有词都需命中。搜索下方有**结合域 / 特异性数**两个下拉框，默认任意，与搜索取交集；亚型不做筛选，仅亚型不同的版本合为一张卡并在卡上切换，无 Fc 的构型始终保留。特异性数按构型的特异性槽位计数（Common-light KiH 为 2）。Assemble 的 Library 弹窗使用同一筛选栏、分组和卡片（不含常用元件，共 19 张卡）；复选框勾选卡上当前版本，每张卡最多选一个版本，切换亚型时选中项随之替换；与基准构型（已添加的首个构型，否则为首个勾选项）槽位签名不同的构型始终显示，但置灰、不可勾选并注明不匹配的槽位。[筛选回归](../apps/web/src/library-panel.test.ts) · [筛选原型](prototype/library-filter-unify.html)默认画布为有注释的 IgG1，并使用构型名称。点击 **Building Blocks / 常用元件** 将元件追加到画布，保留原布局、分子名和双方的特异性标记，并为追加的域重新编号，随之重映射序列、配对、二硫键及编号证据。空画布直接载入元件，无效 AbML 会提示修复。点击完整构型或从 Gallery 打开分子会替换整图并填入相应名称，均可通过通知中的 **Undo** 还原。[Library 原型](../.specs/prototype/workbench-info-and-catalogs.html) · [追加回归](../apps/web/src/editor-state.test.ts) · [浏览器验收](../scripts/verify-editor-browser.mjs)
- **IgG1 KiH CrossMab (2+1)** 使用五条链。两条重链、三条短链组成两个常规 Fab 和一个交叉 Fab。F(ab′)₂ 的两个重链位于内侧，短交界接头在同一 Fab 的两行之间绘制。原有 Fc 支架在追加独立元件时保持位置。[参考序列和布局规则](antibody-engineering-qa.md#library-固定参考序列)
- 打开带 IgA、IgM、IgE 域级元数据的会话 JSON 时，编辑器提供双语提醒和可撤销的清除操作。序列和其他备注保留。
- CI 的 `sequence-test` 使用真实默认模型逐条复算 Library 快照；`test` 核对 42 条构型的 FASTA、端点、编号及无重叠渲染，`fc-workflow` 检查加载、搜索、参考锁定、IgG4 预设和清除标签后恢复。 [界面原型](../.specs/prototype/workbench-info-and-catalogs.html) · [规则与测试](antibody-engineering-qa.md#library-固定参考序列)

## 工作区切换、通知与历史

- **Editor / Assemble / Collection** 共用顶部栏。切换期间 Editor 画布保留尺寸、视图位置和内容。支持减少动态效果系统设置。
- 顶栏 Undo、Redo 及快捷键恢复名称、AbML、注释和布局。回到早期状态后继续编辑会截断后续步骤。自动编号回填到对应快照，手动刷新编号单独记为一步。
- 通知显示在视口右下角。信息和成功通知 3.5 秒后消失，警告和错误 7 秒后消失。悬停或键盘聚焦暂停计时。支持手动关闭，适用的操作在通知中提供 Undo。
- [界面原型](../.specs/prototype/workbench-streamline-and-antigen.html) · [撤销与重做单测](../apps/web/src/editor-state.test.ts) · [双语键单测](../apps/web/src/sequence-import-language.test.ts) · [切换、通知与抽屉浏览器验收](../scripts/verify-batch-browser.mjs)

## AbML 文本往返与诊断

- 使用者怎么到达：从 `@multiab/core` 调用 `parseAbml`、`validateAbml`、`serializeAbml` 与 `summarizeAbml`。
- 入口：`packages/core/src/index.ts`
- 怎么运行：`npm test -- packages/core/src/abml.test.ts`。
- 验证命令：`test`
- 什么结果算通过：拆分域编号、多值二硫键、注释正文和序列字段在往返期间保留；重新编号同步更新伙伴与序列引用；错误诊断定位到原文，并在后续域恢复解析。`[ADC]` 和 `^` 在严格与兼容模式下均返回退役错误。`C` 绑定 ASEQ 属于错误；拓扑倒置、错配或多配对等返回告警，仍可保存。错配的 VH–VL 不计入有效价态。
- 证据：命令输出和 `.engine/evidence/test.json`。

## Standard、Mini 与纯拓扑复核

- **Editor → AbML** 使用 **Standard / Mini** 切换编辑与只读视图。复制按钮在输入框右上角。Valid / Error 表示语法状态，可展开诊断并跳到原文。含项目数据的 Mini 可从复制通知导出完整会话。[规则与验收](abml-grammar.md#standard-与-mini)
- **Inspector → Summary** 根据导入的纯拓扑文字区分有 `{n}` 的域级声明与未声明域间键。域级声明以金色实线绘制，Cys 位点由序列或残基证据支持。摘要提供序列导入并只读显示参考亚类。[浏览器与渲染验收](../scripts/verify-editor-browser.mjs) · [域键测试](../packages/core/src/abml-render.test.ts)
- **Sequences** 可选择域、编辑单域序列、复制去重链，以及导出 FASTA 和 PDF。从 Add domains 插入结构域，在画布选中后可按 Delete 删除。**All chains / Unique**、**IMGT / Kabat**、**Replace / Append** 及 **Editor / Assemble / Collection** 使用等宽滑动分段控件，并尊重减少动态效果。切换编号体系时，恒定域和接头沿用已缓存的投影。[序列浏览器验收](../scripts/verify-editor-browser.mjs)

## AbML 域级同步高亮

- 可编辑 AbML、只读 Mini、链大纲和画布按物理链顺序和链内域顺序对应。Linker 和同一个 ID 的不同拆分片段分别对应各自的画布节点。文本使用解析器记录的 UTF-16 起止偏移，Mini 重新编号后按自身文本重新定位。[双语原型](../.specs/prototype/abml-sync-highlight-and-template-warning.html) · [偏移与编号测试](../apps/web/src/abml-sync.test.ts)
- 悬停任意一个域时，三个位置同步亮起。光标在域内或恰好位于域末端时定位单域。拖选按选区与域文本的重叠范围高亮，可以跨链。点选画布或大纲会滚动已展开的 AbML 文本以露出对应域，焦点留在原控件。存在错误级诊断时暂停同步，修正后恢复。[Editor 浏览器验收](../scripts/verify-editor-browser.mjs)

## 分子名称与单分子导出

- 在 **Editor** 构型画布上方填写 **Molecular name / 分子名称**。名称可留空，最多 80 个 UTF-16 代码单元。保存时去掉首尾空白，将连续空白与控制字符折叠成空格。Enter 或失焦保存，Escape 取消本次输入。顶栏语言按钮在英文和简体中文间切换，默认英文。Editor、Batch 和导入预览使用同一偏好。语言和已保存的名称会在刷新后恢复。[界面原型](../.specs/prototype/workbench-streamline-and-antigen.html)
- 名称保存在项目快照，支持撤销和重做。编辑当前结构会保留名称。清空或载入纯 AbML 时清除名称。Library 构型与 Gallery 分子使用条目名称，打开带名称的会话 JSON 时恢复名称。Batch 行内改名和 Editor 的名称字段共用该行的历史。两处名称在返回 Batch 后同步，批量表、CSV、图片 ZIP 和两种 PDF 均使用最新名称。
- 复制的 PNG 和批量构型图 在构型上方显示名称，长标题自动换行。会话 JSON 的 `moleculeName` 保存完整名称，例如 `moleculeName: "候选分子 07"`。链序列 PDF 在首页构型上方显示名称，并将其写入 PDF 标题。
- 全链及唯一链 FASTA 在每条记录标题行末尾追加 ` molecule=名称`，例如 `>unique_1 copies=2 chains=1,3 TEMPLATE molecule=候选分子 07`。导出保留原有链 ID、拷贝数、模板标识和序列。命名后的图片和报告用名称生成文件名。Editor 的链序列文件带 `-chains` 后缀。文件名中的路径分隔符和系统保留字符用连字符替换，Windows 保留名加下划线前缀。空名称沿用原格式与默认文件名。
- 单元测试覆盖[项目快照及会话 JSON](../apps/web/src/editor-state.test.ts)、[构型标题](../packages/core/src/abml-render.test.ts)、[两种 FASTA](../packages/core/src/chain-sequences.test.ts)和[链序列 PDF 与安全文件名](../apps/web/src/chain-sequence-pdf.test.ts)。浏览器复核入口为 [Editor](../scripts/verify-editor-browser.mjs)、[链序列下载](../scripts/verify-chain-downloads.mjs)和[批量单行编辑](../scripts/verify-batch-browser.mjs)。

## 构型导出的备注与突变标签

- 画布的 **Copy diagram image** 使用已保存的结构域位置。顶栏 **Import session / Export session** 和画布拖放用于恢复 AbML、项目注释及固定位置。Batch 单行编辑也提供会话导入和导出，批量汇总 Excel 嵌入构型图。[会话字段及验收](abml-grammar.md#会话-json)
- Editor、复制 PNG、Gallery、Batch 与链序列 PDF 使用同一套 Fc 标签。逐域读取当前编辑及绑定编号证据，包括 H、CH2、CH3。只有模板声明的名称用斜体表示；已有 ASEQ 时不把缺少证据的备注当成已验证突变。单独的形状符号不产生突变记录。
- [构型渲染单测](../packages/core/src/abml-render.test.ts)核对分行、颜色与证据失效。[Chromium 下载验收](../scripts/verify-chain-downloads.mjs)核对剪贴板 PNG、会话 JSON 往返及链序列 PDF。

## 特异性靶点和导出

- 在 **Info → Specificity & Targets** 按特异性填写靶点名，或选中带特异性的可变域或 X 后在 **Domain** 编辑同一字段。Enter 或失焦提交，Escape 取消当前输入。提交将所有同代码的域更新为同一个 `[ANTI:名称]`，留空清除，单次撤销可恢复该组。输入的 `]` 和半角逗号会触发校验。
- 画布默认显示 `.a / .b`，切换后显示靶点名。缺少名称的域显示特异性代码，共享轻链可按组成代码推导显示名称。名称按 18 号字写在域内，放不下时完整写在域旁并用引线指向该域，不再截断或靠悬停读全。详见 [AbML 标注规则](abml-grammar.md#特异性抗原标注)。
- `specificityDisplay` 保存于 Editor 快照、会话 JSON 及 Batch 行会话。项目重开时恢复显示模式，缺少该字段时用代码模式。复制图像、Batch 缩略图和链序列 PDF 使用相同模式。[状态回归](../apps/web/src/editor-state.test.ts) · [Batch 和 PDF 图回归](../apps/web/src/batch-worker.test.ts) · [画布和 SVG 验收](../scripts/verify-editor-browser.mjs) · [中文 PDF 验收](../scripts/verify-chain-downloads.mjs)

## 批量预览及导出

- **Batch → Load a table** 支持 CSV、TSV 和 XLSX 的 AbML 列映射，以及 **ID、Chain、Sequence** 表。**Load FASTA files** 支持同时选择或拖入多个 `.fa`、`.faa`、`.fasta` 或 `.fas`。每个文件对应一个分子，每条记录对应一个物理链副本。名称取自文件名去掉扩展名，并使用 Editor 的名称规范。比较时归一化 Unicode 并忽略大小写。同一批文件重名会整批拒绝，Append 还会与列表中当前分子名称比较。默认 **Replace**，**Append** 保留已有行、名称、编号证据和独立历史。文件读取或整批注释失败时，原有结果可继续使用。[输入和 Worker 测试](../apps/web/src/batch-sequences.test.ts) · [导入原子性测试](../apps/web/src/batch-worker.test.ts)
- FASTA 卡片在 **Advanced settings** 下提供序列服务地址，离开字段时保存有效地址。**Auto-pair symmetric Fc** 默认开启。Worker 使用相同的[对称 Fc 判定](#对称-fc-序列导入)，只在首轮返回有效 AbML、链数与输入一致且判定为对称半分子时，为每条输入链复制一份并重注。已配对 Fc、异源二聚化特征或其它构型沿用首轮结果。复制后的 AbML 通过验证且链数准确翻倍，才把组装结果写入该行。关闭开关时沿用首轮结果。[重注、关闭开关及跳过用例](../apps/web/src/batch-sequences.test.ts)
- 点击分子名或构型缩略图可编辑任意行。行内铅笔图标支持列表内改名。Editor 和 Batch 共用同一会话内的行状态。通过顶部 **Batch** 或 **Back to Batch** 返回时自动刷新该行的缩略图和诊断。重开后可用 Undo 和 Redo 找回该行的编辑。快照保存名称、AbML 草稿和上一份有效结构、特异性显示模式、域固定位置及注释。无效草稿显示诊断。重新运行源表格或替换批次会创建新行。[行更新与结果导出测试](../apps/web/src/batch-worker.test.ts) · [跨行编辑浏览器验收](../scripts/verify-batch-browser.mjs)
- [工作台交互](prototype/scfab-and-workbench-polish.html) · Editor 以居中适配为 100%，F 重设基准。工具栏复制构型图，浮窗复制草图。Assemble 点击或拖入单个 CSV，Collection 导出方向键循环选择可用动作。
- [配对与链顺序](../docs/zh/guide/editor.md#配对与链顺序) · [图 1–9 和 KiH](prototype/format-layout-render.html)覆盖界面朝向、金线层级、短链、双 scFv 分向折叠、CL–CH1 键沿中轴上移 14 px、尾部 Fab、嵌套双体和两链 KiH 排序。[布局测试](../packages/core/src/abml-layout.test.ts)覆盖 31 条具名语料和 20 个定向输入，[SVG 测试](../packages/core/src/abml-render.test.ts)检查图层与旋转。
- 已配对的 scFab 采用 92 px 双列布局。与 Fc 相连的一半在内侧，N 端为第二半臂，C 端为第一半臂。连接肽从列间穿过，CL–H、CL–CH1 和 VH–VL 单键直连，允许交叉。见[布局测试](../packages/core/src/abml-layout.test.ts)和[路径测试](../packages/core/src/abml-render.test.ts)。
- 合集单行、单批次和全部批次共用 PDF 标注选项。默认显示代码，选择靶点时未命名的域仍显示代码。[标注测试](../apps/web/src/chain-sequence-report.test.ts) · [导出测试](../apps/web/src/batch-export.test.ts)
- Summary Excel 仅在着色片段与原链序列完全相符时应用富文本，不匹配的格保留原始文本。[混合工作簿测试](../apps/web/src/batch-xlsx.test.ts)
- 每行下载图标保留 `<分子名>.pdf`。**Combined sequence PDF** 按批次顺序合并为 `multiab-chain-reports-YYYY-MM-DD-HHmmss.pdf`，每个分子从新页开始，一级书签按序号与分子 ID 命名，子书签沿用构型、链、域与 AbML。报告使用最新保存的名称、构型、固定位置和链序列。通过行包含构型、物理链及域明细，解析失败或 VH/VHH 待确认的行保留一行状态或原因。列表筛选只影响当前查看范围。[导出文件名原型](../.specs/prototype/ui-polish-and-help-legend.html) · [逐分子报告测试](../apps/web/src/chain-sequence-pdf.test.ts)
- 批量 **Export** 只有三项：**FASTA · unique chains**、**Combined sequence PDF**、**Summary Excel (.xlsx)**，样式与 Session 菜单一致，选择、点外部或 Esc 收起。FASTA 压缩包每个有效分子一个唯一链 `.fasta`（按原始行号和分子名命名，例如 `3-样本甲.fasta`，非法字符合并为连字符，名称截到 80 字符），附 `abml-manifest.csv`；含未解析链片段的分子跳过并提示数量。没有通过行时禁用 FASTA。下载文件名带本地日期和时间（`-YYYY-MM-DD-HHmmss`，不含冒号），ZIP 与 Excel 包内文件时间为本地导出时刻（不再是 1980-01-01）。[FASTA 与时间戳测试](../apps/web/src/batch-export.test.ts) · [ZIP 时间测试](../apps/web/src/zip.test.ts) · [浏览器下载验收](../scripts/verify-batch-browser.mjs)
- **Summary Excel (.xlsx)** 用 write-excel-file 生成工作表 *Summary*：ID、Sketch（纯 Sketch 构型 PNG（无文字、标注与 callout），按 120×72 px 框等比缩放、居中，PNG 最长边约 240 px；Collection 缩略图同为纯 Sketch）、Status（Passed / Warning / Error / Unfinished / Skipped）、Warning（告警按行去重，含二硫键冲突）、AbML、Chains、Domains、Valency、Disulfides、Diagnostic Codes、Specificity valency、Targets、Modifications（按条目名去重、`, ` 拼接，不区分链与结构域，如 `KiH, LALAPG, YTE`）。按 FASTA 顺序追加 Unique chain 1 … N。修饰名和实际变更残基按类别加粗着色，不单独标记 CDR。[导出原型](prototype/collection-exports-and-targets.html)。首行冻结，字符串一律按文本写入，`=SUM(1)` 等不会成为公式。不含 Diagnostics、Inferred binding sites、Common-light copy review、Modified domain parts、Unresolved variable domains；这些仍在 CLI 报告中。[汇总表规则](../packages/core/src/abml-batch.test.ts) · [Excel 版式与读回测试](../apps/web/src/batch-xlsx.test.ts) · [原型](prototype/collection-export-and-source.html)
- Collection 来源叫 **Assemble / Parsed**（中文 组装 / 已解析），与顶栏一致；**Editor** 只在恢复的旧会话含该来源时出现。行状态筛选的就绪项叫 **Passed / 通过**，与行内徽章一致。表格不再提供复制 AbML。已有批次但都未展开时，状态行显示「n batches · m molecules」，不再显示 “No input loaded”。[浏览器验收](../scripts/verify-batch-browser.mjs) · [原型](prototype/collection-export-and-source.html)

## Editor 的抗体 Gallery 和序列导入

- 入口：**Editor → Gallery** 与 **Editor → From sequences**。Gallery 读取预注释快照，点击卡片载入，右上角 ⓘ 打开详情。可查看参考抗体的靶点、链构型、已报道的修饰及来源，可将参考构型载入画布。九个序列条目按公开资料所述的物理链和链内可变域顺序匹配抗原，再按注释返回的特异性代码写入 `[ANTI:…]`。链或可变域数不匹配时跳过注入，同一个代码对应多个目标时跳过该组。预览和载入后的画布默认显示抗原名。[抗原映射单测](../apps/web/src/gallery.test.ts)在序列弹窗逐链粘贴、选择或拖入一个 FASTA，或点击 **Use Faricimab example** 填入四条参考链，注释并复核后载入一个 AbML 分子。FASTA 会替换当前链列表。弹窗头尾固定，链列表与预览在主体内滚动。**Add chain** 将焦点移到新链的序列输入。
- 验证命令：`test`。浏览器端到端验证运行 `node scripts/verify-editor-import-browser.mjs`，需配置本地 `MULTIAB_TEST_URL`、`CHROMIUM_BIN` 和启用了完整参考模型与 EU 编号的本机 `MULTIAB_GALLERY_TEST_URL`。
- 什么结果算通过：九个完整序列条目从 Gallery 和 From sequences 加载后得到一致的结构拓扑及二硫键图，Gallery 额外带有来源支持的抗原注释，导出的逐链 FASTA 与公开成熟链一致。Faricimab 显示两条 Fab 键、两条铰链键及一条 CH3 键。Glofitamab 显示可唯一归属的交叉 Fab 键、两条铰链键及一条 CH3 键，其余 Fab 键因轻链副本归属不唯一而待复核。所有键均用实线，悬浮提示区分证据。缺失预期半胱氨酸时提示复核。手工输入和 FASTA 的请求一致，失败不覆盖当前构型，加载后可用一次 Undo 恢复。序列解析后即使鼠标停在原位置，导入按钮仍保持可读对比度。

## 双语工程复核

- 当前语言控制可变域与 Fc 突变悬停内容、修饰预设名称、禁用理由、冲突与确认警告、CrossMab 键的证据状态、序列残基来源与告警。实验条件、替换符号、配对坐标和来源记录按原值显示。
- **Engineering review** 使用相同的科学规则、残基坐标和参考链接生成中英文描述。核心报告、CLI 和 PDF 继续提供默认英文说明。未知的服务详情保留原文。[双语键、插值及悬停回归](../apps/web/src/sequence-import-language.test.ts) · [科学规则测试](../packages/core/src/engineering-review.test.ts)

## 对称 Fc 序列导入

- 从 **Editor → From sequences** 注释输入链。预览只有一个未配对的 Fc 单元、该链只含一个未拆分的 CH3、链数与输入一致、且复制后至多 128 条链时，可为对称半分子提供 **Assemble symmetric Fc**。按钮标明总链数，如 scFv-Fc 的 **1 → 2**、IgG 或 IgG-scFv 的 **2 → 4**、三链 IgG-Fab 的 **3 → 6**。已配对 Fc、两条未配对 Fc 链、单链双 Fc 和仅含 CH2 的片段均跳过复制提示。
- 单条 Fc 如有 KiH、cFAE、DD–KK、ART-S3 或 KiH 二硫键特征，预览提示补充互补 Fc 链。依据来自 AbML 修饰符、预设备注，或与该 CH3 的 ASEQ 指纹和编号坐标相符的 EU 预设及完整替换组合。单臂特征仅用于提示复核。LS、S228P 等对称修饰仍允许复制。[分类、证据绑定及链数边界测试](../apps/web/src/sequence-request.test.ts)
- 用户点击后，客户端为所有输入链保留原名记录并各增一条独立命名的副本，按普通 FASTA 流程重注。服务返回预期链数后才更新链列表与预览。链数不符时显示实际和预期链数，可从原输入重试。点击 **Load into Editor** 后才更新画布，可用一次 Undo 恢复。弹窗默认英文，可切换并保存简体中文偏好。[界面及两种语言的原型](../.specs/prototype/symmetric-fc-import.html)
- 验证命令：`symmetric-igg-import`（`node scripts/verify-fc-workflow.mjs --symmetric-igg-only`）。Chromium 使用固定响应检查 IgG、scFv-Fc、IgG-scFv、单臂 KiH、链数校验失败后重试、末尾 `*` 处理、载入和撤销，并检查窄屏下的中文文案和语言偏好持久化。[浏览器验收](../scripts/verify-editor-import-browser.mjs)

## Editor 逐链序列与下载

- 入口：**Editor → Sequences → All chains / Unique**。两种视图都按 N→C 展开结构域；未拆分的域可用 **Edit** 保存 ASEQ，也可新增或确认删除域。All chains 只修改当前物理链，Unique 同步修改同组且域边界一致的链。悬停 Unique 卡片会在画布和 Chains 列表同时高亮组内物理链。重链可选 IgG1、IgG1(REM)（IGHG1*03）或 IgG4，VL 和 CL 可分别设置 κ/λ。
- 保存 ASEQ 时分配缺少的域 ID，对可编号域请求后端编号并重算 Unique。编号服务不可用时仍保留序列；成功回填编号不会增加 Undo 步。新 Linker 默认 `(G₄S)₃`（15 aa），可按重复次数调整或改用自定义序列。
- 验证命令：`test`、`fc-workflow`。逐链组装测试核对参考序列、FR/CDR 边界与拆分域。浏览器测试校验 Unique 高亮、同步改写与单次编号请求、原子撤销、Linker 默认值和长度、同步删除，以及 All chains 单独编辑后的重新分组。
- **Download FASTA** 每条链输出一条记录，表头标明模板。**Download PDF** 首页显示带物理链编号的矢量 Format 图。Editor 与 Batch 详情页的图高上限均为可用高度的 30%，图后直接续排序列或批次摘要，空间不足时分页。大纲链接到各链、全长序列、域明细、各结构域和 **Sequence guide**。链与域仅保留截短、位置不明、Unique 边界差异和上铰链转移等解读信息。已有 ASEQ 优先于参考模板，默认示例涵盖每条链上有参考的域。面板指出长度未知的链和域。**Unique** 按全长序列去重并保留物理链编号和拷贝数，FASTA 和 PDF 随视图切换。完整的已提供序列可复制，模板组保留标识。
- **All chains** 和 **Unique** 的模板组装标题前显示琥珀色警告图标，来源标签和悬停提示跟随界面语言。Unique 组内任一成员为模板组装时，整组显示警告。Editor 与 Batch 单行和 ZIP 的链序列 PDF 共用同一规则，在链标题和 **Full-length sequence** 标题前绘制矢量三角。氨基酸残基仍以可选取和复制的文本输出。[PDF 单测](../apps/web/src/chain-sequence-pdf.test.ts) · [浏览器下载验收](../scripts/verify-chain-downloads.mjs)
- PDF 的全长及逐域序列均可选取和复制。浅琥珀底色标出按当前 IMGT 或 Kabat 体系投影的 CDR，分类色粗体标出突变残基，两种样式可叠加。**Sequence guide** 标注当前体系和五类突变色。每个有编辑记录的域在序列后显示 **Mutations**。同一域的 `K447del` 等删除只显示一次。Unique 组的域结构一致时，重复的突变清单合并，清单有差异时标注物理链编号。[序列 PDF 单测](../apps/web/src/chain-sequence-pdf.test.ts)
- 下载验收可运行 `node scripts/verify-chain-downloads.mjs`，通过 `CHROMIUM_BIN` 指定 Chromium，通过 `MULTIAB_TEST_URL` 指定本地服务。测试从浏览器下载 FASTA 和 PDF，核对实际残基、突变清单、CDR 与突变渲染、正文和书签、分页及 Linker 矢量曲线。macOS 使用 Swift PDFKit 读取文本，Linux 使用 `pdftotext`。[下载验收脚本](../scripts/verify-chain-downloads.mjs)
- 结构图通过特异性色相及 VH/VL 深浅识别可变域，序列面板、Help 和序列 PDF 与 Modification 共用五类突变配色。CrossMab 作为结构操作显示。界面在相邻残基的悬停详情中显示整项删除。

## Editor Fc 突变工作流

- 入口：**Editor → Modification**。预设目录在未选中域时提供全局操作，单选时只列出适用于当前域的条目。详情通过 ⓘ 打开。见[操作范围](antibody-engineering-qa.md#突变操作范围)及[双语原型](../.specs/prototype/modification-scope-and-labels.html)。**Reference subclass** 优先采用显式记录，无显式记录时可从已绑定、无歧义的 EU 参考识别。Info 只读显示参考亚类。现有 Fc 预设独立按亚型和坐标证据判断。DD–KK、ART-S3 和 cFAE 成对修改两条 CH3；单独出现的 K439E 不作为已验证的 ART-S3 导入。DD–KK 与 ART-S3 按各链自身的参考背景解析角色变体：EU356 在 IgG1 G1m1 异型为 D356、在 nG1m1 及 IgG4 为 E356，EU409 在 IgG1 为 K409、在 IgG4 为 R409；配对只看角色家族与正负号，两条链的背景后缀可以不同。IgG4 的 L235E 可与 S228P 分别应用。`IHH-AAA` 跨同链 CH2 与 CH3。覆盖已有导入替换时，Remove 恢复覆盖前的残基。选中域时普通预设只作用于该域，组合作用于同链相邻域，成对预设要求唯一伙伴。**Applied mutations** 提供单域移除、成对移除和不对称预设对调；已验证的初始预设显示 **Initial**，可按范围预览并改回参考序列。部分命中仅提供补齐，移除新增项会保留原有组成。见[导入证据与范围](antibody-engineering-qa.md#导入突变的证据与移除范围)和[交互原型](../.specs/prototype/imported-mutation-evidence.html)。**CrossMab** 可交换或还原已识别的 Fab 臂。
- **预设详情**提供中英文 EU 位点、用途、亚类、文献、临床数量估算和带基准日期的专利资料。效应功能按减弱和增强显示。保留预设的禁用原因、部分命中和导入证据。IgG4 铰链可在已验证 S228 时补齐 S228P；同链 RF/IHH-AAA 互斥会阻断编辑。跨域组合和 CH3 互补角色也用于 Batch 导入复核。[双语原型](../.specs/prototype/fc-preset-catalog.html) · [规则及验收](antibody-engineering-qa.md#fc-突变目录与编号证据)
- 验证命令：`fc-workflow`、`test`、`engineering-review`、`rem-reference`。`fc-workflow` 启动本地编辑器和 Chrome（也可指定 `CHROMIUM_BIN`）验证 E01–E02。同一命令覆盖导入 ASEQ 的受控编辑、撤销、会话 JSON 离线重开，以及亮暗主题下的突变分类颜色与禁用提示。画布、链芯片、Modification、Applied mutations 和序列使用同一套突变位点与功能说明。Comments 开关只影响备注；Info 隐藏内部元数据，同时保留手写备注及其删除操作。逐链导出另运行本页的浏览器验收。
- 什么结果算通过：批量应用补齐缺少的预设，保留已应用的侧向。任一目标证据不足时整笔编辑取消。亚型切换合并复核冲突。一次 Undo 或 Redo 回退或重放完整操作，序列高亮、AbML、KiH 二硫键、电荷标志及糖链随之更新。CrossMab 与 Info 共享同一 Fab 臂状态。

### 示例命名与可读标注

- From sequences 的 Faricimab 示例在载入时填写名称。修改输入链、换用文件或粘贴自定义序列会清除示例标记。重试保留标记，Batch 已有名称优先。Gallery 卡片顶部为详情图标留位。[导入验收](../scripts/verify-editor-import-browser.mjs)
- Fc 标签使用 18 个 SVG 单位，行高 22。左右两侧向域边缘对齐，每个突变一行，沿用分类色，不绘制引线。先检查域、糖链、键、链标题和相邻标签所占空间。两侧均放不下时，使用编号关联同图的分行清单。[图形测试](../packages/core/src/abml-render.test.ts) · [PDF 书签与序列验收](../scripts/verify-chain-downloads.mjs)

## Editor 二硫键预设

- Modification 各分组（Disulfide、FcRn、Effector、KiH、CrossMab、Other）打开时均收起，手动展开或收起后在切换结构域时保持。已应用 Mod 只以静态标签显示所属链与角色，不再提供跳转。选中 VH 或 VL 时 Disulfide 显示对应 Fv。未选时列出全部 Fv。组末的 **Connect to** 默认显示 **Another domain**，选择另一未拆分域后可以声明或移除拓扑键，H–H 还可改键数。切换目标时清空计数草稿。手工声明不等于已证实成键。
- VH–VL 并入二硫键蓝色。FcRn、效应功能、异源二聚化与其他类别保持原色。分组标题、预设、已应用行、序列及 PDF 使用[同一分类表](../packages/core/src/mutation-categories.ts)。FR/CDR 编号区域仍保留。[原型](../.specs/prototype/modification-and-recognition.html) · [浏览器测试](../scripts/verify-editor-browser.mjs) · [导出验证](../scripts/verify-chain-downloads.mjs)

- 入口：**Editor → Modification → Disulfide**。对互相配对且不与其他域竞争的 VH–VL 使用 `VH (H44C)-VL (L100C)`。选中任一端可在 **Applied mutations** 移除单侧或成对移除。导入序列需要当前 ASEQ 与后端精确 Kabat 坐标匹配。
- 验证命令：`fc-workflow`、`test`。测试核对预设以实线绘制声明的 S–S 键，序列与键一起提交和撤销；明确归属其他残基的二硫键不由该预设移除。实线是项目中的连接声明，不代表实验确认。

## 后端 EU、Kabat 和 IMGT 编号

- 入口：**Editor → From sequences** 或 **Batch → Annotate and render** 获取编号。Library 条目携带同一路径生成的快照。**Editor → Sequences** 使用全局 **IMGT / Kabat** 切换可变域 FR/CDR 区段；悬停显示可变域双编号，恒定域显示 IMGT 与 EU（Cλ 使用来源表的 Kabat 编号）。模板坐标与供给序列的后端证据分别标识。选中有 ASEQ 的域后，Info 只读显示 CH1、H、CH2、CH3 的参考亚类。摘要汇总参考值，缺失时可导入序列。域类型由选区标题显示，保留 VH/VHH 专项复核。只有来自 Library 且仍匹配模板的独立 CL 可切换 κ / λ，替换范围限选中域。
- CH3 在验证的 EU 445 锚点之后补编 EU 446/447。在可信尾部锚点下识别 `K447del` 或 `GKdel`，Revert 恢复各自缺失的参考残基。融合链中的编辑保留下游连接肽和结构域的序列。
- 每套编号按域 ID 和 ASEQ 的 SHA-256 绑定。布局、配对线和普通说明编辑保留证据。在左侧源码中手动修改 ASEQ 后，该域及依赖它的映射显示过期。受控 FR、Fc 与 Junction 编辑继承原本有效的坐标，随序列一起撤销和重做。Cκ 显示 IMGT 与 EU，Cλ1、Cλ2、Cλ3 和 Cλ7 显示 IMGT 与 Kabat。**Copy AbML** 用于交换构型和标准注释，**Export session** 保存可离线恢复的项目及编号证据。
- 验证命令：`variable-numbering`、`sequence-test`、`rem-reference`。测试核对绑定、方案独立和物理链坐标。`node scripts/verify-chain-downloads.mjs` 检查刷新、迟到响应、撤销、会话 JSON 离线重开和 PDF。设置 `MULTIAB_NUMBERING_TEST_URL` 指向启用了 EU 和 ANARCI 的本机 API，再运行 `node scripts/verify-batch-browser.mjs`，可核对真实编号及保存行后的缩略图。

## IgG1(REM) 参考识别

- 入口：**Editor → From sequences**，使用启用了配套 EU 参考包的本机注释服务。满足位点组合才选用 Y14737，输出保留原始序列和 HMM 边界。
- 验证命令：`rem-reference`。覆盖服务端参考选择和 TypeScript 读回，不把天然参考残基当成工程编辑。真实导入在 `scripts/verify-chain-downloads.mjs` 设置 `MULTIAB_REM_URL` 后运行。

## 抗体工程提示

- 入口：**Editor → Sequences → Engineering review**，以及带 ASEQ 或显式参考注释的 **Batch** 诊断与 CSV、HTML、PDF 报告。
- 验证命令：`engineering-review`。浏览器运行 `scripts/verify-chain-downloads.mjs` 和 `scripts/verify-batch-browser.mjs`，检查面板、FASTA 和下载报告。
- 什么结果算通过：提示列出物理链和可定位的位点。RF 结合另一条 Fc 链和已验证位点解读。Protein L 提示轻链类型及家族证据的限制。dsFv 预设只核查精确 Kabat 位点；工程预设的提议键不代表已经证实的连接。提示保留在 Batch 诊断中，行的通过状态仍由 AbML 校验决定。Sequences 面板只列警告级审查，计数为警告数，无警告时不显示；Sequences 与 Collection 均不再显示 Engineering notes，参考说明仍写入 Batch 诊断。证据与输入格式见[工程问答](antibody-engineering-qa.md#如何使用工程提示)。

## 可变域与恒定域交界编辑

- 入口：选中接壤的 VH/VL 或 CH1/CL，在 **Editor → Modification → Others** 操作。可在恒定域开头插入、替换或删除一个或两个残基。交界编辑保持结构域数量和保留残基的参考坐标，支持重置和撤销。编辑有供给序列的域后可重新请求编号。
- 验证命令：`test`、`sequence-test`、`crossmab-reference`。浏览器脚本 `scripts/verify-editor-browser.mjs` 覆盖带来源注释的交叉臂、残基坐标和 会话 JSON 重开。
- 导入：识别服务需要可变域和恒定域两侧的参考证据才会给出 S 插入或替换的观察记录。可唯一定位的 CrossMab `VL–CH1` 接缝 S 作为一个独立 `L` 域输出，CH1 的接缝记录只描述该观察，不再改写序列。匹配局部证据的 κ scFv 游离 C 端 R 同样可作为单残基 `L`。

## 序列注释与批量导入

Editor、Batch 和单域刷新优先使用已保存的合法服务地址。未保存或地址无效时，本机 localhost、127.0.0.1 和 [::1] 的 HTTP(S) 页面默认请求同源 /v1/annotate。其他站点默认使用 http://localhost:8274/v1/annotate，避免自动向网页托管方发送序列。自定义服务只允许本机 HTTP 或 HTTPS，不允许 URL 内含凭据。跨域仍需服务端允许来源。[地址测试](../apps/web/src/sequence-request.test.ts)

批量导出的 AbML（汇总 Excel 与 FASTA 清单）不含 ASEQ 和 DSEQ；逐链 PDF 与 FASTA 使用已有序列。[导出测试](../packages/core/src/abml-batch.test.ts) · [中英文、键盘和窄屏验收](../scripts/verify-batch-browser.mjs)

- 入口：**Editor → From sequences**，或在 **Batch** 上传 FASTA 文件、上传含 `ID`、`Chain`、`Sequence` 的表格并点击 **Annotate and render**。两者使用 `POST /v1/annotate`。本机 HMMER 识别结构域并报告 EU 替换和内部缺失、配对证据、拆分域与待复核项。支持的关系写入 AbML。
- 验证命令：`test`、`sequence-test`、`crossmab-reference`、`rem-reference`。在 `MULTIAB_SEQUENCE_TEST_URL` 指向本机合成模型服务时，`node scripts/verify-batch-browser.mjs` 验证 CSV 分组、HTTP 错误、生成的图和 ASEQ、逐分子编辑及 CSV/PDF 导出。服务配置、冻结评估和缺口见 [阶段 5](stage-5-status.md)。

- VHH 真实样本验收：`sequence-test` 直接读取仓库内的默认参考库。测试经 FASTA API 调用真实 HMMER 和 ANARCI，核对公开 VHH 样本及常规 Fab 反例；不用网络下载样本。[验收范围与来源](antibody-engineering-qa.md#vhh-真实样本验收)

## CrossMab 上铰链与残基级二硫键

普通 IgG1/IgG4 的轻重链连接、重链间键数、CrossMab 交换边界及 RF/VH3 的解读，见[抗体工程问答](antibody-engineering-qa.md)。

- 入口：**Editor → From sequences** 上传参考链，载入后选中 CH1、CL 或上铰链。检查器自动识别可交换臂，支持交换与还原。缺少唯一边界时说明原因，已有来源仍可查看。**Export session** 保存带版本的项目注释，将该 JSON 拖入画布可重开。
- 验证命令：`crossmab-reference`、`test`、`sequence-test`。配置启用 HMMER 的 `MULTIAB_CROSSMAB_URL` 后运行 `node scripts/verify-sequence-boundaries.mjs` 核对真实服务输出。浏览器另运行 `node scripts/verify-crossmab-browser.mjs`，并配置 `CHROMIUM_BIN` 与本地 `MULTIAB_TEST_URL`。
- **Editor → Modification**：支持同一链上不同结构域的二硫键、编辑 H–H 键数、在 CH1/CL 端进行 1–2 aa 肘部编辑并保留仍匹配的残基级连接。导入的 dsFv 可选恢复残基；切换模板 κ/λ 时保留已托管的 Kabat 100 编辑。CrossMab 审核会提示对称交换、缺少互补 Fc 设计以及 IgG1 未转移上铰链的风险。
- 什么结果算通过：更名、重排或变更远端残基后，局部证据和链序列仍可逐一核对。Faricimab Ang‑2 短链的 S110 与上铰链 209–213、Cibisatamab 的同类边界均可独立定位。交换仅作用于选中臂，撤销与 会话 JSON 重开恢复边界和键，批量缩略图及 PDF 沿用域级键线。CrossMab Fab 的 CH1 与配对 CL 对齐，中间的 Linker 悬浮在相邻行之间。二硫键统一使用金色实线，证据状态见详情；配对或局部证据不唯一时报告待复核。
- 证据：`.engine/evidence/crossmab-reference-*.json` 和浏览器命令输出。参考链的接点与残基坐标见 [faricimab 逐链对照](antibody-engineering-qa.md#faricimab-逐链对照)。

## Editor 抗体图

在画布中选中细长的 H 可独立检查铰链。悬停、聚焦或轻触金色铰链键可核对两端域及已有的残基证据，退出后保留原选区。紫色接头可单独选中，显示相邻域和长度来源。拖动域后连线随动。图例、导出和批量缩略图复用同一套图元。参见[视觉与交互验收](stage-2-acceptance.md#editor-抗体图)和[科学边界](antibody-engineering-qa.md#构型图的证据边界)。

### Phase 2 导入与批量复核

表格按 ID 聚合，FASTA 按文件聚合。两者共用对称 Fc 自动组装开关。只有通过资格检查的分子才会复制物理链并重新注释。RF 单链、异源角色、超范围链均保留输入。表格的空白清理由序列服务处理。批量结果中有超范围行时，可用 **Outside scope** 筛选。导入或修改后的错误优先于警告，纯信息不改变通过状态。

逐链 PDF 与 FASTA 始终包含可用序列。模板或歧义残基触发确认，整批只确认一次，取消后不下载。汇总 Excel 只列诊断代码，不列警告正文和工程信息。只声明 LENGTH 的片段仍占据原位置，250 aa 以内显示 X，更长时 PDF 显示未知残基数。实际 ASEQ 不按这个阈值缩略。

[表格与 FASTA](../apps/web/src/batch-sequences.test.ts) · [状态与重算](../apps/web/src/batch-worker.test.ts) · [序列 PDF](../apps/web/src/chain-sequence-pdf.test.ts) · [浏览器](../scripts/verify-batch-browser.mjs)

## Phase 4 操作与验收

- [双语原型](../.specs/prototype/phase4.html)对应 Editor 的 Info 与 Modification。Info 先显示种系或亚型。特异性输入与抗原共用一行。Notes 保留手写注释，自动标签仍随 AbML 保存。Modification 汇总各链的预设、角色及来源，点击链号定位。名称旁的无框 ⓘ 打开详情。编辑序列后按当前服务地址刷新受影响域，缺失或过期时可重试。迟到结果必须重新匹配当前序列。[编辑器验收](../scripts/verify-editor-browser.mjs)
- 审查记录按规则、严重度、来源和去除前导链号后的完整正文合并，链号升序去重。正文中不同坐标仍分开。界面优先显示警告，说明可展开。汇总 Excel 的 Diagnostic Codes 与界面诊断按同一顺序逐行对齐，无代码的诊断保留空行。Outside scope 按内部代码筛选，不依赖翻译。[汇总表测试](../packages/core/src/abml-batch.test.ts) · [PDF 验收](../scripts/verify-chain-downloads.mjs)
- 多记录 FASTA 粘贴与文件共用解析器。重名、格式错误、超限或取消替换均保留草稿。注释中按 Esc 或停止按钮取消本次等待，空闲时可以关闭。客户端停止不保证服务端立即终止计算。[导入验收](../scripts/verify-editor-import-browser.mjs)
- 表格和 FASTA 按请求批次保留已完成分子，等待自动组装的候选也属于未完成。未完成行按原顺序保留，在 CSV 中为 `unfinished`，不计为错误或通过。表格可按原列重新运行，FASTA 重试仅替换未完成行。替换与追加保持原有语义。[分批测试](../apps/web/src/batch-sequences.test.ts) · [停止、重试与导出](../apps/web/src/batch-worker.test.ts)
- 本地项目写入失败时持续显示一条 Session JSON 备份提示并保护离开。下次写入成功后自动解除。面板偏好与 Batch 各自独立。[保存失败验收](../scripts/verify-editor-browser.mjs)

## Phase 10 操作与验收

- [Gallery 快照](../scripts/generate-gallery-snapshots.py)与[Library 快照](../scripts/generate-library-snapshots.py)用本地默认模型生成。在仓库根目录分别用 `.venv/bin/python` 运行脚本，追加 `--check` 仅比较。Gallery 按名称关联条目，生成时写入来源支持的抗原标签。核对[快照覆盖与逐链序列](../apps/web/src/gallery.test.ts)、[离线载入](../scripts/verify-editor-browser.mjs)与[真实导入对照](../scripts/verify-editor-import-browser.mjs)。
- [模板和降级规则](antibody-engineering-qa.md#library-固定参考序列)对应[服务回归](../apps/sequence_service/test_api.py)、[Unique 分组](../packages/core/src/chain-sequences.test.ts)和[PDF 分区](../apps/web/src/chain-sequence-pdf.test.ts)。
- [域修改与单层展开](user-guide.md#逐链序列编号与工程审查sequences-抽屉)对应[会话回归](../apps/web/src/editor-state.test.ts)、[下载验收](../scripts/verify-chain-downloads.mjs)与[右侧检查器](../scripts/verify-crossmab-browser.mjs)。[工程审查](../packages/core/src/engineering-review.test.ts)仅保留构型和工程相关判断。

## Phase 9 操作与验收

- [使用手册](user-guide.md#突变编辑与-crossmabmodification-面板)覆盖作用域提示、单域筛选、Linker 限制与连接区预览。见[编辑器验收](../scripts/verify-editor-browser.mjs)和[交叉臂排序验收](../scripts/verify-crossmab-browser.mjs)。
- [工程问答](antibody-engineering-qa.md)记录 Fab 断键与恢复依据。见[声明与静态图](../packages/core/src/fc-engineering.test.ts)和[会话重开与端点校验](../apps/web/src/editor-state.test.ts)。

## Phase 8 操作与验收

- [构型图测试](../packages/core/src/abml-render.test.ts)逐一检查 42 个模板的静态图和交互图。根级 `aria-label` 与 `desc` 提供无障碍说明。所有图元移除原生 `title`，背景先于连线绘制。[Editor 验收](../scripts/verify-editor-browser.mjs)检查复制 PNG 中的接头像素。
- [CrossMab 验收](../scripts/verify-crossmab-browser.mjs)检查 Faricimab 臂卡、上铰链键盘与悬停提示、物理位点和窄屏布局。[配对测试](../packages/core/src/crossmab.test.ts)区分未知位置和已有证据。转移和配对分别展示，内部来源保留在会话中。
- [序列报告测试](../apps/web/src/chain-sequence-pdf.test.ts)和[下载验收](../scripts/verify-chain-downloads.mjs)核对正常链、含模板成员的去重组、跨页序列和书签。链长度后按需追加成员、拷贝数与模板警示，跳过空字段。
- [Batch 验收](../scripts/verify-batch-browser.mjs)检查汇总 Excel 的表头、构型图数量、行内容与包内文件日期。内部 SVG 用于缩略图、Excel 构型图和 PDF。
- [接口测试](../apps/sequence_service/test_api.py)和[识别测试](../apps/sequence_service/test_recognize.py)检查单字母残基编号、候选来源和复核消息。执行 `.venv/bin/python scripts/generate-library-snapshots.py --check` 复算模板。

## Phase 7 操作与验收

- [构型图测试](../packages/core/src/abml-render.test.ts)覆盖 42 个模板。画布、SVG、PNG 和 PDF 共享 18 号 `Chain x`。按首域旋转后的外框定位，发生碰撞时先横移再上移，计入 viewBox 和外部标注避障。接头长度按供给序列、声明长度、未知的顺序显示。域提示保留手工备注，键端证据在连线上查看。
- [双语原型](../.specs/prototype/phase7.html)与[编辑器验收](../scripts/verify-editor-browser.mjs)覆盖突变详情、关闭按钮、专利说明分行和适用 Fc 亚类。已应用项按链和域列位点。纯预览允许指针穿过，含候选项的菜单在选择框聚焦期间保持打开。Library 无结果时提示并提供重置筛选。
- [序列报告测试](../apps/web/src/chain-sequence-pdf.test.ts)和[批量导出验收](../scripts/verify-batch-browser.mjs)核对精简后的正文、书签、失败状态、中文分类提示、CSV 诊断及总览链接。三行混合样例生成一页总览和三页详情。

## Phase 6 操作与验收

- 常规 IgG1 的 CL–H 键直接连接两个锚点，S–S 位于中点并随线倾斜。直线会进入 CL 时沿外法线稍微弯曲。转移上铰链沿用原路径。[构型图回归](../packages/core/src/abml-render.test.ts)
- Library 保留 24 张卡、42 个模板。IgG 卡提供 IgG1 和 IgG4 (S228P)。IgG1(REM) 仍可识别、编辑与导出。[真实导入及下载](../scripts/verify-chain-downloads.mjs)
- [双语原型](../.specs/prototype/phase6.html)覆盖单项预览、多范围选择及风险确认。[编辑器验收](../scripts/verify-editor-browser.mjs)核对键盘、撤销、覆盖与 dsFv 候选。[导入验收](../scripts/verify-editor-import-browser.mjs)核对 Faricimab 的七个还原范围及 Dupilumab 的混合来源。[预览规则](antibody-engineering-qa.md#导入突变的证据与移除范围)

## Phase 5 操作与验收

[确认版原型](../.specs/prototype/phase5.html) · [工程规则](antibody-engineering-qa.md#phase-5-工程规则)

- **P5.1–3** 在 Modification 的 Applied mutations 中，按 Fc 单元和预设汇总，顺序跟随类别与目录。点链芯片定位，非对称角色可在允许时对调。Faricimab 的 LALAPG、IHH-AAA、KiH、KiH disulfide 各一张卡。IHH-AAA 完整双链可选 4 个单域、2 个同链组合或双链。切换选项更新 ASEQ 预览，取消不改序列。[真实导入与混合来源](../scripts/verify-editor-import-browser.mjs)
- **P5.4–8** 空画布隐藏 Disulfide 和 CrossMab。带目标的构型显示相应组。详情按钮悬停保持尺寸，右上角 ×、遮罩或 Esc 关闭，键盘焦点回到触发按钮。左栏 Chains / 链显示 Chain N / 链 N，芯片编号在域名前。链标题无复制按钮，AbML 文本编辑与导出仍可用。[编辑器验收](../scripts/verify-editor-browser.mjs)
- **P5.9–15** 查看二硫键证据和 N297 糖链提示。加载 IgG4 (S228P) 模板后确认初始标记。导入野生型 IgG4 时，复核合并提醒中的链号和不可编辑原因，再一次确认补齐，Undo 整次撤销。[构型图回归](../packages/core/src/abml-render.test.ts) · [模板回归](../packages/core/src/chain-sequences.test.ts)
- **P5.16** 按[开发指南](development.md)运行本地 CI 与浏览器验收。用 `.venv/bin/python scripts/generate-library-snapshots.py --check` 逐条比较本地重新注释结果。

## 桌面工作区与工程目录复核

- [确认原型](prototype/post-d2cc29b-polish-and-fixes.html)与[批量操作指南](../docs/zh/guide/batch-and-cli.md)对应 [Batch 浏览器验收](../scripts/verify-batch-browser.mjs)与[单元状态测试](../apps/web/src/batch-design-state.test.ts)。U1–U3、U5 保护编辑与撤销，U7–U10 覆盖精修、加入、生成和绑定，U11–U16 及 U21 覆盖导航、菜单、弹窗、CSV 和导出状态，U17–U20 覆盖 FR、抗原、编号和共轻链。U4 已取消。
- U6 及 [Editor 导入验收](../scripts/verify-editor-import-browser.mjs)验证序列导入。[价数测试](../packages/core/src/abml-summary.test.ts)和 [Editor 浏览器验收](../scripts/verify-editor-browser.mjs)覆盖摘要。[工程规则与来源](../docs/zh/science/engineering-rules.md)对应 fc-engineering.test.ts、sequence-import-language.test.ts、test_eu_numbering.py。
- [静态字体说明](../docs/zh/dev/setup-and-architecture.md)对应 pdf-fonts.test.ts、[链报告](../scripts/verify-chain-downloads.mjs)与批量验收。

## scFv 取向与桌面交互

- [取向](../docs/zh/guide/editor.md)由 abml-render.test.ts、library-panel.test.ts、batch-design-state.test.ts 和 generate-library-snapshots.py --check 核对 42 条模板、24 张卡、局部配对、序列与最终映射。
- [序列复核](../docs/zh/guide/sequences-and-engineering.md)由 editor-state.test.ts、mutation-preview.test.ts、sequence-request.test.ts、verify-editor-browser.mjs、verify-editor-import-browser.mjs 和 verify-chain-downloads.mjs 覆盖草稿、编号、焦点、复制和下载。
- [批次续跑](../docs/zh/guide/batch-and-cli.md)由 batch-sequences.test.ts、batch-design-annotate.test.ts、batch-design-state.test.ts、batch-export.test.ts 和 verify-batch-browser.mjs 检查中止、撤销、重试与同名导出。
