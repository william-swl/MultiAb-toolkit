# MultiAb Toolkit

MultiAb Toolkit 用于编辑和渲染 AbML 1.3 抗体构型。浏览器支持图文联动编辑、构型摘要、SVG 和 PNG 导出，以及 CSV、TSV 和 XLSX 批量处理。批量 PDF 可直接下载，包含可点击的总览、逐条详情和错误汇总。

## 启动 Web 编辑器

使用 `.nvmrc` 指定的 Node 和 `package.json` 指定的 npm 版本。

```bash
npm ci
```

```bash
npm run dev
```

打开 Vite 输出的本地地址。左栏的 **Library** 用缩略图列出 56 种构型，点一下即可载入；也可把 AbML 粘贴到 **AbML** 编辑框，或把导出的 SVG、AbML 文本文件拖到画布上打开。画布下方按重链、轻链、单域、TCR 分组列出结构域：选中一个域后点击类型即插入其后，按住 Shift 插入其前，未选中时新建一条链。右栏随选中对象切换，显示链列表、域属性、配对、序列、注释与适用的 Fc 预设。

画布上用滚轮或触控板缩放，拖动画布平移，拖动结构域可固定位置。方向键在域之间移动选择，Delete 删除，Esc 取消选择，F 适配窗口；按 `?` 查看全部快捷键。两侧面板可以收起。导出支持 SVG、PNG、PDF，也可把图片直接复制到剪贴板粘贴进幻灯片。单图导出和复制使用浅色主题。

在 **Batch** 选择或直接拖入表格，选择 ID 和 AbML 列并点击 **Render rows**。XLSX 使用首个工作表，首行作为列名。结果可按通过、警告、错误筛选，点击 ID 打开该行编辑。可逐行修改构型并下载结果 CSV、图片 ZIP 或 PDF。

## 命令行批量 PDF

```bash
npm run build
```

```bash
npm run multiab -- render input.csv -o out.pdf
```

命令行支持 CSV、TSV 和 XLSX，工作簿读取首个工作表。需要指定表头时，传入 `--id-column` 和 `--abml-column`。通过 `CHROMIUM_BIN` 可指定 Chromium 可执行文件。已存在的输出文件会保留。

## 序列导入与开发

在 **Editor → Gallery** 查看已知抗体的构型、修饰及来源，可将参考构型加载到画布。在 **Editor → Start from sequences** 逐链粘贴序列或上传多链 FASTA，经 FastAPI/HMMER 服务解析后复核，并载入一个 AbML 分子。服务配置、测试和批量序列 API 见[序列服务](docs/stage-5-status.md)。

核心 API、编辑器和批量处理的入口见[功能地图](docs/feature-map.md)。本地测试、构建和 CI 配置见[开发说明](docs/development.md)。

## 许可

项目原创代码采用 [MIT 许可证](LICENSE)。第三方依赖、字体和参考材料适用各自的许可。
