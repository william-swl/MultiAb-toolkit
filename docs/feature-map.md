# 功能地图

## 应用入口与核心包

- 使用者怎么到达：运行 `npm run dev`，在浏览器打开 Vite 输出的地址。
- 入口：`apps/web/src/main.tsx`、`packages/core/src/index.ts`
- 前置条件：使用 `.nvmrc` 指定的 Node 版本，运行 `npm ci`。
- 怎么运行：`npm test`、`npm run typecheck`、`npm run build`。
- 验证命令：`test`
- 什么结果算通过：Vitest 通过核心包公共入口读取 AbML 版本。两个工作区通过类型检查，Vite 生成 `apps/web/dist/index.html` 及其 JS 资源。
- 证据：命令输出和 `.engine/evidence/test.json`。

## 确定性渲染与工作台

- 入口：浏览器 **Editor**，或调用 `layoutAbml` 和 `renderAbmlSvg`。左侧 **Chains** 列出链和结构域。右侧 **Info** 显示域属性、注释及氨基酸序列，**Modification** 提供逐对二硫键及 Fc 预设，**Legend** 说明画布和底部域按钮的图形。画布上的 **Clear canvas** 可一次撤销，选中域后的 **Duplicate domain** 创建带独立编号的副本，**Layout** 可处理固定位置和重叠。
- 验证命令：`test`。浏览器端到端验证运行 `node scripts/verify-editor-browser.mjs`，需设置 `CHROMIUM_BIN` 与本地 `MULTIAB_TEST_URL`。
- 什么结果算通过：56 个库构型保持确定性渲染。两侧面板可分别折叠，清空后可恢复已固定位置和设计注释，复制保留序列，单键编辑保留原有普通配对，保存重开保留候选键状态。浏览器检查 SVG、PNG 与单页 PDF 导出。

## AbML 文本往返与诊断

- 使用者怎么到达：从 `@multiab/core` 调用 `parseAbml`、`validateAbml`、`serializeAbml` 与 `summarizeAbml`。
- 入口：`packages/core/src/index.ts`
- 怎么运行：`npm test -- packages/core/src/abml.test.ts`。
- 验证命令：`test`
- 什么结果算通过：拆分域编号、多值二硫键、注释正文和序列字段在往返期间保留；重新编号同步更新伙伴与序列引用；错误诊断定位到原文，并在后续域恢复解析。
- 证据：命令输出和 `.engine/evidence/test.json`。

## 批量预览及导出

- 入口：工作台 **Batch**、`packages/core/src/abml-batch.ts`、`bin/multiab.mjs`。Web Worker 导入 CSV、TSV 或 XLSX 并渲染。Web 直接下载矢量 PDF，CLI 用 Chromium 生成报告。
- `npm test -- packages/core/src/abml-batch.test.ts` 检查表格语法、诊断保留、输出编码和报告锚点。浏览器、CLI、PDF 和千行压测详见 [阶段 4](stage-4-acceptance.md)。

## Editor 的抗体 Gallery 和序列导入

- 入口：**Editor → Gallery** 与 **Editor → Start from sequences**。在 Gallery 查看参考抗体的靶点、链构型、已报道的修饰及来源，可将参考构型载入画布。在序列弹窗逐链粘贴或上传 FASTA，复核后载入一个 AbML 分子。
- 验证命令：`test`。浏览器端到端验证运行 `node scripts/verify-editor-import-browser.mjs`，需配置本地 Web 地址和 `CHROMIUM_BIN`。
- 什么结果算通过：四款抗体可浏览和加载。手工输入和 FASTA 的请求一致，失败不覆盖当前构型，加载后可用一次 Undo 恢复。

## 序列注释（合成数据联调通过）

- 入口：**Editor → Start from sequences** 或 `apps/sequence_service/api.py`。本机 HMMER 识别结构域并报告 EU 替换和内部缺失、配对证据、拆分域与待复核项。支持的关系写入 AbML。`python3 -m unittest apps.sequence_service.test_recognize apps.sequence_service.test_eu_numbering -v` 运行序列回归。服务配置、验证范围和真值结果见 [阶段 5](stage-5-status.md)。

## CrossMab 上铰链与残基级二硫键

- 入口：**Editor → Start from sequences** 上传参考链，载入后选中 CH1、上铰链或 S–S 键。检查器可交换选中臂或录入带来源的边界。**Export SVG** 保存带版本的项目注释，将该 SVG 拖入画布可重开。
- 验证命令：`crossmab-reference`。浏览器验收运行 `node scripts/verify-crossmab-browser.mjs`，需配置 `CHROMIUM_BIN`、本地 `MULTIAB_TEST_URL` 和启用 HMMER 的 `MULTIAB_CROSSMAB_URL`。
- 什么结果算通过：重排并改名的四条对照链仍保留原始残基，Ang‑2 短链 209–213 与长链 Cys236 的归属正确。交换只作用于所选臂，撤销及 SVG 重开恢复边界和键。Batch 保存后将相同锚点写入缩略图和 PDF。不同参考序列即使共享同一铰链基序，也仅提示边界待复核。
- 证据：`.engine/evidence/crossmab-reference-*.json` 和浏览器命令输出。模型及分阶段验收见 [CrossMab 开发计划](crossmab-domain-plan.md)。
