# 序列导入与工程编辑指南

> [!TIP]
> **TL;DR**：本页涵盖多链 FASTA 导入、序列抽屉与编号刷新、Fc 突变预设与作用范围预览、CrossMab 交换与恢复、VH/VHH 分类复核及工程审查提示的使用方法。

## 从序列开始（Start from sequences）

1. 在左侧打开 **Start from sequences**，可选择逐链粘贴氨基酸序列或直接上传多链 FASTA 文件（每一条序列代表一个物理链拷贝）。
2. 点击 **Annotate sequences**，前端将序列发送至本机 `POST /v1/annotate`（默认 `http://127.0.0.1:8274/v1/annotate`）。
3. 在导入预览中核对以下信息后再点击 **Load into Editor**：
   - **识别出的链与结构域**：包含域类型、一基闭区间坐标及暂定接头 `L` 或未识别区 `X`。
   - **结构化警告（`warnings`）与待复核项（`pending`）**：例如疑似信号肽（`signal_peptide`，保留原始残基不自动裁剪）、未识别片段、竞争配对、IgG2/IgG3 超范围提示、模糊残基（`B/Z/J/U/O/X`）及待确认的 VH/VHH 分类。
   - **成键与参考亚类证据**：常规 Fab、CrossMab 交叉臂、铰链 H–H、KiH 二硫键与参考亚类（IgG1 / IgG1(REM) / IgG4 / Cκ / Cλ1–3,7）。

> [!WARNING]
> **数据隐私提醒**：默认配置仅向本机 `127.0.0.1:8274` 发送序列。若在设置中修改了自定义注释服务 URL，请先确认该服务接收方的安全与保密边界。

## 序列抽屉（Sequences）与编号刷新

<AnnotatedShot
  src="/screenshots/sequence-drawer.png"
  alt="Sequences 序列抽屉与工程审查实景"
  caption="底部 Sequences 抽屉：浅琥珀底色 CDR 高亮、分类色突变与工程审查"
  :pins="[
    { n: 1, x: 34, y: 62, label: 'All chains / Unique 与 IMGT / Kabat 分段切换，一键下载 FASTA / PDF' },
    { n: 2, x: 27, y: 68, label: 'Engineering review：汇总 Fc 效应、FcRn、Protein A/L 与结构审查提示' },
    { n: 3, x: 56, y: 78, label: '逐域序列：浅琥珀底色标出 CDR，分类色粗体标出 LALAPG / IHH-AAA 等突变' }
  ]"
/>

打开底部 **Sequences** 抽屉即可逐链检视序列和编号：

- **视图切换**：
  - **All chains / Unique**：在所有物理链与按完整序列去重后的唯一链之间切换；若同一 Unique 组内各拷贝的域边界存在差异，界面与 FASTA 标题会明确注明。
  - **IMGT / Kabat**：切换可变区编号体系与浅琥珀底色 CDR 高亮区域（恒定区与接头沿用已缓存投影，无需重复计算）。
- **悬停查看位点**：将鼠标悬停在任意残基上，可查看物理链位置、域内位置及对应的 **EU / Kabat / IMGT** 参考坐标（含插入码，如 Kabat `44A` 或 Cλ `107A`）。
- **单域编辑与重新注释（Re-annotate）**：
  - 在 Sequences 中可直接编辑单域 ASEQ；当序列变化导致既有编号指纹失效（状态变为 `stale`）时，在 **Info → Domain** 点击 **Re-annotate** 可仅针对该域（连同所需链上下文）向 `/v1/annotate` 发起单域刷新（`format: "domain"`）。
  - 若编辑后的 `VH`/`VHH` 与导入原序列差异未超过 30%，编辑器保留序列与编号；超过阈值时先请求确认再重置。
  - **二硫键随序列位移**：在域内插入或删除非 Cys 残基时，二硫键端点按前后缀比对自动跟随位移；仅当 Cys 本身被替换或删除时才移除对应键。

## Fc 突变预设与作用范围预览

在 **Inspector → Modification** 面板中，预设按五大工程类别组织（共覆盖 **44 项核心 Fc 目录预设 + 4 项补充预设**）：

