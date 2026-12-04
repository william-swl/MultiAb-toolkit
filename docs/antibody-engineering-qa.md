# 抗体工程问答：怎样判断结构图画对了？

本文给出人 IgG1 / IgG4 的参考规则和当前软件覆盖。读图时先确定物理链、构建体及线条所代表的证据。下面的对照表记录了首轮审计发现的缺口。

## 当前测试能发现什么？

首轮审计记录为 224 项 Vitest 和 42 项 Python 测试。随后加入了直接核对端点的回归。核心测试读取两臂的 SVG 坐标，Editor 浏览器测试切换亚型并撤销，Batch 浏览器测试再从下载的 PDF 读取矢量线段。内置库构型均执行重叠、越界和确定性渲染检查。[核心测试](../packages/core/src/abml-render.test.ts) · [Editor 验收](../scripts/verify-editor-browser.mjs) · [Batch 验收](../scripts/verify-batch-browser.mjs)

| 问题 | 现有断言 | 尚能漏过的错误 |
|---|---|---|
| 常规 Fab 的轻重链键 | Gallery 对 bimekizumab（IgG1κ）两臂断言 H–CL，对 dupilumab、abdakibart（IgG4κ）两臂断言 CH1–CL，每臂一条。另核对成熟链哈希、结构域顺序与长度。[测试](../apps/web/src/gallery.test.ts#L20) | 只把 SVG 的线头挪到相邻域，模型中的域 ID 和 FASTA 仍会通过。普通域级相互作用线实际使用域中心。[绘图代码](../packages/core/src/abml-svg.ts#L75) |
| IgG1 CrossMab 的交换范围 | 核心测试检查 CH1 携带上铰链片段、CL 移到另一条链、两个 Cys 圆点及标签。faricimab 参考测试重排输入链，核对边界、Cys 身份、逐链拼回和失配后的降级。浏览器脚本另查导入、单臂交换、SVG 重开及批量缩略图。[核心](../packages/core/src/crossmab.test.ts#L8) · [参考](../apps/sequence_service/test_crossmab.py#L31) · [浏览器](../scripts/verify-crossmab-browser.mjs#L66) | 文字和圆点个数都对，路径仍可能画错。这里有参考依据的交叉臂是 faricimab Ang‑2 臂；IgG4 的交换接点需要独立证据。 |
| 两条重链间的键数 | 上述三种图库分子均断言一对 H–H，计数为 2。通用 AbML 有重复声明去重和冲突检测。[图库](../apps/web/src/gallery.test.ts#L56) · [汇总](../packages/core/src/abml-summary.test.ts) | 覆盖的两个亚型在此项上恰好同为 2。即使程序给所有亚型都填 2，这组样例也发现不了。IgG2 铰链识别已有单测，识别出铰链还不能给出逐键配对。[识别](../apps/sequence_service/test_recognize.py#L404) |
| RF 与 Protein A | IgG1 CH3 预设断言 H435R/Y436F（EU）、写入位置、类别、序列化和可逆性；浏览器脚本检查所选链及 `NOPROTEINA` 标签。[残基测试](../packages/core/src/fc-sequence.test.ts#L10) · [浏览器脚本](../scripts/verify-editor-browser.mjs#L171) | 没有联合覆盖 VH3 家族、另一条重链的 Fc 状态及所用 Protein A 配体。这个标签不能作为整分子亲和力读数。 |

**首个缺口已修复：**旧通用模板在切到 IgG1 后仍画 CH1–CL。现在未选亚型时只显示域配对；选定亚型后按臂显示参考 S–S，IgG1 连上铰链、IgG4 连 CH1。参考键与声明键分开计数。显式声明保留；端点和常规参考冲突时提示复核。核心和 Editor 的默认 Auto-pair 只做非共价配对；显式打开核心 API 的旧计数选项仍是域级示意。已有项目文本不做静默迁移。[新模板](../packages/core/src/abml-library.ts#L15) · [参考规则](../packages/core/src/reference-disulfides.ts) · [实际 SVG 坐标测试](../packages/core/src/abml-render.test.ts#L11)

## 四个优先问答

**Q1. 常规人 IgG1 与 IgG4 的 Fab 轻重链二硫键画在哪里？** 采用常见 EU 编号，人 IgG1 重链端为上铰链 Cys220，人 IgG4 重链端为 CH1 的 Cys131。另一端在轻链恒定区靠近 C 端的配对 Cys。图库这三个实例均为 κ 链；保留 λ 链为独立用例，按实际序列定位。域级图应连到相应部位；显示残基编号时同时给出编号体系和物理链坐标。[人 IgG 亚型结构，Vidarsson 等](https://doi.org/10.3389/fimmu.2014.00520) · [图库的具体分子来源](../apps/web/src/gallery.ts#L73)

**Q2. CrossMab 的 CH1–CL 交换包括多少铰链？** 对 faricimab 的 Ang‑2 交叉臂，可以明确写出交换边界。原重链的 CH1 连同上铰链 `EPKSC` 转到 VL 所在的短链，209–213 为这个片段；长链 VH 后接 κ CL，再接剩余铰链。仓库参考注释把短链 Cys213（EU Cys220）与长链 CL Cys236 相连。四条公开序列能核查接点与链归属；[KEGG D11516 的 Disulfide bridge 字段](https://rest.kegg.jp/get/D11516)另列出 A236–D213。“上半段”不能作为按长度截半的算法。IgG4 有公开反例：[US20220227876A1 §6.4.2，构建体 1/2](https://patents.google.com/patent/US20220227876A1/en) 的抗 RANK 交叉臂长链（SEQ ID 169）为 Cλ `…APTECS│ESKYGPP…` 接 IgG4 铰链，短链（SEQ ID 166）止于 CH1 `…DKKV`，没有 `EPKSC`。这是该构建体的序列接点证据；未核实其实测 S–S 配对，不能以此规定所有 IgG4 CrossMab。[CrossMab 原始工作，Schaefer 等](https://doi.org/10.1073/pnas.1019002108) · [faricimab 序列，SEQ ID NO 1–4](https://patents.google.com/patent/WO2025128706A1/en) · [仓库逐链对照](crossmab-domain-plan.md#原型用哪条边界)

**Q3. IgG1 和 IgG4 两条重链之间应画几条铰链二硫键？** 两者的经典完整参考均为 **2 条 H–H 桥**；这里不计 H–L 和域内键，同一桥不因两条链各声明一次而重复计数。IgG4 的氧化还原与半分子状态会影响实际连接。图例应区分“指定参考结构的期望数”和“此样品的实验观察数”。[亚型结构与铰链差异，Vidarsson 等](https://doi.org/10.3389/fimmu.2014.00520)

**Q4. 图上标出 RF，能否据此判断整分子无法结合 Protein A？** RF 描述一条重链 CH3 上的两处替换 H435R/Y436F。解读完整抗体时还要看另一条重链，以及可变区是否提供 Fab 结合位点。你提到的 HV3 在这里按人 **VH3（IGHV3 家族）**理解；部分 VH3 的 Fab 能结合 Protein A，结论还与所用 Protein A 配体有关。可把软件提示写成“此链带 RF；若有可结合配体的 VH3，整分子仍可能保留 Protein A 结合”。Tustian 等在一侧 Fc 改造的双抗纯化研究中指出，可变区对 Protein A 的结合会降低某些配体上的分离度；这不表示 RF 位点失效。亲和力大小与层析分离表现分别需要相应实验数据。[双抗纯化研究，Tustian 等 2016](https://doi.org/10.1080/19420862.2016.1160192) · [配体比较，Tustian 等 2018](https://doi.org/10.1002/btpr.2622) · [Protein A 与人 VH3 Fab 复合物，Graille 等](https://doi.org/10.1073/pnas.97.10.5399)

## 还应加入哪些易错问答？

| 问题 | 应记录的答案和回归条件 |
|---|---|
| EU Cys220 是否总是 FASTA 第 220 位？ | 同一 Cys 可以同时是 faricimab 短链第 213 位和 EU 220。输入链重排、可变域长度改变、序列含信号肽时，要明确成熟链起点和编号体系。用同一残基的两个坐标分别核对。[faricimab 对照](crossmab-domain-plan.md#原型用哪条边界) |
| κ 换成 λ 后能继续取最后一个残基作二硫键端点吗？ | 人 IGLC2 参考的 C 端为 `…APTECS`，最后一位是 Ser。以实际配对 Cys 为锚点，增加“Cys 后仍有残基”的反例。[人 λ 常数区参考 IGLC2](https://www.uniprot.org/uniprotkb/P0DOY2/entry) |
| IgG4 S228P 要不要多画一条二硫键？ | S→P 用于稳定铰链，改变的是成键状态的倾向，该替换没有引入 Cys。标出突变和证据，避免给图凭空多加一条桥。[IgG4 铰链与 Fab-arm exchange](https://doi.org/10.3389/fimmu.2014.00520) |
| 有 knobs-into-holes 就能确定两条轻链各配哪一臂吗？ | KiH 提供重链异二聚设计信息；轻重链归属另查共同轻链、交叉域或构建体证据。测试应允许“重链配对有依据、轻链归属未知”。[Ridgway 等](https://doi.org/10.1093/protein/9.7.617) · [Schaefer 等](https://doi.org/10.1073/pnas.1019002108) |
| 工程师在编辑器画了一条 S–S，导出后能算作已确认键吗？ | 保留候选、参考注释或实验观察各自的证据。候选键可显示虚线，已注释键计数单独汇总；旧 AbML 只有域级键数时只能还原到该精度。[汇总与往返测试](../packages/core/src/crossmab.test.ts#L29) |
| 分子有两个相同 Fab 臂，是否就有两个不同特异性？ | 分开记录物理臂数和各结合位点识别的靶标。bimekizumab 两臂相同，每个 Fab 可识别 IL‑17A 与 IL‑17F。图库与导出文案均可用此分子作反例。[Adams 等](https://doi.org/10.3389/fimmu.2020.01894) |

## 如何使用工程提示

在 **Editor → Sequences → Engineering review** 展开提示。序列 PDF 和 Batch 报告沿用同一规则。物理链位置按 N→C 计算。供给序列的恒定区坐标来自已绑定的后端映射；参考模板使用独立的静态编号。Cλ 对照表使用 Kabat，常规 Fab 链间配对位点为 Cys214（倒数第二位）。启用默认 EU 参考包时，满足多位点证据的 IgG1 片段可自动选用 REM（Y14737），表示序列与该参考相符。IgG1 REM 的原生 K214R、D356E 和 L358M 属于参考背景。IgG2 铰链坐标跳过 EU G236，评审与测试区分参考缺口和记录的 ΔG236 工程删除。可变区编号由后端 ANARCI 生成。Protein L 的家族声明独立于编号。

在 **Sequences** 悬停可变域残基，即可查看 Kabat 和 IMGT 标签及来源。插入码会原样显示，例如 Kabat `44A`。链上游长度未知时，链位置显示为未解析。修改 ASEQ 后可在 **Info → Domain** 点击 **Re-annotate**，撤销到原序列时可恢复原绑定。项目 SVG 保存编号证据和序列。复制纯 AbML 时保留标准 AbML 域、配对引用、序列和注释。

| 复核问题 | 当前行为 |
|---|---|
| Protein A 与 Protein L | RF 需要可定位的 EU R435/F436，并显示另一物理链的 H435/Y436 和已声明的 VH3。IHH-AAA（I253A/H310A/H435A）降低 Fc 的 Protein A 结合，VHH 可能贡献独立的可变区结合。Protein L 在 VL 域读取可变区证据。已从可靠来源获得家族时，可在 AbML 对应域使用 `[NOTE:@MultiAb:variableFamily=IGHV3]` 或 `[NOTE:@MultiAb:variableFamily=IGKV1]`。缺少或冲突的家族证据显示未判定。[Protein A 配体比较](https://doi.org/10.1002/btpr.2622) · [Protein L 与人 Vκ](https://doi.org/10.1016/S0021-9258%2818%2945867-X) |
| KiH 与 IgG4 铰链 | 选定带额外二硫键的 KiH 设计时，可在对应 CH3 写 `[NOTE:@MultiAb:kihDisulfide=S354C/Y349C]`，让提示核对两条不同链的位点。有 Fc 配对时也能评审反向 KiH（Y349C knob／S354C hole），以及 DD–KK／ART-Ig 伴随的 S354C/Y349C。模板和已识别的 IgG4 供给序列显示 EU S228 或 P228，成对铰链还检查 S228P 单侧状态。CH3 检查 R409 与 R409K/D。[普通 KiH](https://doi.org/10.1093/protein/9.7.617) · [增强 KiH](https://doi.org/10.1038/nbt0798-677) · [IgG4 铰链](https://doi.org/10.3389/fimmu.2014.00520) |
| YTE、LS 与效应目标 | 只有 EU 序列签名可确认时才说明 FcRn 设计用途。模板和已编号供给序列均可复核。IHH-AAA 可缩短半衰期。`MOD:ENHANCEADCC` 与 LALA/LALAPG/FALA、P329G、N297A/G/Q 或 IgG4 Fc 共存时显示冲突。ADCC、热稳定性和半衰期仍以具体构建体的测定为准。[YTE 研究](https://doi.org/10.1074/jbc.M604292200) · [LS 研究](https://doi.org/10.1038/nbt.1601) |
| dsFv 位点 | 可在 **Modification → FR** 应用并管理预设；如只需审查，在对应 VH 加 `[NOTE:@MultiAb:dsFv=Kabat-VH44/VL100]`。需要唯一且双向引用的 VH/VL 对及两处精确 Kabat 标签。`44A` 或 IMGT `44` 不能替代 Kabat `44`。报告由后端定位的实际残基，标明原始残基是否有声明。同链 VH–L–VL 的 ds-scFv 也以物理链位置显示候选位点与声明的链内键。预设添加的是提议键，实测连接需独立验证。[编号来源](https://patents.justia.com/patent/6558672) |
| 末端、接头和候选位点 | 区分 K447 在链末端、位于融合链内部、在供给序列中缺失或已记录删除。非末端 CH3 的 K447del 在后接 scFv、VHH 或其他融合域时也可单独追踪。只在供给的成熟 N 端 Q/E 提示焦谷氨酸候选。VH–VL 或 VL–VH 按实际长度分级，包含 0 aa 直连。候选基序可跨供给序列与参考模板边界。`N-X-S/T-P` 不计入 N-糖基化候选；Fc EU N297（NST）单列为 `FC-N297-GLYCAN`，并从 `ASN-MOTIF` 去除。提示按 CDR、FR 或恒定区标注，另列 CDR M/W、Fc M252/M428 氧化及游离或孤立 Cys。序列与拓扑仍匹配的非预测 S–S 端点不报游离 Cys。位置示例每种规则每条链列 20 处，多余的报告数量。软件保留输入序列。[短 linker 研究](https://doi.org/10.1073/pnas.90.14.6444) · [Asn/Asp 风险](https://doi.org/10.1371/journal.pone.0100736) |

T05、T06 的负对照包括单／双侧 RF、普通 KiH、同链 CH3、未经证实的家族、`NPT`、掩码、跨链伪基序、`NGTP` 和内置末端候选。M5 验收还核对 Cλ 的 Kabat 标签、IgG1/IgG4 两方向模板边界只保留一个 G341、IgG4 模板提示及 IHH-AAA/VHH 的 Protein A 提示。M1/M3 的 Cλ Cys214、REM Fab/铰链键、非末端 K447del、IgG2 ΔG236 和 ds-scFv 分别在服务端定位、核心装配或往返用例中核对。序列导出核对提示和 FASTA，Batch PDF 另核对 Fab 键线的真实矢量坐标。[核心回归](../packages/core/src/engineering-review.test.ts) · [逐链下载](../scripts/verify-chain-downloads.mjs) · [Batch 验收](../scripts/verify-batch-browser.mjs)

## 交互编辑与导入的判定边界

| 操作 | 如何解读结果 |
|---|---|
| 编辑 VH–CH1 或 VL–CL 接缝 | 在域首插入或删除 1–2 aa 时，原有参考编号跟随保留的残基，不会因链内位置改变而整体偏移；模板不会给新插入的残基分配参考坐标。IgG1 REM 沿用 IgG1 的 H–CL 参考连接。 |
| 手动声明 S–S | 可用 Cys 的估算预留免疫球蛋白域内保守键，并考虑已占用的连接。缺少可用位点是复核提示，不是实测结论。同链 ds-scFv 也区分预测虚线与注释实线。 |
| 读价态与拓扑 | 显式特异性互不重合的 VH–VL 标记为未解析，不计有效价态；明确标注特异性或 `ANTI` 的 `X` 可计入。倒置域序、零长接头、非典型配对等仍可留作草图复核；化学交联剂 `C` 不接受氨基酸 ASEQ。旧文本中的 CH2–CH2 直接配对仍可读取，新模板和自动配对不生成它。 |
| 读 Fc 工程标记 | IgG4 的 L235E 可与 S228P 分别管理；Fc 效应复核会合并识别的静音位点，不会把设计用途当作实验值。cFAE 的互补角色按亚型识别；AbML 的通用符号 `*` 不是工艺或组装成功的证据。 |
| 检查序列导入 | 区分经典和工程接点；共享轻链若无法唯一指派，显示待复核而非确认两条键。常见 IgG1 等位背景不作为工程替换；末端缺失与下游还有域的 CH3 分别处理。 |
| 检查结构图 | 典型 IgG Fc 的糖链画在两侧 CH2 内部间隙；含 CH4 的 IgM/IgE 类 Fc 图按 CH3 示意。糖链图元不代表实测占有率或糖型。铰链上的 S228P 是突变标签，不表示新增 S–S。 |

## 开发与验收计划

[人 IgG1 / IgG4 抗体工程开发计划](igg1-igg4-engineering-plan.md)取代原来的跨亚型计划。该页给出代码改动顺序、T01–T07 测试、文档交付及引用门槛；本页保留既有测试盘点与问答。
