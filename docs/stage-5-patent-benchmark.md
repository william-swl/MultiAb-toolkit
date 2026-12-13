# 阶段 5 公开全链真值评估

v4 首次独立结果为 **58/61 条链、29/32 个分子**，边界修复后的同队列回归为 **61/61 条链、32/32 个分子**。公开拆分 VH 样本 MGD21 首次检测为 **0/1**，加入 5NST 结构参考后的同样本回归为 **1/1**。

边界与铰链规则更新后，4 个公开专利分子的回归为 **8/9 条链（88.9%）**、**3/4 个分子（75%）**。这批样本在修改前的独立评估为 **7/9 条链（77.8%）**、**3/4 个分子（75%）**。阶段 5 完整验收仍待完成。[当前回归](#边界与铰链回归) · [修改前的独立结果](#独立公开专利样本)

在用于诊断和复跑的原样本上，启用 CH3 末端规则后的严格域顺序匹配为 **7/7 条链（100%）**、**3/3 个分子（100%）**。四条重链保留暂定铰链 `H`，原末端 `X` 的 1–2 个残基已暂定并入 CH3。

[真值 CSV](../apps/sequence_service/acceptance/patent-truth.csv) · [初始基线 JSON](../apps/sequence_service/acceptance/patent-baseline.json) · [铰链复跑 JSON](../apps/sequence_service/acceptance/patent-hinge-result.json) · [CH3 末端复跑 JSON](../apps/sequence_service/acceptance/patent-ch3-tail-result.json) · [模型构建脚本](../apps/sequence_service/acceptance/build_reference_profiles.py)

## 独立全链评估 v4

首次扫描前冻结 32 个分子、61 条不同成熟链和 121 条物理链。包含 29 个常规 IgG、2 个受体–Fc 同二聚体及 1 个串联 scFv。清单记录逐例公开来源、链拷贝数、排除理由、真值和模型摘要，以及未提交识别代码的文件摘要。分子 ID 和完整链与已有真值精确去重，序列家族相似性仍可能存在。

| 指标 | 首次结果 | 计分范围 |
| --- | --- | --- |
| 严格域顺序 | **58/61 条链（95.1%），29/32 个分子（90.6%）** | 包含 `X`，分子须每条链均匹配 |
| 常规 IgG | 57/58 条链，28/29 个分子 | Ramucirumab 轻链多报 `X` |
| 其他构型 | 1/3 条链，1/3 个分子 | Solitomab 完全匹配。Aflibercept 与 Etanercept 各漏报一段 `H` |
| 精确边界 | 17/17 | 原有 19 个来源标注，两条受体–Fc 链的区间因域顺序不符而跳过 |
| Fab | 29/29 | 29 个候选均匹配 |
| Fc、公共轻链、拆分域 | 均无误报 | 各项只有本队列范围内的阴性。拆分域覆盖 61 条阴性链 |

本队列侧重常规 IgG，无新公开拆分域阳性、异链 Fc 阳性、公共轻链阳性或 EU 位点真值。受体段整体以 `X` 计分，同分子相同 Fc 链的物理配对和链内 scFv 的配对超出链级配对计分范围。Abatacept 登记序列含信号肽，Zenocutuzumab 登记轻链与 v3 完全相同，两者未纳入。HMMER 3.4 以每批 64 和 7 条重跑，报告逐字节一致，输入、模型和扫描代码的摘要均吻合冻结清单。

[全链 CSV](../apps/sequence_service/acceptance/independent-full-chain-v4.csv) · [标注](../apps/sequence_service/acceptance/independent-full-chain-v4-annotations.json) · [冻结清单与逐例来源](../apps/sequence_service/acceptance/independent-full-chain-v4-manifest.json) · [首次结果](../apps/sequence_service/acceptance/independent-full-chain-v4-result.json)

## 抗体模型库回归

2026-12-01 用当前构建脚本重建 23 个抗体 HMM 和配套的 12 条 EU 参考，在原冻结真值上复跑。

| 冻结集 | 严格域顺序（链 / 分子） | 精确边界 | 关系 |
| --- | --- | --- | --- |
| v4 | 61/61 · 32/32 | 19/19 | Fab 29/29 |
| MGD21 | 1/1 · 1/1 | 3/3 | 拆分组 1/1 |

v4 和 MGD21 的原始真值与结果继续保留。下文 v2、v3 含 TCR 的评分使用当时的代码和模型库。复现历史分数时，需使用冻结清单对应的版本及模型摘要。[当前库的构建方法](#首组冻结全链真值集v1)

## 识别器回归与边界诊断（历史记录）

| 冻结集 | 严格域顺序（链） | 严格域顺序（分子） | 精确边界 |
| --- | --- | --- | --- |
| v1 | 8/8 | 3/3 | 17/17 |
| v2 | 70/74 | 31/33 | 120/175 |
| v3 | 76/79 | 34/37 | 102/172 |
| v4 | 61/61 | 32/32 | 19/19 |

本轮复跑 v1–v4 的 HMM、域映射、EU 参考、序列和标注摘要与原冻结清单一致。v4 两条受体–Fc 链的受体区均恢复到独立标注边界。识别出的暂定铰链分别为 Aflibercept 206–216、Etanercept 236–251。Ramucirumab κ 轻链第 108 位并入 CL，保留原始比对起点 109。Thera-SAbDab 的 VL 以 K107 结束，GSRS 全链下一位为 G108。该边界作为规则依据，未补进 v4 冻结边界分母。Fab 29/29，拆分域阴性仍为 61 条零候选。[v4 边界回归 JSON](../apps/sequence_service/acceptance/independent-full-chain-v4-boundary-regression.json) · [Thera-SAbDab](https://opig.stats.ox.ac.uk/webapps/sabdab-sabpred/therasabdab/therasummary/?INN=Ramucirumab) · [GSRS](https://gsrs.ncats.nih.gov/ginas/app/api/v1/substances(b904936d-4a4e-48a6-ba92-55dbe6d7fba7)?view=full)

v3 的 Fab 命中 32/40，Fc 2/4，公共轻链 2/2。三个指标均无额外候选。v3 剩余严格域顺序差异在 Brenetafusp α 链、Cibisatamab 交叉轻链、Imvotamab 融合 J 链。两条公开 Fc 漏报是 Petosemtamab 和 Xaluritamig。EU 诊断显示候选参考存在亚类歧义，且 CH3 变化未得到现行互补 KIH 或 cFAE 签名支持。Petosemtamab 的两条公共轻链关系由公共轻链字段命中，在 Fab 指标中仍计为漏报。[v3 回归 JSON](../apps/sequence_service/acceptance/independent-full-chain-v3-recognizer-regression.json)

`--diagnostics` 按域实例 ID 报告参考投影。在 v2 和 v3 的已匹配链中，投影通常与 HMM 的坐标一致。有 4 个投影可比的 IgG1 H–CH2 边界已与独立标注吻合，再按同一模型参考投影反而晚一位。IgG2 与 IgG4 的可比 CH2–CH3 位点也有不同偏移。IMGT 区分 CH2 外显子长度和 CH3 末端 CHS 的归属。本轮保留原有 EU 坐标口径，未应用统一边界偏移。[IMGT IGHG 编号与外显子说明](https://www.imgt.org/IMGTScientificChart/Numbering/Hu_IGHGnber.html)

## 公开拆分域阳性（MGD21）

5NST 的作者链 B 是含 LAIR1 插入的 MGD21 Fab 沉积重链，共 360 个残基，含表达载体来源的恒定区与纯化标签。论文图 1 补图 1B 以蓝色标出 VH 起始片段和 JH 片段。将图中序列与沉积链逐项对齐得到一基闭区间 **1–98** 和 **235–250**。第二段按论文的 JH 来源归属标注，含与插入后接头重叠的 JH 残基。两段之间的 99–234 包含 LAIR1 及侧翼，现有 AbML 域词表统一记为 `X`。本样本只核对这一条重链的拆分及间隔边界。[PDB 5NST](https://www.rcsb.org/structure/5NST) · [论文的注释序列](https://doi.org/10.7554/eLife.27311.004)

用 v4 的固定模型首次扫描，严格域顺序为 **0/1**，拆分组 **0/1**。输出 `VH X CH1 X`。服务接受前段 `VH 1–99`；后段 235–250 没有通过扫描过滤。提高扫描灵敏度后可见 `human_H` 的弱命中 234–250，偏离 JH 真值一位，且覆盖长度低于现行拆分规则的要求。现行拆分规则还要求中间存在已建模的高置信域。这个单例记录了一类漏检。[全链真值](../apps/sequence_service/acceptance/split-structure-truth.csv) · [标注](../apps/sequence_service/acceptance/split-structure-annotations.json) · [冻结清单](../apps/sequence_service/acceptance/split-structure-manifest.json) · [首次结果](../apps/sequence_service/acceptance/split-structure-result.json)

同一模型与冻结真值复跑，严格域顺序和拆分组均为 **1/1**，前段 VH、插入区和后段 VH 的边界为 **3/3**。服务只在链首模块完全匹配 5NST、前段 VH 有高置信度命中且无其他已选域与模块重叠时采用结构标注。后段保留结构来源，前段同时保留原始 HMM 比对终点 99。Editor 通过实际 HTTP 请求载入返回的 AbML，并按原顺序逐残基还原 360 个残基。该结果验证 MGD21 参考模块的导入，未知短片段仍由通用拆分规则处理。v1–v4 的计分、差异清单和输入摘要与本次修复前一致。[MGD21 回归 JSON](../apps/sequence_service/acceptance/split-structure-regression.json)

```bash
python3 -m apps.sequence_service.benchmark apps/sequence_service/acceptance/split-structure-truth.csv --annotations apps/sequence_service/acceptance/split-structure-annotations.json --details
```

## 独立全链评估 v3

首次扫描前冻结 **37 个分子、79 条不同成熟链**，对应 161 条物理链。GSRS 提供登记序列，WHO INN 资料补充域边界和装配证据。分子 ID 和完整链序列均与既有真值文件无完全重叠。队列含 26 个常规 IgG 和 11 个其他构型，允许与既有样本或参考模型有序列家族相似性。物理拷贝数另记，配对按不同序列行之间的关系计分。冻结时未设数值通过阈值。

[全链 CSV](../apps/sequence_service/acceptance/independent-full-chain-v3.csv) · [标注](../apps/sequence_service/acceptance/independent-full-chain-v3-annotations.json) · [冻结清单与逐例来源](../apps/sequence_service/acceptance/independent-full-chain-v3-manifest.json) · [首次结果与域顺序差异](../apps/sequence_service/acceptance/independent-full-chain-v3-result.json)

| 指标 | 首次结果 | 计分范围 |
| --- | --- | --- |
| 严格域顺序 | **68/79 条链（86.1%），29/37 个分子（78.4%）** | 包含 `X`，分子须每条链均匹配 |
| 常规 IgG | 50/52 条链，24/26 个分子 | 两条未匹配重链的铰链为 `X` |
| 其他构型 | 18/27 条链，5/11 个分子 | 含 CrossFab、TCR 融合、串联 scFv 和 IgM 五聚体 |
| 精确边界 | 75/128 | 185 个标注区间中有 57 个因域顺序不符跳过。已比较区间的平均起点和终点绝对误差为 0.33 和 0.34 个残基 |
| Fab / Fc / 公共轻链 | 26/40、2/4、2/2 | 已计分候选均与标注吻合。Fc 只评不同序列链之间的配对。公共轻链阳性来自 Petosemtamab |
| EU 坐标、选定变化 | 各 2/2 | Risankizumab 的两个位点。另有 3 项变化未判定 |
| 拆分域 | 79 条阴性链均无候选 | 缺少可核验的公开阳性 |

11 条域顺序差异涉及 8 个分子。Ravulizumab 和 Satralizumab 的铰链被标为 `X`。Cibisatamab 和 Xaluritamig 在短铰链或接头处分段失败。Brenetafusp 的两条 TCR 链均含额外 `X`。Dalutrafusp alfa、Simlukafusp alfa 和 Imvotamab 的非 Ig 区域旁有接头未独立识别。Fc 漏识别 Petosemtamab 和 Xaluritamig。Petosemtamab 的两条关系由公共轻链候选命中，Fab 候选指标同时记录这两条关系为漏报。

FR3 插入专利线索缺少本次可核验的全链实例和两段独立坐标，因此未纳入阳性。Xaluritamig 的间断区域为铰链，拆分域指标评估的是中断的球状域。[WO2020011868A1](https://patents.google.com/patent/WO2020011868A1/en)

原评估用当时的广覆盖库，在 HMMER 3.4 上以每批 64 条和 16 条分别运行，输出逐字节一致。首次结果的真值、标注和参考摘要均与冻结清单一致。以下命令须从当时的检出版本运行，`$workdir/broad` 指向与清单摘要一致的历史参考库。

```bash
MULTIAB_HMM_DATABASE="$workdir/broad/reference.hmm" MULTIAB_HMM_PROFILES="$workdir/broad/profiles.json" MULTIAB_EU_REFERENCE="$workdir/broad/eu-references.json" python3 -m apps.sequence_service.benchmark apps/sequence_service/acceptance/independent-full-chain-v3.csv --annotations apps/sequence_service/acceptance/independent-full-chain-v3-annotations.json --details
```

## 独立全链评估 v2

扫描前冻结 **33 个分子、74 条不同成熟链**，对应 GSRS 登记的 115 条物理链。与前三组真值的分子 ID 和全链序列均无完全重叠。登记记录提供链、拷贝数和可核对的链间连接；26 个分子有 WHO 来源，22 个分子的 52 条链有边界标注。本队列以常规 IgG 为主，未排除序列家族或建模参考之间的相似性，不代表所有治疗性抗体构型。

[全链 CSV](../apps/sequence_service/acceptance/independent-full-chain-v2.csv) · [标注](../apps/sequence_service/acceptance/independent-full-chain-v2-annotations.json) · [冻结清单与复跑命令](../apps/sequence_service/acceptance/independent-full-chain-v2-manifest.json) · [首次结果及全部差异](../apps/sequence_service/acceptance/independent-full-chain-v2-result.json)

| 指标 | 首次结果 | 计分范围 |
| --- | --- | --- |
| 严格域顺序 | **59/74 条链（79.7%）；22/33 个分子（66.7%）** | 含 `X`；分子需每条链均匹配 |
| 常规 IgG | 37/38 条链；18/19 个分子 | 其他格式为 22/36 条链、4/14 个分子 |
| 精确边界 | 88/124 | 191 个标注区间中，67 个因域顺序不符未进入边界比较；已比区间的平均起点、终点绝对误差分别为 0.17、0.19 个残基 |
| Fab / Fc / 公共轻链 | 22/33、1/7、2/2 | 公共轻链阳性仅来自一个分子；Fc 仅评异二聚体 |
| EU 坐标、选定变化 | 各 30/30 | 11 个分子。标注非穷尽，65 个变化输出中的其余 35 个未单独判定 |
| 拆分域 | 13 条公开阴性链均无预测 | 未核验公开阳性；合成阳性另由回归测试覆盖 |

主要缺口是复杂格式的域分段和链间配对。部分短铰链、CrossFab 接合处和 TCR 链多报 `X`，部分 VHH 被识别为 VH。Tebentafusp 的 `VA/CA/VB/CB` 按预期顺序出现，但两条链均因额外 `X` 未达到严格匹配。未评估 γδ TCR 或 TCR 配对。首次结果保留在上方文件中，未被覆盖。

**回归复跑（非独立）：** 随后依据这批差异新增了 Fd 末端铰链、Gly/Ser 接头加铰链拆分、VHH 后铰链、IgG1 铰链前多一个残基和链首包络支持的残基规则。同一真值复跑后，严格域顺序为 **64/74 条链、27/33 个分子**，精确边界 **90/129**，Fab 配对 **23/33**。这批样本已用于调整规则，不能再作为独立证据。仍未解决的有 IgG2 样铰链变体、TCR 恒定区起点、CrossFab 单残基接合、串联 VHH 被识别为 VH、2+1 链的 Fab 配对和非 KIH 的 Fc 配对。更多新规则需要另一批冻结的样本来评估。[回归结果](../apps/sequence_service/acceptance/independent-full-chain-v2-regression-1.json)

### 本轮识别规则回归

两轮复跑沿用冻结的真值、标注和参考库，摘要与上一轮一致。第一轮补充参考支持的铰链、短接合处和串联 VHH 识别，第二轮在满足串联 Fab 构型及 CH1 起点证据时保留双丝氨酸接头。

| v2 指标 | 上次回归 | 第一轮 | 第二轮 |
| --- | ---: | ---: | ---: |
| 严格域顺序匹配链 | 64/74 | 68/74 | 69/74 |
| 严格域顺序匹配分子 | 27/33 | 30/33 | 31/33 |
| 两端均精确的已比较边界 | 90/129 | 109/159 | 116/169 |

第二轮有 22 个已标注区间因域顺序不符而未比较。Fab、Fc、公共轻链分别命中 23/33、1/7、2/2。EU 坐标和选定变化各命中 30/30，另有 40 个变化未单独判定。已标注的公开拆分域阴性样本中仍未产生候选。v1 保持 8/8 条链、3/3 个分子和 17/17 个精确边界。[v2 第二轮结果](../apps/sequence_service/acceptance/independent-full-chain-v2-audit-regression.json) · [v1 第二轮结果](../apps/sequence_service/acceptance/independent-full-chain-v1-audit-regression.json)

尚有 Tebentafusp 的两条链和 Zanidatamab 的三条链存在未归属残基。复杂 Fab、非 KIH Fc 配对及公开拆分域阳性证据仍有缺口。两轮结果属于同一冻结集上的回归。后续冻结队列的首次计分见 [v3 独立评估](#独立全链评估-v3)。

## 首组冻结全链真值集（v1）

新集包含卡普赛珠单抗、林沃塞妥单抗和莫妥珠单抗的 8 条不同成熟链。产品专论与专利核对串联 VHH 和三丙氨酸接头。GSRS 登记的完整亚基与 WHO、FDA 或 EMA 资料核对两种双抗的域和链关系。林沃塞妥单抗的两份相同轻链合并为一个序列记录，物理拷贝数另列。真值与标注先于扫描冻结，分子 ID 和全链序列均与已有两个回归集无重叠。来源定位和 SHA-256 见清单。[真值 CSV](../apps/sequence_service/acceptance/independent-full-chain-v1.csv) · [标注](../apps/sequence_service/acceptance/independent-full-chain-v1-annotations.json) · [冻结清单](../apps/sequence_service/acceptance/independent-full-chain-v1-manifest.json)

| 指标 | 首次独立评估 | 同集回归复跑 |
| --- | ---: | ---: |
| 完整域顺序，链 | 5/8 | 6/8 |
| 完整域顺序，分子 | 1/3 | 2/3 |
| 域边界，两端均精确 | 8/8，跳过 9 | 11/11，跳过 6 |
| Fc 配对关系 | 0/2 | 1/2 |
| 公共轻链关系 | 0/2 | 2/2 |
| Fab 配对关系 | 0/2 | 0/2 |

首次评估暴露了短多丙氨酸接头、常规 VH 与 VHH 的竞争，以及近似 EU 参考压制 KIH 证据的问题。规则调整后的复跑保留同一组真值和模型摘要。林沃塞妥单抗的两处铰链仍为 `X`，其非 KIH Fc 关系未识别。莫妥珠单抗的 Fc KIH 候选与标注吻合，但两个常规 Fab 臂各有多条互补候选，当前规则没有输出 Fab 边。卡普赛珠单抗的串联 VHH 未触发拆分域。公开拆分域阳性、TCR 和 EU 位点还缺独立数据。[首次结果](../apps/sequence_service/acceptance/independent-full-chain-v1-result.json) · [回归复跑结果](../apps/sequence_service/acceptance/independent-full-chain-v1-rerun.json)

当前广覆盖库在扩展库上增加 λ2 和由三条公开结构参考构建的 VHH 模型。手动构建时，将 P0DOY2 的 UniProt JSON 及 1MEL、3K1K、4KRL 的 RCSB FASTA 按 accession 或 PDB 标识保存到 `$broad_refs`。VHH 参考使用 `alpaca_H` 作比对引导，训练序列来自构建脚本固定的实体和切片。脚本校验完整参考摘要。以前的广覆盖库还包括 TCR 模型，其摘要记录在历史冻结清单中。[构建脚本](../apps/sequence_service/acceptance/build_reference_profiles.py) · [RCSB 1MEL](https://www.rcsb.org/structure/1MEL) · [RCSB 3K1K](https://www.rcsb.org/structure/3K1K) · [RCSB 4KRL](https://www.rcsb.org/structure/4KRL)

```bash
python3 apps/sequence_service/acceptance/build_reference_profiles.py "$anarci_hmm" "$uniprot_refs" "$workdir/broad" --extended-refs "$extended_refs" --broad-refs "$broad_refs"
```

```bash
MULTIAB_HMM_DATABASE="$workdir/broad/reference.hmm" MULTIAB_HMM_PROFILES="$workdir/broad/profiles.json" MULTIAB_EU_REFERENCE="$workdir/broad/eu-references.json" python3 -m apps.sequence_service.benchmark apps/sequence_service/acceptance/independent-full-chain-v1.csv --annotations apps/sequence_service/acceptance/independent-full-chain-v1-annotations.json --details
```


本轮用同一组真值复测。林沃塞妥单抗两条重链的铰链均恢复，严格域顺序为 **8/8 条链、3/3 个分子**，已标注的 **17/17 个边界**两端完全匹配。Fc 为 **1/2**，公共轻链为 **2/2**，Fab 为 **0/2**。林沃塞妥单抗的 Fc 和莫妥珠单抗的两个 Fab 仍待解析。[铰链修复后的回归结果](../apps/sequence_service/acceptance/independent-full-chain-v1-hinge-regression.json)

## 边界与铰链回归

原先的两个专利集合均作为当前版本的回归集。初始 3 个分子保持 **7/7 条链、3/3 个分子**。原独立集提高到 **8/9 条链、3/4 个分子**，原模型和扩展模型的成绩相同。分别以每批 64 条和 1 条复跑，两种模型各自的结果逐字节一致。[原模型回归 JSON](../apps/sequence_service/acceptance/patent-junction-regression.json) · [扩展模型回归 JSON](../apps/sequence_service/acceptance/patent-extended-regression.json)

法瑞西单抗 ANG2 重链现为 `VH CL H CH2 CH3`。`CL` 的包络支持将起点从 131 移到 130，237–247 位的间隔与 IgG1 铰链参考后段匹配。ANG2 轻链仍为 `VL X CH1 X`。`VL` 的包络支持延长至 109 位，110 位仍缺少域归属证据。209–213 位命中 IgG1 铰链前缀，保留 `X` 并报告铰链片段候选。七个分子的 AbML 均通过严格校验，16 条链的 `ASEQ` 重组均恢复完整输入序列。

补充真值由下节的专利构型及序列区间导出。贝林妥欧单抗 **5/7 个区间**两端均正确，起点与终点的平均绝对误差各为 **1/7 个残基**。法瑞西单抗两组 Fab 候选均与专利配对一致。这里的边界样本来自一个分子，配对评分也只覆盖一个分子。[边界与 Fab 配对真值 JSON](../apps/sequence_service/acceptance/patent-holdout-annotations.json)

Thera-SAbDab 可用于按分子格式和审批状态筛选候选，并核对可变域身份。该来源提供的是可变域序列。完整恒定区、接头、链关系及边界仍需借助公开全链资料单独标注。本页新冻结集使用监管与登记记录提供的完整链。[Thera-SAbDab 说明](https://opig.stats.ox.ac.uk/webapps/sabdab-sabpred/therasabdab/about) · [来源论文](https://doi.org/10.1093/nar/gkz827)

按下文构建原模型后复跑。扩展模型将环境变量指向 `$workdir/extended` 的对应文件。

```bash
MULTIAB_HMM_DATABASE="$workdir/models/reference.hmm" MULTIAB_HMM_PROFILES="$workdir/models/profiles.json" python3 -m apps.sequence_service.benchmark apps/sequence_service/acceptance/patent-holdout-truth.csv --annotations apps/sequence_service/acceptance/patent-holdout-annotations.json --details
```

## 独立公开专利样本

本次使用与原样本不同的 4 个分子和 9 条唯一全长链。真值域顺序在扫描前冻结，并复用原回归的识别代码、HMM 库、域映射和严格计分规则。这里的独立性指样本未用于前一轮诊断与规则调整。分子级匹配要求其所有唯一链的完整域顺序相同，预测中的 `X` 也参与计分。[独立真值 CSV](../apps/sequence_service/acceptance/patent-holdout-truth.csv) · [独立结果 JSON](../apps/sequence_service/acceptance/patent-holdout-result.json)

| 分子 | 链匹配 | 分子匹配 | 专利与序列定位 |
| --- | ---: | ---: | --- |
| 纳武利尤单抗（nivolumab） | 2/2 | 1/1 | SEQ ID NO 2（重链，440 aa）、3（轻链，214 aa）。[US20170209574A1](https://patents.google.com/patent/US20170209574A1/en) |
| 帕博利珠单抗（pembrolizumab） | 2/2 | 1/1 | SEQ ID NO 12（重链，447 aa）、14（轻链，218 aa）。[US20220054472A1](https://patents.google.com/patent/US20220054472A1/en) |
| 法瑞西单抗（faricimab） | 2/4 | 0/1 | `[0086]`–`[0089]`，SEQ ID NO 1–4（463、453、213、214 aa）。ANG2 臂的 CH1/CL 互换由另一公开文本 `[0125]`–`[0130]` 核对。[WO2025128706A1](https://patents.google.com/patent/WO2025128706A1/en) · [EP3749359A1](https://patents.google.com/patent/EP3749359A1/en) |
| 贝林妥欧单抗（blinatumomab） | 1/1 | 1/1 | 物理页 20–22 的 SEQ ID NO 1（498 aa）；四个可变域由 SEQ ID NO 5、3、7、9 依序核对。[US20220204620A1 PDF](https://patentimages.storage.googleapis.com/01/93/c2/4c0380bf14714c/US20220204620A1.pdf) |
| **合计** | **7/9（77.8%）** | **3/4（75%）** | |

两条不匹配链的预测坐标为一基闭区间。

| 法瑞西单抗链 | 真值 | 预测 | 预测 `X` 区间 |
| --- | --- | --- | --- |
| ANG2-HC | `VH CL H CH2 CH3` | `VH X CL X CH2 CH3` | `VH` 与 `CL` 之间的 130，以及 `CL` 与 `CH2` 之间的 237–247 |
| ANG2-LC | `VL CH1` | `VL X CH1 X` | `VL` 与 `CH1` 之间的 109–110，以及链末端的 209–213 |

两条链都识别出了互换后的恒定域。该次独立评估使用的铰链规则只检查 `CH1` 与 `CH2` 之间的间隔，ANG2 重链的 `CL` 与 `CH2` 之间因此未分配 `H`。四个分子的输出均通过严格 AbML 校验，按 `ASEQ` 逐链重组可恢复全部输入残基，预测区间连续覆盖全链。

域顺序匹配允许边界偏移。贝林妥欧单抗第三个可变域的专利参考区间为 256–374，预测为 257–374，前面的接头因此多含一个残基。本次比例也只描述这四个分子，配对、拷贝数和抗原特异性均未计分。

按下文重建模型后，在项目根目录复跑。以每批 64 条和每批 1 条执行时，输出 JSON 逐字节一致。结果 JSON 记录了真值 CSV、HMM 库及域映射的 SHA-256。识别代码与计分脚本的 SHA-256 在扫描前后均一致。

```bash
MULTIAB_HMM_DATABASE="$workdir/models/reference.hmm" MULTIAB_HMM_PROFILES="$workdir/models/profiles.json" python3 -m apps.sequence_service.benchmark apps/sequence_service/acceptance/patent-holdout-truth.csv --details
```

## 原样本与真值依据

| 已上市分子 | 专利序列定位 | 唯一链数 | 分子中的实际链组成 |
| --- | --- | ---: | --- |
| 曲妥珠单抗（trastuzumab） | [US20230241242A1](https://patents.google.com/patent/US20230241242A1/en) `[0391]`，SEQ ID NO 1（轻链，214 aa）、2（重链，450 aa） | 2 | 同一重链两条、同一轻链两条 |
| 帕妥珠单抗（pertuzumab） | [US20230241242A1](https://patents.google.com/patent/US20230241242A1/en) `[0392]`，SEQ ID NO 3（轻链，214 aa）、4（重链，449 aa） | 2 | 同一重链两条、同一轻链两条 |
| 艾美赛珠单抗（emicizumab） | [US20210189006A1 PDF](https://patentimages.storage.googleapis.com/6f/be/a2/b3581bae7a62b7/US20210189006A1.pdf)，物理页 15–18，SEQ ID NO 10（Q499-z121，448 aa）、11（J327-z119，444 aa）、12（L404-k，214 aa） | 3 | 两种重链各一条、同一公共轻链两条 |

CSV 按分子记录不同的链序列，另记实际拷贝数。域顺序标签在扫描前按公开构型赋值。常规 IgG 和 IgG 样式双抗的全长重链标为 `VH CH1 H CH2 CH3`，轻链标为 `VL CL`。曲妥珠单抗和帕妥珠单抗的产品说明书第 11 节提供分子身份，帕妥珠单抗的 IgG1 亚类另有文献支持。艾美赛珠单抗的共同轻链与两种重链由 `[0017]` 核对，IgG4 双抗身份见 `[0070]`。 [Herceptin](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=492dbdb2-077e-4064-bff3-372d6af0a7a2) · [Perjeta](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=17f85d17-ab71-4f5b-9fe3-0b8c822f69ff) · [帕妥珠单抗亚类](https://pmc.ncbi.nlm.nih.gov/articles/PMC12454936/) · [EP3449940A1 PDF](https://patentimages.storage.googleapis.com/59/5d/05/a9e11ac6087716/EP3449940A1.pdf)

艾美赛珠单抗的序列来自 ST.25 清单。提取时将 PDFKit 读成 `Gin` 的 `Gln` 统一转为 `Q`，并核对 SEQ ID NO 10–15 的残基数与专利声明长度一致。可变区 SEQ ID NO 13、14、15 分别与对应全长链 10、11、12 的前 123、119、107 个残基逐一一致。曲妥珠单抗和帕妥珠单抗序列按专利 HTML 转录，仅去除排版换行。 [US20210189006A1 PDF](https://patentimages.storage.googleapis.com/6f/be/a2/b3581bae7a62b7/US20210189006A1.pdf) · [US20230241242A1](https://patents.google.com/patent/US20230241242A1/en)

## 计分与差异

严格比较注释输出的完整域类型顺序。所有 `X` 保留参与比较，包括链末端短片段。一个分子的每条唯一链必须全部匹配，分子才记为匹配。下表中的位置为预测输出的一基闭区间。

| 分子 | 链匹配 | 分子匹配 | 暂定 `H` | CH3 暂定末端延伸 |
| --- | ---: | ---: | --- | --- |
| 曲妥珠单抗 | 2/2 | 1/1 | HC 219–234 | HC 449–450 |
| 帕妥珠单抗 | 2/2 | 1/1 | HC 218–233 | HC 448–449 |
| 艾美赛珠单抗 | 3/3 | 1/1 | Q499-z121 222–234，J327-z119 218–230 | Q499-z121 448，J327-z119 444 |

四条重链的真值均为 `VH CH1 H CH2 CH3`。初始基线输出 `VH CH1 X CH2 CH3 X`，铰链复跑输出 `VH CH1 H CH2 CH3 X`，本次输出 `VH CH1 H CH2 CH3`。本次逐链核对了 `ASEQ` 重组后的完整序列及坐标连续性，三个分子的 AbML 通过严格校验。三条艾美赛珠单抗链的预测可变区终点与专利可变区长度一致。当前真值只提供域顺序和这三个独立可变区参考，未对其他域的边界计分。分子级指标也不衡量配对、拷贝数和抗原特异性。样本只覆盖两例常规 IgG 和一例 IgG 样式双抗，三例的比例仅用于描述本次样本。

## 独立模型与复跑

如已安装 HMMER，可用[下载与构建脚本](../apps/sequence_service/acceptance/fetch_reference_profiles.py)在本地重建扩展参考库。脚本下载固定的公开模型和记录，校验参考摘要，不提交待分析的序列。最后一个参数必须是尚不存在的目录。

```bash
python3 -m apps.sequence_service.acceptance.fetch_reference_profiles --coverage broad ./broad-models
```

可变区使用 ANARCI `2026.2.13.2` wheel 中 `anarci/dat/HMMs/ALL.hmm` 的 `human_H`、`human_K`、`human_L`。wheel SHA-256 为 `8f88d49857abc2c5427c6cc903ebdac7b35e6636635eaa9d60bd8f0d4e7d14b7`。只提取了模型成员。 [ANARCI wheel](https://files.pythonhosted.org/packages/1e/50/1345543216a281cab84030a73ee4918b87e7249679926392d8fa44cb9420/anarci-2026.2.13.2-py3-none-any.whl) · [ANARCI 论文](https://pmc.ncbi.nlm.nih.gov/articles/PMC4708101/)

常量域用人 IgG1、IgG4 和 κ 轻链的 UniProt 公共参考，各片段单独构建 HMM。构建脚本固定输入序列摘要及参考区间。专利链未用于建模或调整阈值。药物的恒定区与这些人参考本身高度相似，样本也没有覆盖 λ 恒定区、CH4、铰链模型或 TCR。 [P01857 JSON](https://rest.uniprot.org/uniprotkb/P01857.json) · [P01861 JSON](https://rest.uniprot.org/uniprotkb/P01861.json) · [P01834 JSON](https://rest.uniprot.org/uniprotkb/P01834.json)

将 wheel 中的 `ALL.hmm` 和三个 UniProt JSON 下载到本地，设置 `anarci_hmm` 为模型文件路径，`uniprot_dir` 为三个 JSON 所在目录。以下命令在项目根目录运行，使用 HMMER 3.4。

```bash
workdir=$(mktemp -d)
python3 -I apps/sequence_service/acceptance/build_reference_profiles.py "$anarci_hmm" "$uniprot_dir" "$workdir/models" --coverage original
```

```bash
MULTIAB_HMM_DATABASE="$workdir/models/reference.hmm" MULTIAB_HMM_PROFILES="$workdir/models/profiles.json" python3 -m apps.sequence_service.benchmark apps/sequence_service/acceptance/patent-truth.csv --details
```

初始基线曾通过重建数据库并改用每批 1 条复现。铰链与 CH3 末端两次复跑均验证了每批 64 条和每批 1 条的输出逐字节一致。三份结果的真值、HMM 数据库和域映射 SHA-256 均一致。由于本样本用于定位并修正铰链和末端差异，100% 是已知样本的回归结果。

当前规则检查高置信度的 `CH1` 或 `CL` 与 `CH2` 之间的间隔。IgG1 和 IgG4 参考允许上游截短，保留原参考的核心基序和 `CH2` 侧端点，总长度至少 10 个残基。未截短时允许两处替换，截短时允许一处。IgG2 和 IgG3 目前要求与整段参考一致。命中输出暂定 `H`、`LENGTH` 和 `ASEQ`。[P01857](https://www.uniprot.org/uniprotkb/P01857/entry) · [P01861](https://www.uniprot.org/uniprotkb/P01861/entry)

可选扩展库增加人 IgG2/IgG3 的 CH1–CH3、λ1 CL 和 IgM 的 CH1–CH4。IgG2/IgG3 的 Fc 区间按原 IgG1 模块端点对齐，IgM 使用 UniProt 的域区间。系统用四条恒定区参考本身做了扫描自检。新增参考在独立临床样本上的准确率仍待测量。[P01859](https://rest.uniprot.org/uniprotkb/P01859.json) · [P01860](https://rest.uniprot.org/uniprotkb/P01860.json) · [P0CG04](https://rest.uniprot.org/uniprotkb/P0CG04.json) · [P01871](https://rest.uniprot.org/uniprotkb/P01871.json)

将四个新增 JSON 保存到 `extended_dir`。两次构建均使用上文固定版本的 ANARCI 和 HMMER。

```bash
python3 -I apps/sequence_service/acceptance/build_reference_profiles.py "$anarci_hmm" "$uniprot_dir" "$workdir/extended" --extended-refs "$extended_dir"
```

CH3 末端延伸只检查最后一个高置信度 CH3 命中，要求 `SLSLS` 锚点完整落在命中内，且锚点至链末端匹配 `SLSLS[PL](GK?)?`。IgG1/IgG4 分泌型参考的末端为 `GK`，规则也接受无 `K` 或无 `GK` 的形式。这里的 CH3 表示 AbML 的 Fc 末端模块，包含识别出的短分泌型尾段。其他末端仍输出 `X`。延伸段写入同一个 `ASEQ`，另用 `terminal_extension` 报告暂定区间，HMM 的 E-value 和覆盖率仍描述原命中。 [P01857-1](https://www.uniprot.org/uniprotkb/P01857/entry#sequences) · [P01861-1](https://www.uniprot.org/uniprotkb/P01861/entry#sequences) · [IMGT 人 IgG 恒定区位置表](https://www.imgt.org/IMGTeducation/Tutorials/IGandBcells/_UK/IGproperties/Tableau3.html)

## 与 API 共用最终识别的回归

HMMER 按批扫描，域边界、VHH 复判和配对按整分子执行，与 `POST /v1/annotate` 共用 `finalize_annotations`。`--diagnostics` 记录原始 HMM 命中和最终域，评分仍取最终结果。每批 1 和 64 条链得到相同分数、边界和配对。真实服务测试核对 6I2G 链 A 第 3–124 位为 VHH、ozoralizumab 为 `VHH L VHH L VHH`，并以 trastuzumab VH 作对照。[6I2G](https://www.rcsb.org/structure/6I2G) · [API 对照测试](../apps/sequence_service/test_api.py)

本次用同一默认模型比较原 benchmark 的首轮识别和 API 最终识别。v2 剔除 Tebentafusp 两条链，v3 剔除 Brenetafusp 两条链，并同时去掉相应标注条目，以适配当前域词表。冻结原文件及其历史成绩按原方法保留。

| 输入 | 域顺序精确，链（首轮 → 最终） | 域顺序精确，分子（首轮 → 最终） |
| --- | ---: | ---: |
| [专利初始样本](../apps/sequence_service/acceptance/patent-truth.csv) | 7/7 → 7/7 | 3/3 → 3/3 |
| [专利留出样本](../apps/sequence_service/acceptance/patent-holdout-truth.csv) | 8/9 → 8/9 | 3/4 → 3/4 |
| [全链 v1](../apps/sequence_service/acceptance/independent-full-chain-v1.csv) | 5/8 → 6/8 | 1/3 → 2/3 |
| [全链 v2](../apps/sequence_service/acceptance/independent-full-chain-v2.csv) | 61/72 → 63/72 | 25/32 → 27/32 |
| [全链 v3](../apps/sequence_service/acceptance/independent-full-chain-v3.csv) | 68/77 → 68/77 | 28/36 → 28/36 |
| [全链 v4](../apps/sequence_service/acceptance/independent-full-chain-v4.csv) | 59/61 → 59/61 | 30/32 → 30/32 |
| [5NST 拆分域样本](../apps/sequence_service/acceptance/split-structure-truth.csv) | 1/1 → 1/1 | 1/1 → 1/1 |

v1 新匹配 caplacizumab，v2 新匹配 envafolimab 和 ozoralizumab。默认库可用模型与历史评分所用的扩展或广覆盖模型不同。

默认 HMM 的 SHA-256 为 `8bd0636e2f2de8282785bbe98647992e2284bb70a31c612a7b097f2a2ea81830`，缓存在 ANARCI 中的 HMM 为 `60051f5a838704eb97fe39488f23894aa335ddadd24ad72b241f6e1cea6829ee`。配置与证据的摘要分别为 profile map `a92055cbb1d3805073f96ba04866aae10b968443efdca08096317d7efff73672` 和 EU reference `012a9c634bd4c016edbb6ccbba56dbd2e65b1cc8179bf5151b504ec13fe6dd65`。按表格顺序，实际输入 CSV 的 SHA-256 如下。

```text
7465e1ef030d0f6d49f729dcab512954f16e5c45b70f7e2a9af1eb9653584f28
48662a86df893ba2a08776cd71b2765bd04fc9af1f192de11102cea3e1f5d2d1
ccaf652f3f3b983ac690e3850b6aa46ed0be354837471d6eca004ebfbc13adef
c3bf549ee5257cb5c2a7c48dc2bab8606df796927dc357acef84a2eff6540c4d
a6cb55e9edd551f8b0d386c75f91a6c3f408018b6da54ef1554c49d8f3818014
53437ec7816747ac8caf9cec399cbc66c17c7211f7d13153d17016dc4b3f802d
8dff8402e38f4e669b1dda55216c79b899d0b0c118f088c6a51d85e856e4f41b
```

## 可变域 N 端与标准接头边界回归

在基线 `3582d8a` 与修复后版本上，使用同一套历史模型和冻结真值复跑。历史 HMM 的 SHA-256 为 `8bd0636e2f2de8282785bbe98647992e2284bb70a31c612a7b097f2a2ea81830`，各数据集的参考文件摘要见[冻结回归记录](../apps/sequence_service/acceptance/variable-nterm-linker-boundary-regression.json)。当前默认库的摘要不同，复现本表需使用历史版本。沿用当前域词表，v2 排除 Tebentafusp、v3 排除 Brenetafusp，各移除两条 TCR 链及对应的分子标注。使用 `python -m apps.sequence_service.benchmark <truth.csv> --annotations <annotations.json> --details --diagnostics`，将 `MULTIAB_HMM_DATABASE`、`MULTIAB_HMM_PROFILES` 与 `MULTIAB_EU_REFERENCE` 分别指向本地 `reference.hmm`、`profiles.json` 与 `eu-references.json`。专利初始样本省略 `--annotations`。快照记录实际输入摘要、坐标和配对计分。[回归快照](../apps/sequence_service/acceptance/variable-nterm-linker-boundary-regression.json)

| 输入 | 域顺序精确，链 | 域顺序精确，分子 | 精确区间，修复前 → 修复后 |
| --- | ---: | ---: | ---: |
| 专利初始样本 | 7/7 | 3/3 | 无区间标注 |
| 专利留出样本 | 8/9 | 3/4 | 5/7 → 7/7 |
| 全链 v1 | 6/8 | 2/3 | 11/11 → 11/11 |
| 全链 v2 | 63/72 | 27/32 | 100/149 → 100/149 |
| 全链 v3 | 68/77 | 28/36 | 98/159 → 102/159 |
| 全链 v4 | 59/61 | 30/32 | 18/18 → 18/18 |
| 5NST 拆分域样本 | 1/1 | 1/1 | 3/3 → 3/3 |

按一基闭区间比较全部 235 条链。贝林妥欧单抗的 VH 起点从第 257 位移至第 256 位，恢复首位 D 并保留完整单重复 G4S 接头。Nebratamig 融合重链的两处 VH 起点从 134、260 移至 132、257，分别恢复 RS 与 QSV。该链精确区间从 10/17 升至 14/17，起点和终点的绝对误差总和各从 7 降至 2 个残基。其余 233 条链的最终区间相同。全部链的域顺序、HMM 命中、配对结果和拆分域计分一致。修复针对这批已见样本，属于回归验证。[边界规则与测试](antibody-engineering-qa.md#可变域-n-端与接头边界)
