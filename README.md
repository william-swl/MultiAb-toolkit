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

打开 Vite 输出的本地地址。可从构型库打开示例，也可将 AbML 粘贴到编辑框。在画布上用鼠标滚轮或触控板缩放，拖动画布平移，拖动结构域可固定位置。编辑器支持撤销、重做和明暗主题。AbML 中的语法错误可从诊断列表定位。

在 **Batch** 导入表格，选择 ID 和 AbML 列并点击 **Render rows**。XLSX 使用首个工作表，首行作为列名。可逐行修改构型并下载结果 CSV、图片 ZIP 或 PDF。

## 命令行批量 PDF

```bash
npm run build
```

```bash
npm run multiab -- render input.csv -o out.pdf
```

命令行支持 CSV 和 TSV。需要指定表头时，传入 `--id-column` 和 `--abml-column`。通过 `CHROMIUM_BIN` 可指定 Chromium 可执行文件。已存在的输出文件会保留。

## 序列导入与开发

可选的 FastAPI/HMMER 服务支持从 FASTA 或序列 CSV 生成待复核的 AbML。服务配置、健康检查、测试命令和真值评估见[序列服务](docs/stage-5-status.md)。

核心 API、编辑器和批量处理的入口见[功能地图](docs/feature-map.md)。本地测试、构建和 CI 配置见[开发说明](docs/development.md)。
