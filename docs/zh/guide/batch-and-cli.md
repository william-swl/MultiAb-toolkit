# 批量工作台、CLI 与会话 JSON

一次处理多个分子：在网页里批量导入和导出，用命令行在脚本中出 PDF，以及用会话文件保存和分享项目。

## 网页批量工作台

<AnnotatedShot
  src="/screenshots/zh/batch-workbench.png"
  alt="批量工作台界面"
  caption="批量工作台：导入多个 FASTA 或表格，预览每个分子的构型图，并一键导出"
  :pins="[
    { n: 1, x: 24, y: 22, label: '多 FASTA 文件上传：可替换或追加，并可选对称 Fc 自动配对' },
    { n: 2, x: 72, y: 22, label: '表格导入（CSV / TSV / XLSX）：选择 ID 与 AbML / 序列所在的列' },
    { n: 3, x: 50, y: 55, label: '逐行预览与导出：逐分子 PDF、汇总 PDF、结果 CSV、AbML 文件与 PNG 构型图' }
  ]"
/>

点击顶栏 **批量** 进入批量模式，支持两类输入源：

### 1. 表格导入（CSV / TSV / XLSX）
- **含 AbML 列的表格**：拖入 CSV、TSV 或 XLSX（读取首个工作表），选择 **ID** 与 **AbML** 列映射后点击 **渲染各行**。
- **含序列列的表格**：上传包含 `ID,Chain,Sequence` 列的表格，确认 **序列服务地址**（默认是本机服务） 后点击 **注释并渲染**。浏览器按 `ID` 自动聚合链（保持分子首次出现顺序与分子内链顺序），序列较多时会自动分批发送，同一分子的链始终在同一批里。
- 若表格同时包含 AbML 列与序列列，支持在列映射中自由切换。

### 2. 多 FASTA 文件导入
- 一次上传多个 `.fasta` / `.fa` 文件，自动以文件名主干作为分子名称。
- 若同批内出现重名或 **Append** 时与已有分子重名，系统会拒绝整批上传以防止静默覆盖。

### 逐行复核与状态分类
- **错误**：AbML 解析、校验或渲染失败（保留原文与诊断，不中断其余行）。
- **警告**：构型校验警告、值得关注的工程审查提示、导入警告、编号记录损坏或待确认的 VH / VHH 分类。状态栏先显示前 2 条，可展开查看全部。
- 点击任一分子名称可进入 **编辑器** 单独修订该行（有独立的撤销历史），返回批量后，状态和所有导出内容会同步更新。

### 批量导出产物

| 导出项 | 内容与说明 |
| --- | --- |
| **Results CSV** | 包含每行状态、规范 AbML、当前诊断、工程信息与有效导入复核项；默认输出便携 AbML，勾选 **CSV 和 AbML ZIP 包含序列** 时附加内联序列 |
| **汇总 PDF** | 首页总览目录（点击可跳转对应分子）+ 逐行详情；省去冗余警告文字以保持版面整洁 |
| **逐分子 PDF ZIP** | 每个分子生成 `<分子名>.pdf`，列出构型与可组装逐链序列（仅解析失败或 VH/VHH 待确认时显示单行提示） |
| **PNG ZIP** | 批量导出所有分子的构型图，抗原名 / 代码的显示方式和 Fc 标签与编辑器一致 |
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

## 会话文件（`.multiab.json`）

纯 AbML 文本仅携带构型与可选序列；要完整保留**分子名称、手动布局固定点、特异性显示模式、后端编号证据与工程元数据**，请使用顶栏 **导出会话** 导出 `<名称>.multiab.json`。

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

- **离线恢复**：通过顶栏 **导入会话** 或直接将 `.multiab.json` 拖入画布即可离线完整还原；同一入口也兼容直接拖入纯 AbML 文本。
- **文件名**：以分子名称命名的图片和 PDF，会自动把路径分隔符和系统保留字符替换为连字符。
