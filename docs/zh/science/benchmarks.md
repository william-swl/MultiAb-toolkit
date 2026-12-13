# 识别基准、验证覆盖与已知局限

> [!TIP]
> **TL;DR**：本页汇总 MultiAb Toolkit 默认本地参考库（23 个 HMM 模型 + EU 参考包）在公开专利与临床抗体队列上的验证表现、确定性测试覆盖范围以及当前明确已知的边界与局限。

## 默认参考库覆盖范围

随仓库分发于 `reference/default/`（约 2.2 MB，随 Git 离线可用，含 `reference.hmm`、`profiles.json`、`eu-references.json` 与 `model-manifest.json`）：
- **重链恒定区**：`IgG1`、`IgG1(REM)`（通过固定 P01857 配套 EU 包多位点匹配 `Y14737`）、`IgG4`、`IgG2`（识别）、`IgG3`（识别）及 `IgM CH1–CH4`。
- **轻链恒定区**：`Cκ`（`P01834`）以及 `Cλ1`（`P0CG04`）、`Cλ2`（`P0DOY2`）、`Cλ3`（`P0DOY3`）、`Cλ7`（`A0M8Q6` v3）五种 CL 模型。
- **可变域与单域**：`VH`、`VL`（κ/λ）、`VHH`，配合固定版本 **ANARCI** 与 **HMMER 3.4** 生成 Kabat / IMGT 编号与胚系比对。

## 核心基准验证结果

<BenchmarkBars />

| 验证队列 | 覆盖内容 | 验证结果 |
| --- | --- | --- |
| **独立全链评估（v4 冻结队列）** | 32 个分子、61 条不同全链（覆盖常规 IgG、融合蛋白、受体-Fc 与双抗） | 首次独立评估 58/61 链（29/32 分子）；修复受体-Fc 铰链与 κ VL-CL 边界并用 23 模型抗体库复跑后达 **61/61 条链、32/32 个分子**，标注精确边界 **19/19**，Fab 配对 **29/29**，61 条阴性链零误报拆分 |
| **公开拆分域阳性（MGD21，PDB `5NST`）** | 链首 250 aa 含插入域的 VH 拆分结构 | **1/1 条链、1/1 拆分组、3/3 精确边界**，Editor 用两段共用 `ASEQ` 与中间 `X` 完整还原全部 360 aa |
| **七套基准可变域 N 端边界回归** | 235 条链逐链核对 N 端与标准接头边界 | 全部 235 条链域顺序与配对 100% 一致；Blinatumomab 精确区间 7/7，Nebratamig 融合重链 14/17 |
| **真实 VHH 样本与反例回归** | Ozoralizumab（IMGT R118）、Caplacizumab（严格位点）、Envafolimab（VHH-Fc + C220S）、NbALFA（PDB `6I2G`，42/50 上下文规则）、Trastuzumab（常规 VH/VL 反例） | 全部样本均经真实 HMMER + ANARCI 端到端通过，逐段拼回原序列零残基丢失 |
| **内置 34 套 Library 快照一致性** | 34 套模板（24 条固定成熟链）经真实 `POST /v1/annotate` 复算 | CI 每次运行 `generate-library-snapshots.py --check` 逐字段比对拓扑、序列、成键与编号证据 100% 一致 |
| **Cλ 1/2/3/7 与 108 条真实轻链回归** | 4 条成熟 Cλ 参考自回归 + 9 条 λ / 99 条 κ 真实链 | 四条 λ 参考均零误报替换回归到自身；108 条真实轻链参考归属一致 |

## 明确已知的边界与局限

在解读工具输出时，请特别留意以下当前**尚未覆盖或需要人工/实验确认**的场景：

1. **IgG2 与 IgG3 恒定区**：默认库可识别并标注 `OUT-OF-SCOPE`，保留输入序列与手工声明，但**不提供**专项 Fc 工程预设、铰链逐键配对推断或 Protein A 结合推断（IgG3 长重复铰链多态性需独立核验）。
2. **IgA / IgM / IgE**：手工 AbML 与旧项目可展示与保留真实 `ASEQ`，但不支持套用 IgG 参考编号或 Fc 工程预设。
3. **非典型同种异型与 EU 插入编号**：当前除 `IgG1(REM)` 外的其他 IgG1 同种异型、以及恒定区 EU 插入位点编号尚待扩展；无法唯一定位时保留原序列并计入 `unnumbered`，不猜测编号。
4. **信号肽与末端加工**：疑似信号肽会发出 `signal_peptide` 提醒但**保留原始输入残基**，不自动裁剪；C 端 K447 缺失或 N 端焦谷氨酸化等加工原因需结合质谱等实验数据确认。
5. **通用拆分域与未建模插入**：MGD21 之外含未知短片段或未建模插入区的拆分域，输出候选后仍需人工核对边界。
6. **工程结论的实验边界**：所有二硫键预测、KiH/cFAE 异源配对、糖基化图元、Protein A/L 结合与 ADCC/CDC/FcRn 提示均为基于序列与文献规则的结构化辅助，**不能替代湿实验表征**。

## 运行本地基准工具

仓库提供离线真值评估脚本 `apps/sequence_service/benchmark.py`，接受 `ID,Chain,Sequence,Domains` 格式的 CSV 与可选标注 JSON，输出真值与模型的 SHA-256 摘要及逐链差异：

```bash
.venv/bin/python -m apps.sequence_service.benchmark path/to/truth.csv --details
```