- **Disulfide（二硫键）**：`S228P`（IgG4 铰链稳定）、`KiH disulfide`（S354C/Y349C）、`C220S`、`H-upper-del`（删除 IgG1 上铰链 EU 216–220 `EPKSC`）、`VH–VL disulfide`（dsFv，Kabat 44/100 或 105/43）
- **Heterodimerization（异源二聚）**：`KiH`、`cFAE-IgG1`、`cFAE-IgG4`、`Charge pair (DD–KK)`、`Charge pair (ART-S3)`、`ZW1`、`EW-RVT`、`IgG4-R409K`
- **Effector（效应功能）**：`LALA`、`LALAPG`、`P329G`、`FALA`、`FES`、`FEA`、`DAPA`、`LALAPA`、`LALAGA`、`AEASS`、`D265A`、`N297A/Q/G`、`L235E`、`IgG4-PE`、`IgG4-PAA`、`SPLE-PG`、`PAA-PG`、`DE`、`DLE`、`GAALIE`、`GASDALIE`、`SELF`、`HEXABODY-E430G`、`HEXABODY-E345R`
- **FcRn（半衰期）**：`YTE`、`LS`、`QL`、`N434A`、`IHH-AAA`、`LPLIL`
- **Purification & Terminus（纯化与末端）**：`RF`（H435R/Y436F）、`K447del`、`GKdel`

### 精准作用域与防呆确认
- **作用域语义**：
  - 普通预设默认作用于**当前选中域**；对称预设支持选择双链；跨相邻域组合（如 `IgG4-PE`、`IHH-AAA`）仅作用于同链相邻目标；异源配对预设（`KiH`、`DD–KK`、`cFAE` 等）按配对应用，并支持在应用前或已应用列表中**逐对换向（Swap）**。
  - **原子提交与变更预览**：应用前可展开逐链残基变化预览（精确显示原残基 → 目标残基及 EU/Kabat 坐标）；单一参考亚型下自动隐藏不兼容预设，混合亚型下标记适用亚型；不会悄悄跳过失败目标。
  - **温和确认（只提示、不强行阻断）**：当操作会断开已有 Fab 键（如对已配对轻链的 IgG1 施加 `C220S` / `H-upper-del`）、覆盖非参考起点残基（长期保留 `PRESET-NON-WT` 提示）、单侧移除 `S228P` 或断开工程 KiH 键时，先弹窗确认，且支持单次 `Undo` 完整撤销。

## CrossMab 交换与恢复

在 **Modification → Fab / CrossMab** 中，对满足条件的常规 Fab 或交叉臂支持一键切换：
- 支持 **CH1–CL**、**VH–VL**、**Fab** 三种交换形态。
- **IgG1 / IgG1(REM)** 进行 CH1–CL 交换时，上铰链 `EPKSC`（EU 216–220）随 CH1 一起转移至短链，长链剩余铰链从 `DKTHT…` 接续，并自动同步 `LENGTH`、二硫键端点与编号刷新；**IgG4** 无需转移上铰链（其 Fab 键位于 CH1 EU C131）。
- 点击反向交换恢复常规 Fab 时，若序列与记录匹配，自动将 `EPKSC` 移回重链铰链起点并恢复原始会话证据。

## VH / VHH 分类复核与工程审查

- **VH / VHH 复核**：仅对存在不确定性的域（如 `contextual`、`topology`、`constant_junction` 规则触发）显示确认/切换按钮；相同序列、类型与规则的拷贝可一键批量确认或切换，保留 ASEQ 与编号映射并自动清理不再适用的配对。
- **工程审查（Engineering review）**：汇总 Protein A / Protein L、FcRn 不对称设计、效应功能目标冲突（如增强 ADCC 与静音突变并存、HexaBody 与低 CDC 冲突）、IgG4 铰链单侧 `S228P`、CH4 二硫键完整性等提示。所有审查项区分 **Warning** 与 **Info**，遵循「只提示、不拦截」原则。完整科学依据详见 [抗体工程规则详解](/zh/science/engineering-rules)。
