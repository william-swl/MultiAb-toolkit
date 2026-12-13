# 5 分钟快速上手

> [!TIP]
> **目标**：在 5 分钟内完成「本地启动 → 从模板或 FASTA 载入双抗 → 应用 Fc / CrossMab 工程编辑 → 核对编号与工程审查 → 导出图片与逐链序列 PDF」完整闭环。

## 第 1 步：准备环境并启动

需要 `.nvmrc` 指定的 Node.js 26.6.0 与 npm 11.18.0，以及支持 `[parallel]` 的 `just`、Python 3.12 与 HMMER 3.4（macOS 可用 `brew install just python@3.12 hmmer` 安装后三项）。

::: code-group
```bash [首次安装与日常启动（推荐）]
just setup   # 首次安装前端与 Python 序列服务依赖
just start   # 单端口启动前端与序列服务：http://127.0.0.1:8274/
```

```bash [开发调试模式（热更新）]
just dev
# 前端 Vite：http://127.0.0.1:5173/
# 序列服务：http://127.0.0.1:8274/
```

```bash [运行健康检查]
just check      # 检查单端口模式（8274）
just dev-check  # 检查开发模式（5173 + 8274）
```
:::

打开 [http://127.0.0.1:8274/](http://127.0.0.1:8274/) 后，网页和本地序列服务共用 8274 端口，约 2.2 MB 的默认 HMMER/EU 参考库随 Git 分发，无需外网即可离线注释。

<AnnotatedShot
  src="/screenshots/editor-overview.png"
  alt="MultiAb Toolkit 编辑器实景（以 Faricimab 为例）"
  caption="MultiAb Toolkit 本地工作台实景（载入 Gallery 内置 Faricimab 双特异性 CrossMab）"
/>

## 第 2 步：认识真实的 AbML 1.3 构型

MultiAb Toolkit 采用 **AbML 1.3** 表示分子拓扑：用 `|` 分隔物理链、`-` 连接结构域、`.a`/`.b` 标抗原特异性、`(id:partners){disulfides}` 标域编号与二硫键数、`>`/`@`/`!`/`*` 标工程修饰。

下面是一个真实的 **IgG1 KiH CrossMab (CH1–CL)** 双抗示例，点击 **试改 AbML** 可直接编辑并查看实时诊断与渲染：

<AbmlPreview
  title="示例：IgG1 KiH CrossMab (CH1–CL)"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:12){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:13)-CL(9:15){1}-H(10:3){2}[LENGTH:11]-CH2(11)-CH3@*(12:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.b(13:8)-L(14)[LENGTH:2]-CH1(15:9){1}"
/>

## 第 3 步：三种快速起手路径

### 路径 A：从 Library 或 Gallery 模板出发
1. 在左侧 **Library** 从 34 个离线构型（19 张分组卡片）中选择目标构型，或通过 **Building Blocks** 追加元件到当前画布。
2. 在 **Gallery** 打开 9 个带公开序列来源的参考分子（如 Dupilumab、Faricimab、Glofitamab、Ivonescimab 等）对照成熟序列与成键注释。
3. 在右侧 **Info** 填写抗原名称，在画布顶栏切换 `.a / .b` 与抗原名显示。

### 路径 B：从多链 FASTA 序列出发
1. 点击 **Start from sequences**，粘贴或上传多链 FASTA（每条记录对应一个物理链拷贝）。
2. 点击 **Annotate sequences**，本地服务 `/v1/annotate` 将完成域切分、配对推断、EU / Kabat / IMGT 编号与 IgV 胚系比对。
3. 核对链数、结构化警告（`warnings`）与待确认项（如 VH/VHH 分类复核），确认后点击 **Load into Editor**。

### 路径 C：从表格或 CLI 批量出图
在顶栏切换到 **Batch**，拖入 CSV/TSV/XLSX 或多个 FASTA 文件，一键渲染并导出结果 CSV、PNG ZIP 与汇总/逐分子 PDF；或使用命令行：

```bash
npm run build
npm run multiab -- render input.csv -o out.pdf
```

## 第 4 步：核查工程审查与导出

1. 在 **Modification** 面板预览 Fc 突变作用范围（单域、配对、组合或全局），应用前支持查看逐链残基变化预览。
2. 打开底部 **Sequences** 抽屉查看全长与逐域序列（浅琥珀底色标出当前 IMGT 或 Kabat CDR，分类色粗体标出突变）与 **Engineering review** 工程审查提示。
3. 导出 **PNG 图像**、**逐链序列 PDF**、**FASTA** 或 **Session JSON v1（`.multiab.json`）** 以便离线复现和分享。

## 下一步阅读

- 深入了解工作台操作与快捷键：[编辑器与工作台](/zh/guide/editor)
- 掌握序列导入、Fc / CrossMab 编辑与审查：[序列导入与工程编辑](/zh/guide/sequences-and-engineering)
- 深入核对参考序列、编号绑定与科学边界：[参考序列与编号体系](/zh/science/references-and-numbering) · [抗体工程规则详解](/zh/science/engineering-rules)
