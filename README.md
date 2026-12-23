# MultiAb Toolkit

[English](README.en.md) · [文档站（GitHub Pages）](https://william-swl.github.io/MultiAb-toolkit/zh/) · [5 分钟快速上手](docs/zh/quickstart.md) · [使用指南](docs/zh/guide/editor.md) · [路线图](.specs/roadmap.md)

用 AbML 1.3 或氨基酸序列绘制抗体构型，复核结构域、编号和工程改动，再导出图片、逐链序列或批量报告。界面支持中英文。默认配置在本机处理序列，改用自定义注释地址时请先确认数据的接收方。

## 本地运行

安装 `.nvmrc` 和 `package.json` 指定的 Node.js、npm，以及支持 `[parallel]` 的 just、Python 3.12 和 HMMER 3.4。macOS 可用 `brew install just python@3.12 hmmer` 安装后三项。在仓库根目录运行以下命令。

```bash
just setup   # 首次安装依赖，需要联网
just start   # 日常启动
```

打开 [本地编辑器](http://127.0.0.1:8274/)。网页和序列服务共用 8274 端口。可在另一终端运行 `just check`，在启动终端按 Ctrl+C 停止。

`git pull` 后重新运行 `just start`，提交变化时自动重建前端。若依赖有更新，先运行 `just setup`。约 2.2 MB 的[默认参考库](reference/default/README.md)随 Git 分发。

需要自定义库时运行 `MULTIAB_MODEL_DIR=/path/to/models just start`。单独设置的 `MULTIAB_HMM_DATABASE`、`MULTIAB_HMM_PROFILES` 和 `MULTIAB_EU_REFERENCE` 优先。维护者更新参考库的步骤见[模型说明](reference/default/README.md#maintainer-refresh)。

## 开发调试

`just dev` 同时启动 Vite 和支持热重载的序列服务。打开 [开发页面](http://127.0.0.1:5173/)，用 `just dev-check` 检查两端。分开调试可运行 `just web` 和 `just api`。切换模式前停止原服务。只编辑 AbML 时可单独使用 `npm ci` 和 `npm run dev`。[本地启动与架构](docs/zh/dev/setup-and-architecture.md)

### 提交时自动更新版本

本地提交钩子默认把版本的 patch 加 1，同步根包、Web、Core 的 `package.json` 和 `package-lock.json`。单次需要升 minor 时执行 `MULTIAB_BUMP=minor git commit ...`，patch 归零，下一次提交恢复默认。版本以 `HEAD` 为基准，提交被拦截后重试不会重复递增，从 minor 改回默认重试也会按 patch 重算。首次克隆后执行 `git config core.hooksPath .githooks` 启用钩子。钩子只在本机生效，不打标签也不发布。工作区或暂存区的版本不是由 `HEAD` 推出时会报错并停止，`git commit --amend` 会再递增一次。

## 使用工作台

### 从构型库或参考抗体出图

在 **编辑** 页打开 **构型库**，从 42 个离线条目（24 张构型卡，卡内切换 IgG1 / IgG4）中选择完整构型，或用 **常用元件** 追加结构域。**参考抗体** 提供 9 个带公开来源的临床与研究分子。拖动结构域调整布局，在 **信息** 编辑靶点名。按 `F` 适应画布，按 `?` 查看快捷键与图例。可一键复制带标注 PNG 构型图或无文字的透明 **构型草图**，或在底部 **序列** 抽屉导出 FASTA 与逐链序列 PDF。

### 从序列复核与工程编辑

在画布顶栏点击 **从序列导入**，粘贴多链 FASTA 并点 **注释序列**。核对链数、未识别片段与待确认项后点 **载入编辑器**。在右侧 **修饰** 面板按分组应用 Fc 突变或 CrossMab 交换并预览逐链残基变化；在 **序列** 抽屉核对编号、CDR 着色与警告级工程审查。通过顶栏 **会话 → 导出会话** 保存包含全工作区状态的 v3 会话文件。

### 组装与合集批量处理

在 **组装** 页选择槽位兼容的构型并绑定特异性结合单元，可一键 **组装至合集** 生成多个候选分子。在 **合集** 页拖入多个 FASTA 文件或 CSV / TSV / XLSX 表格，渲染示意图并按来源或状态筛选；点分子名或示意图可进编辑器微调，每行提供重命名与单分子 PDF 图标。批量导出支持 **FASTA · 唯一链**、**合并序列 PDF** 和嵌入构型草图、`Modifications` 及动态 `Unique chain 1 … N` 列的 **汇总 Excel（.xlsx）**。[组装、合集与 CLI 指南](docs/zh/guide/batch-and-cli.md)

## 命令行批量 PDF

将下列内容保存为 `input.csv`，在仓库根目录执行构建和导出命令。

```csv
ID,AbML
Fab,VH.a(1:3)[ANTI:VEGF]-CH1(2:4)|VL.a(3:1)-CL(4:2)
```

```bash
npm run build
```

```bash
npm run multiab -- render input.csv -o out.pdf
```

命令行支持 CSV、TSV 和 XLSX，工作簿读取首个工作表。需要指定表头时，传入 `--id-column` 和 `--abml-column`。通过 `CHROMIUM_BIN` 可指定 Chromium 可执行文件。已存在的输出文件会保留。

## 序列导入与开发

| 任务 | 入口 |
|---|---|
| 5 分钟端到端入门与本地启动 | [快速上手](docs/zh/quickstart.md)（[EN](docs/en/quickstart.md)） |
| 编辑器界面、构型库 / 参考抗体、序列抽屉与组装/合集/CLI | [编辑器指南](docs/zh/guide/editor.md) · [序列与工程](docs/zh/guide/sequences-and-engineering.md) · [组装、合集与 CLI](docs/zh/guide/batch-and-cli.md) |
| 编写 AbML 1.3、修饰符与二硫键校验 | [AbML 1.3 语法规范](docs/zh/abml/grammar.md) |
| 核对参考序列、编号绑定、CrossMab/Fc 规则与基准 | [参考与编号](docs/zh/science/references-and-numbering.md) · [工程规则](docs/zh/science/engineering-rules.md) · [基准与局限](docs/zh/science/benchmarks.md) |
| 配置序列服务、HTTP API、测试与文档站 | [开发与架构](docs/zh/dev/setup-and-architecture.md) · [序列服务 API](docs/zh/dev/sequence-api.md) |
| 内部功能与门禁验收索引 | [功能地图](.specs/feature-map.md) |

## 许可

项目原创代码采用 [MIT 许可证](LICENSE)。第三方依赖、字体和参考材料适用各自的许可。参阅[默认模型来源与许可](reference/default/README.md)。
