# 批量工作台、CLI 与会话 JSON

> [!TIP]
> **TL;DR**：本页介绍 Web 端 **Batch** 批量工作台（表格与多 FASTA 导入、逐行修订与导出）、命令行工具 `multiab render`（无头 Chromium 批量 PDF）以及便携离线格式 **Session JSON v1**。

## Web 批量工作台（Batch）

<AnnotatedShot
  src="/screenshots/batch-workbench.png"
  alt="Batch 批量工作台实景图"
  caption="Batch 批量工作台：多 FASTA / 表格导入、实时缩略图渲染与一键多格式导出"
  :pins="[
    { n: 1, x: 24, y: 22, label: '多 FASTA 文件上传：支持 Replace / Append 与对称 Fc 自动配对开关' },
    { n: 2, x: 72, y: 22, label: '表格导入（CSV / TSV / XLSX）：自由映射 ID 与 AbML / 序列列' },
    { n: 3, x: 50, y: 55, label: '逐行预览与导出：支持逐分子 PDF ZIP、汇总 PDF、CSV、AbML ZIP 与 PNG ZIP' }
  ]"
/>

点击顶栏 **Batch** 进入批量模式，支持两类输入源：

### 1. 表格导入（CSV / TSV / XLSX）
- **含 AbML 列的表格**：拖入 CSV、TSV 或 XLSX（读取首个工作表），选择 **ID** 与 **AbML** 列映射后点击 **Render rows**。
- **含序列列的表格**：上传包含 `ID,Chain,Sequence` 列的表格，确认本机 **Sequence service URL** 后点击 **Annotate and render**。浏览器按 `ID` 自动聚合链（保持分子首次出现顺序与分子内链顺序），每批请求最多发送 128 条链（同一分子的链始终在同一请求中）。
- 若表格同时包含 AbML 列与序列列，支持在列映射中自由切换。

### 2. 多 FASTA 文件导入
- 一次上传多个 `.fasta` / `.fa` 文件，自动以文件名主干作为分子名称。
- 若同批内出现重名或 **Append** 时与已有分子重名，系统会拒绝整批上传以防止静默覆盖。

### 逐行复核与状态分类
- **Error**：AbML 解析、校验或渲染失败（保留原文与诊断，不中断其余行）。
- **Warning**：当前构型校验警告、需关注的工程发现、适用导入警告、损坏编号记录或待确认的 VH/VHH 分类。状态栏优先展示前 2 条，可展开全部。
- 点击任意分子名称可在 **Editor** 中单独修订该行（共享独立的撤销历史与分子名称），返回 Batch 后状态与所有导出物实时同步。

### 批量导出产物

| 导出项 | 内容与说明 |
| --- | --- |
| **Results CSV** | 包含每行状态、规范 AbML、当前诊断、工程信息与有效导入复核项；默认输出便携 AbML，勾选 **Include sequences** 时附加内联序列 |
| **Batch summary PDF** | 首页总览目录（点击可跳转对应分子）+ 逐行详情；省去冗余警告文字以保持版面整洁 |
| **Per-molecule PDF ZIP** | 每个分子生成 `<分子名>.pdf`，列出构型与可组装逐链序列（仅解析失败或 VH/VHH 待确认时显示单行提示） |
| **PNG ZIP / SVG ZIP** | 批量导出所有分子的构型图，复用与 Editor 完全一致的抗原名/代码显示模式与 Fc 标签 |
| **AbML ZIP** | 批量导出每行 `.abml` 文本（可选包含内联序列） |

## 命令行批量 PDF（`multiab` CLI）

适合在脚本或 CI 流水线中将表格批量渲染为带错误/警告摘要的 PDF 报告（由 [bin/multiab.mjs](https://github.com/william-swl/MultiAb-toolkit/blob/main/bin/multiab.mjs) 实现）。

::: code-group
```bash [基本用法]
npm run build
npm run multiab -- render input.csv -o out.pdf
```

```bash [显式指定列名与浏览器]
CHROMIUM_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  npm run multiab -- render molecules.xlsx -o report.pdf \
  --id-column "Molecule_ID" \
  --abml-column "Structure_AbML"
```
:::

### CLI 参数与运行约束
- **支持输入格式**：`.csv`、`.tsv`、`.tab`、`.xlsx`（读取首个工作表）。
- **参数清单**：
  - `-o, --output <PATH>`（必填）：输出 PDF 路径；**若目标文件已存在，CLI 会拒绝覆盖以防误删**。
  - `--id-column <NAME>`：覆盖自动推断的 ID 列名。
  - `--abml-column <NAME>`：覆盖自动推断的 AbML 列名。
  - `-h, --help`：打印帮助信息。
- **浏览器查找与超时**：
  - 优先使用 `CHROMIUM_BIN` 指定的 Chrome/Chromium 可执行文件；未设置时依次搜索 `PATH` 与 macOS 默认 Chrome/Chromium 路径。
  - 无头 Chromium 为内容加载、渲染评估和打印阶段各分配 120 秒超时预算。

## Session JSON v1（离线项目文件）

纯 AbML 文本仅携带构型与可选序列；要完整保留**分子名称、手动布局固定点、特异性显示模式、后端编号证据与工程元数据**，请使用顶栏 **Export session** 导出 `<名称>.multiab.json`。

```json
{
  "format": "MultiAb session",
  "version": 1,
  "moleculeName": "候选双抗 07",
  "abml": "VH.a(1:6)[ANTI:VEGF]-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3(5:12)|...",
  "specificityDisplay": "antigen",
  "layout": { "pins": {} },
  "domainAnnotations": [],
  "domainMetadata": {}
}
```

- **离线恢复**：通过顶栏 **Import session** 或直接将 `.multiab.json` 拖入画布即可离线完整还原；同一入口也兼容直接拖入纯 AbML 文本。
- **安全文件名规范**：命名后的图片与 PDF 会自动把路径分隔符和系统保留字符替换为连字符，并为 Windows 保留名加下划线前缀。
