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

- 从 `layoutAbml` 和 `renderAbmlSvg` 调用纯 TypeScript 布局与渲染，或浏览器打开编辑器。编辑器支持悬停画布时用滚轮或触控板缩放、连续输入分组撤销、`Ctrl+Y` 重做、主题记忆及 ADC 切换。画布下方的分组结构域栏可直接插入，键盘可移动选择和删除，构型库带缩略图，SVG 或 AbML 文件可拖入画布，图片可复制到剪贴板。浏览器验收见 `scripts/verify-editor-browser.mjs`。
- `npm test -- packages/core/src/abml-render.test.ts` 验证 56 个构型、几何、SVG 快照和重复渲染；浏览器验收见 [阶段 3](stage-3-acceptance.md)。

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

## 序列注释（合成数据联调通过）

- 入口为 **Batch → Import existing sequences** 或 `apps/sequence_service/api.py`。本机 HMMER 识别结构域并报告 EU 替换和内部缺失、配对证据、拆分域与待复核项。支持的关系写入 AbML。`python3 -m unittest apps.sequence_service.test_recognize apps.sequence_service.test_eu_numbering -v` 运行序列回归。服务配置、验证范围和真值结果见 [阶段 5](stage-5-status.md)。
