# MultiAb Toolkit

MultiAb Toolkit 用于编辑和渲染 AbML 1.3 抗体构型。浏览器支持图文联动编辑、构型摘要、SVG 和 PNG 导出，以及 CSV、TSV 和 XLSX 批量处理。批量 PDF 可直接下载，包含可点击的总览、逐条详情和错误汇总。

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

`just dev` 同时启动 Vite 和支持热重载的序列服务。打开 [开发页面](http://127.0.0.1:5173/)，用 `just dev-check` 检查两端。分开调试可运行 `just web` 和 `just api`。切换模式前停止原服务。只编辑 AbML 时可单独使用 `npm ci` 和 `npm run dev`。[构建复用与地址规则](docs/development.md#本地启动)

## 使用编辑器

左栏的 **Library** 有 35 个抗体构型，点击缩略图即可载入。也可把 AbML 粘贴到编辑框，或把导出的会话 JSON、AbML 文本文件拖到画布上打开。画布下方按重链、轻链、单域和其他四组列出结构域。选中一个域后点击类型可在其后插入，按住 Shift 可在其前插入，未选中时新建一条链。右栏随选中对象切换，显示链列表、域属性、配对、序列、注释与适用的 Fc 预设。

含退役 TCR 域的旧 AbML 会报告具体域名，编辑器保留已打开的项目。Batch 和 CLI 会在报告中保留失败行的原始 AbML 与诊断，仅为有效行生成构型图和规范化 AbML。[支持的 AbML 域](docs/abml-grammar.md)

画布上用滚轮或触控板缩放，拖动画布平移，拖动结构域可固定位置。方向键在域之间移动选择，Delete 删除，Esc 取消选择，F 适配窗口；按 `?` 查看全部快捷键。两侧面板可以收起。Editor 顶栏可导入和导出用于继续编辑的会话 JSON。导出支持 SVG、PNG、PDF，也可把图片直接复制到剪贴板粘贴进幻灯片。单图导出和复制使用浅色主题。

在 **Start from sequences** 粘贴多记录 FASTA 可自动拆链。停止注释后，输入仍保留在弹窗内。如果出现本地保存失败提示，请在离开前导出 Session JSON。

在 **Batch** 选择或直接拖入表格，选择 ID 和 AbML 列并点击 **Render rows**。XLSX 使用首个工作表，首行作为列名。停止批量注释会保留本轮已完成的分子，未完成行单独标记。结果可按通过、警告、错误或未完成筛选，点击 ID 打开该行编辑。可逐行修改构型并下载结果 CSV、图片 ZIP 或 PDF。

## 命令行批量 PDF

```bash
npm run build
```

```bash
npm run multiab -- render input.csv -o out.pdf
```

命令行支持 CSV、TSV 和 XLSX，工作簿读取首个工作表。需要指定表头时，传入 `--id-column` 和 `--abml-column`。通过 `CHROMIUM_BIN` 可指定 Chromium 可执行文件。已存在的输出文件会保留。

## 序列导入与开发

**Editor → Library** 提供 35 个可离线载入的序列构型，分为常规构型、1+1、2+1、1+1+1、2+2 和常用元件。支持两种亚类的构型提供 IgG1 和 IgG4 成对条目。默认打开带完整注释的 IgG1。构型卡片和编辑器共用固定序列及服务端生成的二硫键、交叉臂和编号证据。重链参考名统一为 IgG1、IgG1(REM) 和 IgG4。 [固定序列与成键规则](docs/antibody-engineering-qa.md#library-固定参考序列)

在 **Editor → Gallery** 查看已知抗体的构型、修饰及来源，可将参考构型加载到画布。在 **Editor → Start from sequences** 逐链粘贴序列或上传多链 FASTA，经 FastAPI/HMMER 服务解析后复核，并载入一个 AbML 分子。服务配置、测试和批量序列 API 见[序列服务](docs/stage-5-status.md)。

打开 **Editor → Sequences**，可按 N→C 方向查看每条物理链。点击 VH 或 VL 可查看模板框架和用 `X` 遮盖的三个 CDR，或通过 **Apply ASEQ** 输入实际序列。按链选择重链亚型或轻链类型后，恒定域旁会显示参考来源。结构图用色相标记特异性，用深浅区分 VH 与 VL。

在 **Modification** 中选择链、亚型和 Fc 预设可编辑相应残基。序列面板和 Help 说明二硫键相关、FcRn 相关、效应功能相关及其他改动的颜色。逐链序列可通过 **Download FASTA** 或 **Download PDF** 导出。含模板的链会标明来源。PDF 保留残基配色、中文和希腊字母，并将超长未知残基占位段折叠为长度说明。

项目目标、里程碑和系统架构见[路线图](.specs/roadmap.md)。核心 API、编辑器和批量处理的入口见[功能地图](docs/feature-map.md)。本地测试、构建和 CI 配置见[开发说明](docs/development.md)。

## 许可

项目原创代码采用 [MIT 许可证](LICENSE)。第三方依赖、字体和参考材料适用各自的许可。
