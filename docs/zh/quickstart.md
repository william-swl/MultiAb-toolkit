# 5 分钟快速上手

MultiAb Toolkit 是一个**在本机运行**的工作台：下载代码、装好依赖后，在浏览器里打开 `http://127.0.0.1:8274/` 使用。序列只发送到你自己电脑上的服务，不需要联网。

本页带你完成：安装 → 载入一个双抗 → 看懂 AbML → 导出图片。已经装好的读者可直接跳到[第 2 步](#第-2-步载入一个分子并导出图片)。

## 第 1 步：安装并启动

### 1.1 准备依赖

| 依赖 | 版本 | macOS | Linux（Debian / Ubuntu） | Windows |
| --- | --- | --- | --- | --- |
| Git | 任意 | `xcode-select --install` | `sudo apt install git` | 在 WSL2 中安装 |
| Node.js + npm | 26.6.0 / 11.18.0 | 用 [nvm](https://github.com/nvm-sh/nvm)，见下 | 同左 | 在 WSL2 中用 nvm |
| just | 支持 `[parallel]` 的新版 | `brew install just` | 见 [just 安装文档](https://github.com/casey/just#installation) | 在 WSL2 中安装 |
| Python | 3.12 | `brew install python@3.12` | `sudo apt install python3.12 python3.12-venv` | 在 WSL2 中安装 |
| HMMER | 3.4 | `brew install hmmer` | `sudo apt install hmmer`（需确认版本为 3.4，否则用 conda：`conda install -c bioconda hmmer`） | 在 WSL2 中安装 |

> [!NOTE]
> **Windows 用户**：请先安装 [WSL2](https://learn.microsoft.com/windows/wsl/install)，然后在 WSL2 的 Ubuntu 终端里完成下面所有步骤；浏览器仍可使用 Windows 上的 Chrome / Edge 访问 `http://127.0.0.1:8274/`。

Node 版本由仓库根目录的 `.nvmrc` 固定，用 nvm 一条命令即可切换：

```bash
nvm install   # 在项目目录内执行，自动读取 .nvmrc
```

### 1.2 获取代码并启动

```bash
git clone https://github.com/william-swl/MultiAb-toolkit.git
cd MultiAb-toolkit
just setup   # 首次运行：安装前端与 Python 序列服务依赖（需联网，只需一次）
just start   # 启动工作台
```

浏览器打开 [http://127.0.0.1:8274/](http://127.0.0.1:8274/)。之后每次使用只需在项目目录运行 `just start`。参考库（约 2.2 MB）随代码一起提供，使用时无需联网。

遇到 `hmmscan` 找不到、端口被占用等问题，见[常见问题](/zh/guide/workflow-and-faq#常见问题)。

## 第 2 步：载入一个分子并导出图片

<AnnotatedShot
  src="/screenshots/zh/editor-overview.png"
  alt="MultiAb Toolkit 编辑器界面（以 Faricimab 为例）"
  caption="编辑器界面：左侧链大纲与 AbML 源码，中间画布与构型草图，右侧信息与修饰"
  :pins="[
    { n: 1, x: 10, y: 28, label: '左侧：链大纲与 AbML 源码；构型库和参考抗体在顶部标签页' },
    { n: 2, x: 48, y: 42, label: '中间画布：点击结构域选中，拖动可调整位置；右下角为构型草图' },
    { n: 3, x: 87, y: 30, label: '右侧：信息（汇总、抗原名等）和修饰（Fc 突变、CrossMab 交换）' },
    { n: 4, x: 28, y: 97, label: '底部：序列抽屉和添加结构域' }
  ]"
/>

1. 在左侧点开 **参考抗体** 标签页，选择 **Faricimab**（一个 CrossMab 双抗），画布会立即显示它的构型。
2. 点击画布顶栏的 **复制构型图** 获取带标注 PNG，或点击右下角 **构型草图** 预览（或顶栏图标）复制无文字的透明 PNG。
3. 点击底部 **序列** 打开序列抽屉，查看每条链的序列、CDR 底色与编号，点击 **下载 PDF** 获得逐链序列 PDF。

这就是最短的完整流程。要导入你自己的序列，请看[典型工作流](/zh/guide/workflow-and-faq)。

## 第 3 步：看懂 AbML（构型的文字描述）

编辑器左侧的源码用 **AbML** 书写：每条物理链用 `|` 分隔，链内结构域用 `-` 连接。下面从最简单的开始。

### 3.1 最简 IgG1：只写结构域顺序

一条重链 `VH-CH1-H-CH2-CH3` 加一条轻链 `VL-CL`：

<AbmlPreview
  title="最简 IgG1（单链示意）"
  code="VH-CH1-H-CH2-CH3|VL-CL"
/>

### 3.2 加上配对：形成完整的对称 IgG1

用括号里的编号说明谁和谁配对（`(自身编号:配对编号)`），`{n}` 表示链间二硫键数，`.a` 表示抗原特异性 a：

<AbmlPreview
  title="对称 IgG1（两条重链 + 两条轻链）"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:13)-CH1(9:14)-H(10:14,3){1,2}-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9,10){0,1}"
/>

### 3.3 再叠加修饰：KiH CrossMab

在此基础上加上 `.b` 第二个特异性、`>`/`@` 标记的 Knob-into-Hole、`[MOD:…]` 修饰注释，就得到真实的双抗（点击 **试改 AbML** 可以改动并实时查看）：

<AbmlPreview
  title="IgG1 KiH CrossMab (CH1–CL)"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:12){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:13)-CL(9:15){1}-H(10:3){2}[LENGTH:11]-CH2(11)-CH3@*(12:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.b(13:8)-L(14)[LENGTH:2]-CH1(15:9){1}"
/>

日常使用时你几乎不用手写 AbML：从构型库或序列载入后用画布和修饰面板编辑即可。需要精确语法时看 [AbML 语法速查](/zh/abml/grammar)。

## 下一步

- 手里有一对双抗序列？→ [典型工作流与常见问题](/zh/guide/workflow-and-faq)
- 熟悉界面与快捷键 → [编辑器与工作台](/zh/guide/editor)
- Fc 突变、CrossMab 交换与审查 → [序列导入与工程编辑](/zh/guide/sequences-and-engineering)
- 一次处理很多分子 → [组装、合集、CLI 与会话](/zh/guide/batch-and-cli)
