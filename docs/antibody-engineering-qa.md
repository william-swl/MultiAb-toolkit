# 抗体工程问答：怎样判断结构图画对了？

## 怎样区分物理链位置和参考编号？

臂卡和检查器按当前链从 1 开始计数。转移片段起点等于终点减片段长度再加 1。以 Faricimab 的 ANG2-LC 为例，上铰链 `EPKSC` 共 5 个残基，终点为 213，因此范围是 209–213。配对行单独显示 C213 与另一条链上的 C236。参考位点带编号体系，例如 EU C220。单字母写法只改变显示和新生成的说明文字，原始输入与证据等级保持不变。参见[配对测试](../packages/core/src/crossmab.test.ts)与[接口测试](../apps/sequence_service/test_api.py)。

## 参考序列与编号速查

对照[参考模块](../packages/core/src/sequence-references.ts)与[默认模型](../reference/default/README.md)核对参考背景。表中为参考序列，模板可能已经引入工程替换。IgG2/3 的识别证据不授权专项工程编辑、二硫键预测或效应和纯化推断。

| 重链 | 参考 | 坐标 | 工具范围 | 核对位点 |
|---|---|---|---|---|
| **IgG1** | `P01857` | EU | 按证据与预设条件编辑 | CH1 K214；CH3 D356 / L358；上铰链 `EPKSC`（C220） |
| **IgG1(REM)** | `Y14737`（`IGHG1*03`） | EU | 按证据与预设条件编辑 | CH1 R214；CH3 E356 / M358（原生差异不误报为突变） |
| **IgG4** | `P01861` | EU | 按证据与预设条件编辑 | 轻重链键在 CH1 C131；铰链 EU 220 为 Gly、原生 S228；CH3 R409 |
| **IgG2** | `P01859` | EU | 识别并提示超范围，保留输入 | 铰链天然缺失 EU G236（与工程删除 `PVA-ΔG236` 严格区分） |
| **IgG3** | `P01860` | EU | 识别并提示超范围，保留输入 | 支持 1–3 段完整侧翼 IgG3 重复铰链识别 |

IgG1 同种异型的判定还依赖相邻域和编号证据，单个位点不足以选用 REM。非 IgG 恒定区保留供给序列，不套用 IgG 工程预设。详见[工程提示](#如何使用工程提示)。

| 参考名 | UniProt | 成熟长度 | 编号体系 | 常规 Fab 键轻链端点 |
|---|---|---|---|---|
| **Cκ** | `P01834` | 107 aa | EU | 末端 C214（`…FNRGEC`） |
| **Cλ1** | `P0CG04` | 106 aa | Kabat（含 `107A`） | 倒数第二位 C214（`…APTECS`，保留尾部 S215） |
| **Cλ2** | `P0DOY2` | 106 aa | Kabat（含 `107A`） | C214（不以链末端作为硬编码锚点，兼容截短或融合） |
| **Cλ3** | `P0DOY3` | 106 aa | Kabat（含 `107A`） | C214 |
| **Cλ7** | `A0M8Q6` (v3) | 106 aa | Kabat（含 `107A`） | C214（`…VAPAECS`） |

可变域用 Kabat 和 IMGT 两套坐标，保留插入码。恒定域按表中参考核对。域内位置、全链位置与参考编号不能直接互换。编辑前先验证当前 ASEQ 的 SHA-256、参考背景和相邻域依赖，歧义处保留原序列，缺失编号不自动补写。[编号与刷新](stage-5-status.md#域编号与刷新) · [识别测试](../apps/sequence_service/test_api.py)

## 从工程问题查规则

| 需要核对的内容 | 在工作台中检查 | 规则与复核 |
|---|---|---|
| 结构域归属 | 先查 VH/VHH 分类，再看连接区与拆分域 | [分类与复核](#vhvhh-分类与复核) · [边界](#可变域-n-端与接头边界) |
| 链间连接 | 区分 CL–H、CL–CH1、H–H 和工程键，复核 CrossMab 交换前后的实际端点 | [固定参考与成键](#library-固定参考序列) · [图形证据](#构型图的证据边界) |
| Fc 与 Fv 预设 | 从二硫键、FcRn、效应功能、异源二聚和其他类别进入，查看适用亚类和冲突 | [预设与位点](#fc-突变目录与编号证据) · [局部配对](#phase-4-局部-fc-复核) |
| 纯化与序列风险 | 逐链检查 Protein A/L、糖基化候选、脱酰胺、异构化、氧化与额外 Cys，区分警告与信息项 | [工程提示](#如何使用工程提示) · [审查测试](../packages/core/src/engineering-review.test.ts) |
| 模板与实测差异 | 区分初始携带与编辑记录，核对 S228P、K447del 及非融合侧 | [模板规则](#phase-5-工程规则) |

[序列风险扫描](../packages/core/src/sequence-liabilities.ts)按位置给出复核线索。遇到 `N-SEQUON` 时检查 N-X-S/T 中的 X 是否为 Pro，并与单独归类的 Fc N297 区分。`ASN-MOTIF`、`ASP-MOTIF` 和 `OXIDATION` 分别提示脱酰胺、异构化和氧化风险。`VHH-CYS-CANDIDATE` 表示候选域内连接。请结合原始序列和区域注释复核。

图中的键、糖链和突变标志只表达声明或推断。具体成键、糖型、结合和细胞功能均需相应实验支持。详情中的专利与临床案例用于追溯来源，不能据此判断自由实施。


本文给出人 IgG1 / IgG4 的参考规则和当前软件覆盖。读图时先确定物理链、构建体及线条所代表的证据。下面的对照表记录了首轮审计发现的缺口。

## 当前测试能发现什么？

首轮审计记录为 224 项 Vitest 和 42 项 Python 测试。随后加入了直接核对端点的回归。核心测试读取两臂的 SVG 坐标，Editor 浏览器测试载入不同亚型并撤销，Batch 浏览器测试再从下载的 PDF 读取矢量线段。内置库构型均执行重叠、越界和确定性渲染检查。[核心测试](../packages/core/src/abml-render.test.ts) · [Editor 验收](../scripts/verify-editor-browser.mjs) · [Batch 验收](../scripts/verify-batch-browser.mjs)

| 问题 | 现有断言 | 尚能漏过的错误 |
|---|---|---|
| 常规 Fab 的轻重链键 | Gallery 对 bimekizumab（IgG1κ）两臂断言 H–CL，对 dupilumab、abdakibart（IgG4κ）两臂断言 CH1–CL，每臂一条。另核对成熟链哈希、结构域顺序与长度。[测试](../apps/web/src/gallery.test.ts#L20) | 只把 SVG 的线头挪到相邻域，模型中的域 ID 和 FASTA 仍会通过。普通域级相互作用线实际使用域中心。[绘图代码](../packages/core/src/abml-svg.ts#L75) |
| IgG1 CrossMab 的交换范围 | 核心测试检查 CH1 携带上铰链片段、CL 移到另一条链、两个 Cys 圆点及标签。faricimab 参考测试重排输入链，核对边界、Cys 身份、逐链拼回和失配后的降级。浏览器脚本另查导入、单臂交换、SVG 重开及批量缩略图。[核心](../packages/core/src/crossmab.test.ts#L8) · [参考](../apps/sequence_service/test_crossmab.py#L31) · [浏览器](../scripts/verify-crossmab-browser.mjs#L66) | 文字和圆点个数都对，路径仍可能画错。这里有参考依据的交叉臂是 faricimab Ang‑2 臂；IgG4 的交换接点需要独立证据。 |
| 两条重链间的键数 | 上述三种图库分子均断言一对 H–H，计数为 2。通用 AbML 有重复声明去重和冲突检测。[图库](../apps/web/src/gallery.test.ts#L56) · [汇总](../packages/core/src/abml-summary.test.ts) | 覆盖的两个亚型在此项上恰好同为 2。即使程序给所有亚型都填 2，这组样例也发现不了。IgG2 铰链识别已有单测，识别出铰链还不能给出逐键配对。[识别](../apps/sequence_service/test_recognize.py#L404) |
| RF 与 Protein A | IgG1 CH3 预设断言 H435R/Y436F（EU）、写入位置、类别、序列化和可逆性；浏览器脚本检查所选链及 `NOPROTEINA` 标签。[残基测试](../packages/core/src/fc-sequence.test.ts#L10) · [浏览器脚本](../scripts/verify-editor-browser.mjs#L171) | 没有联合覆盖 VH3 家族、另一条重链的 Fc 状态及所用 Protein A 配体。这个标签不能作为整分子亲和力读数。 |

手工 AbML 中，`{n}` 表示每对结构域之间声明的 S–S 键数。仅导入构型时，Inspector 分开显示已声明域级键和未声明域间键两种状态。可在 Info 查看已有参考亚类，原有键声明由用户保留和维护。残基级结构证据由序列服务或会话 JSON 提供。所有域间 S–S 标记采用金色实线。[渲染与亚类回归](../packages/core/src/abml-render.test.ts)

核心包的 `copyAbmlChain` 保留已有链内声明键和原链的其他连接；新副本与原链之间只建立域级配对，不依据 Cys 数量自动声明 H–H 二硫键，具体连接须另行注释。

## Library 固定参考序列

Editor 的 Library 按常规构型、1+1 双抗、2+1 双抗、1+1+1 三抗、2+2 四价和常用元件排列，分别有 5、12、4、1、6、7 条。条目用公开模块拼成固定成熟链。VH/VL 来自 faricimab 披露的可变域，VHH 来自 sonelokimab 披露的三个域，恒定区复用人 IgG1、IGHG1*03、IgG4 和 κ 链参考。Gly/Ser 接头、KiH 和交叉域连接是示例构建的一部分。图上的价态表示识别到的结合域配对，示例组合的结合活性与成键需要实测。[序列目录与来源](../packages/core/src/abml-library-sequences.ts) · [Faricimab 序列](https://patents.google.com/patent/WO2025128706A1/en) · [Sonelokimab 序列](https://www.who.int/docs/default-source/international-nonproprietary-names-%28inn%29/rl83.pdf#page=94) · [CrossMab 三种交换](https://pmc.ncbi.nlm.nih.gov/articles/PMC6277175/)

快照通过本地 FastAPI 的 `POST /v1/annotate` 路由生成，使用与 **Start from sequences** 相同的 HMMER 和 ANARCI 路径。快照分别保存 AbML 拓扑、ASEQ、按域索引的结构化元数据、适用的残基级二硫键和上铰链交叉臂，以及恒定区 EU 或 Kabat 和可变区 Kabat、IMGT 映射。缩略图、加载后的画布和默认 IgG1 共用这些证据。参考亚型按整链注释规则锁定，适用的 Fc 预设依当前残基的 EU 映射编辑。CI 用默认模型重算所有条目并比较拓扑、序列、结构和域注释；核心测试核对逐链序列、编号、价态、键数及布局。[快照脚本](../scripts/generate-library-snapshots.py) · [API 回归](../apps/sequence_service/test_api.py) · [FASTA 与编号回归](../packages/core/src/chain-sequences.test.ts) · [构型与渲染回归](../packages/core/src/abml-render.test.ts)

- **IgG1 / IgG4 成对构型。** 同一构型共用可变域、接头和轻链恒定区。常规 Fab 与交叉 Fab 上的 IgG4 H–L 键均由 CH1 EU C131 连至 Cκ，CrossMab 的 IgG4 铰链保留在 Fc 链。整 Fab 交换要求 `VL–CL–完整铰链–CH2–CH3` 与具有完整 IgG4 CH1 末端的 `VH–CH1` 唯一互补，成键再核对局部 Cys。KiH 按 IgG4 CH3 的 EU 映射套用保守位点。Knob 为 S354C/T366W，Hole 为 Y349C/T366S/L368A/Y407V。IgG4 模板在 EU 228 存在时默认携带 S228P。BiTE、tandem VHH 和独立 scFv 无恒定区，使用同一条目。IgG1(REM) 是 IgG1 的等位型，单独列为参考。[人 IgG1](https://www.uniprot.org/uniprotkb/P01857/entry) · [人 IgG4](https://www.uniprot.org/uniprotkb/P01861/entry) · [整 Fab 识别回归](../apps/sequence_service/test_crossmab.py) · [端点和拓扑回归](../packages/core/src/abml-render.test.ts) · [预设浏览器验收](../scripts/verify-editor-browser.mjs)
- **F(ab′)₂。** 两种 Library 条目均按各自的 EU 映射将终端铰链截到 C229。后端要求两条高置信度的 Fd 各有独立配对的轻链，两臂 CH1 及铰链同属 IgG1 或同属 IgG4，并能在两条链上唯一定位 EU C226 和 C229。分别连接两链同编号位点，和每臂的 Fab 键合计四条。缺一个核心 Cys 时保留已确认的 Fab 键，将 H–H 连接列为待复核。混合亚类也列为待复核，所支持的 H–H 键数为零。[IgG1 回归](../apps/sequence_service/test_recognize.py) · [IgG4 API 回归](../apps/sequence_service/test_api.py)
- **五链 2+1 CrossMab。** 两条 Fc 重链加三条独立短链形成两个常规 Fab 和一个 CH1–CL 交叉 Fab，计为 a:2、b:1。两种亚类均注释三条 Fab 键、两条 H–H 键和一条 CH3 KiH 键。IgG1 另有一个上铰链转移注释。Gallery 的 Glofitamab 采用 VH–VL 交换，回归检查其五条链、6 条链间键及零上铰链转移记录。[参考模块](../packages/core/src/abml-library-sequences.ts) · [真实模型 API 回归](../apps/sequence_service/test_api.py) · [价态与键数回归](../packages/core/src/abml-render.test.ts)
- **等价 Fab 配对。** 先识别唯一互补的交叉模块。剩余的高置信常规模块来自不同物理链时，要求两边各有相同数量的两份或更多副本。两边各自比对完整的可变域和恒定域序列及恒定区参考证据。IgG1 核对上铰链局部前缀，IgG4 使用 CH1 证据。等价副本按输入顺序配对，残基级二硫键继续由局部 Cys 证据独立验证。副本序列不同时保留竞争配对提醒。DVD-Ig 还核对有参考接头支持的外层可变域，并保留内外两组配对。[配对回归](../apps/sequence_service/test_recognize.py)
- **构型图。** F(ab′)₂ 的相连铰链重链排在中间，各自的轻链排在外侧。Fc 链的短接头在前后域均和同一短链的相邻域配对时画在两行之间，Fc 的 CH2 和已配对的 Fab 域保持对齐。独立元件放在原 Fc 结构右侧，分别计算高度和糖链净空。[几何回归](../packages/core/src/abml-render.test.ts)
- **上铰链游离半胱氨酸。** IgG1 在铰链 C220 与轻链配对，因此没有轻链伙伴的 IgG1 链默认带 `C220S`：`vhh-fc-igg1`、`fc-igg1` 两条链，以及 `fab-scfv-fc-igg1-kih` 的 scFv 臂。公开的 envafolimab VHH–Fc 铰链 `EPKSSDKTHTCPPCPA` 即为此做法，回归用它核对识别结果。IgG4 条目不需处理：EU220 为 G，轻重链键在 CH1 C131。回归另核对这三条构型不再报 EU 220 的 `EXTRA-CYS`，且显示为已套用 `C220S`。[构型回归](../packages/core/src/abml-render.test.ts) · [真实序列回归](../apps/sequence_service/test_api.py)
- **CrossMab 的轻链恒定区。** 三种交换示例统一使用 Cκ。整 Fab 交换的交叉重链为 `VL–Cκ–核心铰链–Fc`，与 CH1–CL 及 VH–VL 交换保持同一恒定区类别。[序列目录](../packages/core/src/abml-library-sequences.ts) · [构型回归](../packages/core/src/abml-render.test.ts)
- **非 IgG 项目域。** 项目 `domainMetadata` 中的 `subclass` 为 `IgA`、`IgM` 或 `IgE` 时保留已提供 ASEQ，禁止为该域套用 IgG 参考。Editor 提供双语提醒。仅在标签与实际项目不符时使用清除，其他备注、ASEQ 和现有配对继续保留。该编辑可一次撤销。[元数据测试](../packages/core/src/chain-sequences.test.ts) · [浏览器验收](../scripts/verify-editor-browser.mjs)

## 四个优先问答

**Q1. 常规人 IgG1 与 IgG4 的 Fab 轻重链二硫键画在哪里？** 采用常见 EU 编号，人 IgG1 重链端为上铰链 C220，人 IgG4 重链端为 CH1 的 C131。另一端在轻链恒定区靠近 C 端的配对 Cys。图库这三个实例均为 κ 链；保留 λ 链为独立用例，按实际序列定位。域级图应连到相应部位；显示残基编号时同时给出编号体系和物理链坐标。[人 IgG 亚型结构，Vidarsson 等](https://doi.org/10.3389/fimmu.2014.00520) · [图库的具体分子来源](../apps/web/src/gallery.ts#L73)

**Q2. CrossMab 的 CH1–CL 交换包括多少铰链？** 对 faricimab 的 Ang‑2 交叉臂，可以明确写出交换边界。原重链的 CH1 连同上铰链 `EPKSC` 转到 VL 所在的短链，209–213 为这个片段；长链 VH 后接 κ CL，再接剩余铰链。仓库参考注释把短链 C213（EU C220）与长链 CL C236 相连。四条公开序列能核查接点与链归属；[KEGG D11516 的 Disulfide bridge 字段](https://rest.kegg.jp/get/D11516)另列出 A236–D213。“上半段”不能作为按长度截半的算法。IgG4 有公开反例：[US20220227876A1 §6.4.2，构建体 1/2](https://patents.google.com/patent/US20220227876A1/en) 的抗 RANK 交叉臂长链（SEQ ID 169）为 Cλ `…APTECS│ESKYGPP…` 接 IgG4 铰链，短链（SEQ ID 166）止于 CH1 `…DKKV`，没有 `EPKSC`。这是该构建体的序列接点证据；未核实其实测 S–S 配对，不能以此规定所有 IgG4 CrossMab。[CrossMab 原始工作，Schaefer 等](https://doi.org/10.1073/pnas.1019002108) · [faricimab 序列，SEQ ID NO 1–4](https://patents.google.com/patent/WO2025128706A1/en)

### Faricimab 逐链对照

| Ang‑2 链，按 N→C | 可变区末端接恒定区起点 | 恒定区尾部及链的去向 | 臂内链间 S–S 端点 |
|---|---|---|---|
| 长链 `ANG2-HC`，463 aa | `…VTVSS│ASVAAP…`，VH 129 接 κ CL 130 | `…FNRGEC│DKTHTCPPC…`，237 位起经其余铰链通向 Fc | κ CL 末端 Cys，链位置 236 |
| 短链 `ANG2-LC`，213 aa | `…LTVL│SS│ASTKGPS…`，VL 至 108，Linker 为 109–110，CH1 从 111 起 | `…DKKV│EPKSC`，205–208 为 CH1 尾部，209–213 为上铰链片段，链终止 | 片段末端 Cys，链位置 213，对应用户所给 EU C220 |

实际链坐标采用从 1 起算的闭区间，来自仓库收录的 WO2025128706A1，SEQ ID NO 1 与 3。常规臂作同分子对照，SEQ ID NO 2 中 `DKKVEPKSC` 后续接 `DKTHTCPPC`，SEQ ID NO 4 以 `FNRGEC` 结尾。序列可核对接头及 Cys 身份，图中具体成键关系采用本例给出的结构注释。图上的 Fc 汇总本侧铰链之后的区域，图元长度不代表残基数。[仓库对照序列](../apps/sequence_service/acceptance/patent-holdout-truth.csv) · [专利对照记录](stage-5-patent-benchmark.md) · [WO2025128706A1](https://patents.google.com/patent/WO2025128706A1/en)

**CrossMab 短接头如何划分？** 对唯一互补的 `VH–CL` / `VL–CH1` 交叉臂，或整链高置信命中恰为 `VL–CH1` 的样本，识别器结合 FR4 末端、IgG CH1 首端参考和 HMM 比对坐标确定交界。κ 和 λ 的 VL 都止于 FR4 末端，示例为 IMGT 127 的 K 或 L。交界处 1–2 个 Gly/Ser 残基单列为 `L`。后接 `ASTKGPSVFPLA` 时记录为插入，CH1 从 EU 118 编号。后接 `STKGPSVFPLA` 时记录为对 A118 的替换，CH1 从 EU 119 编号。AbML 将接头保存在独立 `L` 的 ASEQ 中，并在 CH1 写入 `observed:v2` 注释，臂交换时二者一起移动。Cibisatamab 的 VL 至 109，接头 `SS` 为 110–111，CH1 从 112 起。缺失 VL、含其他残基或超过两残基的间隙均不能触发这条规则。[边界和反例](../apps/sequence_service/test_recognize.py) · [缺失 VL 与竞争配对](../apps/sequence_service/test_crossmab.py) · [真实 HMMER 与 ANARCI 编号](../apps/sequence_service/test_api.py) · [AbML 往返](../packages/core/src/junction-sequence.test.ts)

[常规臂与交叉臂并排示意图](../.specs/prototype/crossmab-domain-map.svg)


**Q3. IgG1 和 IgG4 两条重链之间应画几条铰链二硫键？** 两者的经典完整参考均为 **2 条 H–H 桥**；这里不计 H–L 和域内键，同一桥不因两条链各声明一次而重复计数。IgG4 的氧化还原与半分子状态会影响实际连接。图例应区分“指定参考结构的期望数”和“此样品的实验观察数”。[亚型结构与铰链差异，Vidarsson 等](https://doi.org/10.3389/fimmu.2014.00520)

**Q4. 图上标出 RF，能否据此判断整分子无法结合 Protein A？** RF 描述一条重链 CH3 上的两处替换 H435R/Y436F。解读完整抗体时还要看另一条重链，以及可变区是否提供 Fab 结合位点。你提到的 HV3 在这里按人 **VH3（IGHV3 家族）**理解；部分 VH3 的 Fab 能结合 Protein A，结论还与所用 Protein A 配体有关。可把软件提示写成“此链带 RF；若有可结合配体的 VH3，整分子仍可能保留 Protein A 结合”。Tustian 等在一侧 Fc 改造的双抗纯化研究中指出，可变区对 Protein A 的结合会降低某些配体上的分离度；这不表示 RF 位点失效。亲和力大小与层析分离表现分别需要相应实验数据。[双抗纯化研究，Tustian 等 2016](https://doi.org/10.1080/19420862.2016.1160192) · [配体比较，Tustian 等 2018](https://doi.org/10.1002/btpr.2622) · [Protein A 与人 VH3 Fab 复合物，Graille 等](https://doi.org/10.1073/pnas.97.10.5399)

## 还应加入哪些易错问答？

| 问题 | 应记录的答案和回归条件 |
|---|---|
| EU C220 是否总是 FASTA 第 220 位？ | 同一 Cys 可以同时是 faricimab 短链第 213 位和 EU 220。输入链重排、可变域长度改变、序列含信号肽时，要明确成熟链起点和编号体系。用同一残基的两个坐标分别核对。[faricimab 对照](#faricimab-逐链对照) |
| κ 换成 λ 后能继续取最后一个残基作二硫键端点吗？ | 人 IGLC2 参考的 C 端为 `…APTECS`，最后一位是 Ser。以实际配对 Cys 为锚点，增加“Cys 后仍有残基”的反例。[人 λ 常数区参考 IGLC2](https://www.uniprot.org/uniprotkb/P0DOY2/entry) |
| IgG4 S228P 要不要多画一条二硫键？ | S→P 用于稳定铰链，改变的是成键状态的倾向，该替换没有引入 Cys。标出突变和证据，避免给图凭空多加一条桥。[IgG4 铰链与 Fab-arm exchange](https://doi.org/10.3389/fimmu.2014.00520) |
| 有 knobs-into-holes 就能确定两条轻链各配哪一臂吗？ | KiH 提供重链异二聚设计信息；轻重链归属另查共同轻链、交叉域或构建体证据。测试应允许“重链配对有依据、轻链归属未知”。[Ridgway 等](https://doi.org/10.1093/protein/9.7.617) · [Schaefer 等](https://doi.org/10.1073/pnas.1019002108) |
| 工程师在编辑器画了一条 S–S，导出后能算作已确认键吗？ | 保留候选、参考注释或实验观察各自的证据。图形统一显示金色实线，证据级别在结构数据和检查器中保留。纯 AbML 的键数精度为域级。[汇总与往返测试](../packages/core/src/crossmab.test.ts#L29) |
| 分子有两个相同 Fab 臂，是否就有两个不同特异性？ | 分开记录物理臂数和各结合位点识别的靶标。bimekizumab 两臂相同，每个 Fab 可识别 IL‑17A 与 IL‑17F。图库与导出文案均可用此分子作反例。[Adams 等](https://doi.org/10.3389/fimmu.2020.01894) |

## 如何使用工程提示

编号位点用单字母表示，如 EU S228、C349/C354 和 K447。显示导入证据时仅转换带位置的残基名，保留编号体系、插入码和来源记录。无编号的名称保留原义。[中英文检查](../apps/web/src/sequence-import-language.test.ts)

在 **Editor → Sequences → Engineering review** 展开提示，也可查看 Batch 界面与 Results CSV 中的工程提示。物理链位置按 N→C 计算。供给序列的恒定区坐标来自已绑定的后端映射；参考模板使用独立的静态编号。Cλ 对照表覆盖 IGLC1/2/3/7，使用 Kabat，常规 Fab 键的轻链端点为 C214。完整成熟 Cλ 通常保留其后的 S215，若 S215 被截去或接上融合片段，则仅用已验证的 Kabat C214 映射判定位点。启用默认 EU 参考包时，满足多位点证据的 IgG1 片段可自动选用 REM（Y14737），表示序列与该参考相符。IgG1(REM) 的原生 K214R、D356E 和 L358M 属于参考背景。IgG2 铰链坐标跳过 EU G236，评审与测试区分参考缺口和记录的 ΔG236 工程删除。可变区编号由后端 ANARCI 生成。Protein L 的家族声明独立于编号。

逐链序列 PDF 仅保留影响序列解读的局部说明，并在有编辑记录的域后列出 **Mutations**。预设合并显示名称、涉及位点和编号体系，例如 `YTE (M252Y/S254T/T256E, EU)`。观测替换优先使用当前位置的 EU 或 Kabat 坐标，无编号时显示域内位置。内部删除来自后端删除记录，排除参考固有缺口并合并重复的预设删除。交界插入、删除、替换直接显示残基变化。全长及逐域序列使用浅琥珀背景标出当前编号体系的 CDR，并使用分类色粗体标出突变，重叠时保留两种样式。[序列 PDF 单测](../apps/web/src/chain-sequence-pdf.test.ts) · [逐链下载](../scripts/verify-chain-downloads.mjs)

导入时，具备相应 CH1 和 CH3 证据的 IgG1 可区分 REM 与 `G1m17,nG1m1`。例如在有其余参考证据时，CH1 K214 加 CH3 E356K/M358 保持 `G1m17,nG1m1`，只报告 E356K。缺少 CH1 EU 214 证据时，CH3 使用两个同种异型共有的参考背景，版本记录在 `reference_version`。核心层校验供给序列时，按这两种已绑定的 CH3 参考版本核对 EU 356；撤销现有预设时会恢复该版本的参考残基，撤销编辑器记录的修改则恢复编辑前的实际残基。IgG2、IgG3 的 Fab 和铰链键仅提示复核。杂合 Fc 两侧若保留同一已支持铰链参考的 EU C226 与 C229，仍可给出预测键，不等于实测成键。

### Cλ 参考与回归

默认模型给 IGLC1/2/3/7 分别构建一个 HMM profile。四个成熟参考各有 106 个残基，共用 Kabat 坐标表。IGLC7 来自经审阅的 UniProtKB `A0M8Q6`（序列版本 3）。它与 IGLC2/3 共用前缀 `GQPKAAPSVTLF`，用于校核域边界。参考归属由 profile 比对决定，替换以匹配的参考残基为基准。IGLC7 的成熟 C 端为 `VAPAECS`，倒数第二个残基是 Kabat C214。常规 Fab 键结合局部序列或已验证的 Kabat 映射定位该端点。[UniProt IGLC7](https://www.uniprot.org/uniprotkb/A0M8Q6/entry) · [IMGT λ 同种型编号](https://www.imgt.org/textes/IMGTrepertoire/Proteins/isotypes/human/IGL/IGLC/Hu_IGLCisotypes.html) · [恒定域编号测试](../packages/core/src/constant-numbering.test.ts) · [Fab 端点测试](../apps/sequence_service/test_recognize.py)

冻结语料中未收录 IGLC7 全链样本。IGLC7 验收使用公开成熟参考，四条 λ 参考各自回归到自身且报告零替换。浏览器验收用该参考检查 Kabat C214 的显示与会话保存恢复。现有 9 条 λ 和 99 条 κ 含 CL 的真实链逐条核对参考归属，teclistamab 的两条不同轻链分别计数。加入 IGLC7 后，比较前后的注释只发现 HMMER E 值随模型库扩大而变化。[真实模型 API 和语料回归](../apps/sequence_service/test_api.py) · [浏览器验收](../scripts/verify-editor-import-browser.mjs)

### VH/VHH 分类与复核

当另一物理链具有高置信度互补 Fab 模块时，优先保留邻接的 VH–CH1 与 VL–CL 锚点，再解析链内 scFv。单臂构型的通用布局与对称 Fc 布局均沿 Fab 配对对齐，融合前缀保留在相应链上。对称 2H+2L 需比较 Fab 前缀的全部域类型和序列，再按等价拷贝显示配对。以 `VHH–L–VL–CL + VH–CH1–H–CH2–CH3` 为例，VL 与 VH 共享标签 `a`，融合域标 `b`。CH1 和 CL 保留互配引用，IgG1 残基级 Fab 键落在重链铰链 EU C220 与成熟轻链 C214。[识别测试](../apps/sequence_service/test_recognize.py) · [真实序列 API 回归](../apps/sequence_service/test_api.py)

**先区分全链识别和单域刷新。** [全链服务](../apps/sequence_service/recognize.py)对符合下述条件且不紧邻 CH1 或 CL 的 VH，检查 `hmm_species` 和 `v_species` 是否均为 alpaca。两项满足即可支持 VHH，J 的物种可以不同。若紧邻恒定域，优先检查 `constant_junction`。仅 HMM 命中时还需看其他证据。

[编辑器刷新编号](../apps/web/src/editor-state.ts)对同一 ASEQ 的新证据另有条件。HMM、V、J 三项均为 alpaca 才触发自动采用 VHH 并清除该类型复核标记。两条规则都不能确定天然物种来源。[全链回归](../apps/sequence_service/test_api.py) · [会话与刷新](../apps/web/src/editor-state.test.ts) · [真实导入](../scripts/verify-editor-import-browser.mjs)

以下规则适用于高置信、完整且没有已解析 VL 伙伴的 VH。现有 VH–VL 配对保留。存在未配对 VL 时，保留 DVD-Ig 或 Fv 的可能性。包含未知间隔或过长接头的链缺少单域融合拓扑证据。

| 规则 | 条件及结果 |
| --- | --- |
| 确定 VHH | VHH profile 或严格 IMGT 证据。严格证据在 42 F/Y、49 E/Q、50 R/C、52 G/F/L/S 中至少命中三处。 |
| `contextual` | 独立单域或已识别单域融合中，四个 FR2 位点均有无插入码的明确残基，且同时命中 42 和 50，或无插入码的 118 位为 R。标为 VHH 并待复核。 |
| `topology` | 较弱或无 hallmark 时，已识别的 3–40 aa 接头连接单域与 Fab／Fc 等模块，或变量域位于已识别 Fc 的铰链之前。标为 VHH 并待复核。 |
| `constant_junction` | 与相邻 CH1 或 CL 最多隔三个残基，且满足任一条件（严格或较宽 IMGT 证据，或 HMM 与 V 均为 alpaca）。保留 VH 并待复核。 |

域级 `classification` 保存规则、可用位点和证据来源。严格规则保留检测置信度，`contextual` 与 `topology` 的分类标为暂定。分类表达序列及拓扑推断。来源归属与自主抗原结合仍需独立证据。[VHH 与其他单域的区别，Evers 等](https://pmc.ncbi.nlm.nih.gov/articles/PMC12591594/)

Batch 和 Editor 仅为需要复核的域显示控件。同序列、同当前类型且同规则的拷贝可一起确认或切换。切换保留 ASEQ、特异性标签及 Kabat／IMGT 映射，清除不再适用的配对与二硫键，并更新构型。确认和切换可在 Editor 历史中撤销与重做。对同一 ASEQ 刷新编号时，除三项 alpaca 一致的情况外，待复核标记仍保留。回归覆盖严格、宽松与零 hallmark 的融合域、常规 trastuzumab VH、Fc 末端融合、DVD-Ig、Fab 邻接冲突、编号保留和状态刷新。[服务回归](../apps/sequence_service/test_recognize.py) · [核心编辑测试](../packages/core/src/abml-edit.test.ts) · [编号刷新测试](../apps/web/src/editor-state.test.ts) · [Batch／Editor 浏览器验收](../scripts/verify-batch-browser.mjs)

串联 scFv 导入按不重叠的相邻模块记录暂定配对。有竞争配对或反向短接头时会提示复核。单链 Fab 保留的 IgG1 上铰链可参与候选键定位。两条重链各有唯一 Fab 臂、且两条常规轻链序列完全相同时，导入为每个轻链副本保留独立记录，并标注其显示配对可互换。识别到的末端融合域不妨碍共同轻链判定，但未知内部片段不会被当作常规间隔。

CrossMab Fab（Fc 长链为 `VL–CL–H–CH2–CH3`，短链为 `VH–CH1`）仍须核对相互吻合的上下铰链接点后才归属转移片段。CH1 末端有少量已支持的电荷或同种异型差异时，不必与 faricimab 序列完全一致；没有接点证据或候选不唯一时，不能只按域名确认转移或成键。跨链 dsFv 与同链 ds-scFv 的导入候选要求唯一双向 VH/VL 配对、精确 Kabat 位置（44/100 或 105/43）、实见 Cys，且不占用已有键的端点。候选不代表实测连接。

截短 Fc 可在 CH2 起点证据明确时保留短铰链，C226/C229 替换不等于存在该位点的键。识别出有完整侧翼的一至三段 IgG3 重复铰链后保留 `H`，并提示复核其多态性和连接。只有重复基序、缺少侧翼的候选仍保留 `X`。识别到的 IgG2/IgG3 CH3 `SLSLS` 尾部补齐 EU 445–447，缺少可信锚点时提示复核。

在 **Sequences** 悬停可变域残基，即可查看 Kabat 和 IMGT 标签及来源。插入码会原样显示，例如 Kabat `44A`。链上游长度未知时，链位置显示为未解析。修改 ASEQ 后可在 **Info → Domain** 点击 **Re-annotate**，撤销到原序列时可恢复原绑定。会话 JSON 保存编号证据和序列。复制纯 AbML 时保留标准 AbML 域、配对引用、序列和注释。

| 复核问题 | 当前行为 |
|---|---|
| Protein A 与 Protein L | RF 需要可定位的 EU R435/F436，并显示另一物理链的 H435/Y436。单个位点 H435R 单独标注。IgG3 不做专项评审。IHH-AAA（I253A/H310A/H435A）降低 Fc 的 Protein A 结合，VHH 可能贡献独立的可变区结合。Protein L 提示已知轻链类型。仅凭 κ 注释无法确定 Vκ 家族或配体结合。[Protein A 配体比较](https://doi.org/10.1002/btpr.2622) · [Protein L 与人 Vκ](https://doi.org/10.1016/S0021-9258%2818%2945867-X) |
| KiH 与 IgG4 铰链 | 选定带额外二硫键的 KiH 设计时，可通过 KiH 二硫键预设检查两条不同链的位点。有 Fc 配对时也能评审反向 KiH（Y349C knob／S354C hole），以及 DD–KK／ART-S3 伴随的 S354C/Y349C。已有明确 Fc 配对的其他构型，若两侧分别只在 354 和 349 形成唯一互补 Cys 证据，导入也可给出 CH3 预测键；仅看到两条 Fc 链不够。模板和已识别的 IgG4 供给序列显示 EU S228 或 P228，成对铰链还检查 S228P 单侧状态。CH3 检查 R409 与 R409K/D。[普通 KiH](https://doi.org/10.1093/protein/9.7.617) · [增强 KiH](https://doi.org/10.1038/nbt0798-677) · [IgG4 铰链](https://doi.org/10.3389/fimmu.2014.00520) |
| YTE、LS 与效应目标 | 只有 EU 序列签名可确认时才说明 FcRn 设计用途。模板和已编号供给序列均可复核。IHH-AAA 可缩短半衰期。`MOD:ENHANCEADCC` 与已确认的低效应特征共存时显示目标冲突，包括 TM、PVA-ΔG236、LALAGA、D265A、G236R/L328R、IgG1σ、L235E、P329A/S/R、N297 非 Asn、S298P、T299 非 Ser/Thr 及明确的 IgG4 Fc 参考。SDIE、DLE 和 GASDALIE 的 EU 签名也可触发冲突检查。含 K322A、P329G 或 P331S 的构型另显示 C1q/CDC 复核项。PVA-ΔG236 需有 EU G236 删除证据，不能只按邻近 substitutions 推定。ADCC、热稳定性和半衰期仍以具体构建体的测定为准。[YTE 研究](https://doi.org/10.1074/jbc.M604292200) · [LS 研究](https://doi.org/10.1038/nbt.1601) |
| dsFv 位点 | 可在 **Modification → Disulfide** 应用并管理预设。需要唯一且双向引用的 VH/VL 对及两处精确 Kabat 标签。`44A` 或 IMGT `44` 不能替代 Kabat `44`。报告由后端定位的实际残基，标明原始残基是否有声明。同链 VH–L–VL 的 ds-scFv 也以物理链位置显示候选位点与声明的链内键。预设添加的是提议键，实测连接需独立验证。[编号来源](https://patents.justia.com/patent/6558672) |
| 末端、接头和候选位点 | 区分 K447 在链末端、位于融合链内部、在供给序列中缺失或已记录删除。非末端 CH3 的 K447del 可单独追踪。已验证的 CH3 尾部与融合域或接头直接相邻时，也可记录 G446del/K447del；标准 G4S 重复接头保留首个 G。供给序列的 N 端 Q/E 会提示焦谷氨酸候选。若首个可变域前有未知前导区，则按可能的信号肽给出条件性提示。VH–VL 或 VL–VH 按实际长度分级，包含 0 aa 直连。候选基序可跨供给序列与参考模板边界。经典 `N-X-S/T` 基序排除 X 位的 Pro。第四位为 Pro 时保留候选并提示可能性降低。符合规则的 Fc EU N297 单列为 `FC-N297-GLYCAN`。CDR 和接头新增中风险脱酰胺、异构化基序提示，符合参考的恒定区基序会从这两类提示中过滤。`EXTRA-CYS` 也覆盖未编号的供给残基和连接未解析的链间位点。转移至 CrossMab CH1 的 C220 也纳入连接复核。VHH 中 IMGT 27–65 与 105–117 区间成组出现非经典 Cys 时，单列为域内键候选。提示仍按所在区域标注，并单列 CDR M/W、Fc M252/M428 氧化位点。序列与拓扑仍匹配的非预测 S–S 端点不报游离 Cys。位置示例每种规则每条链列 20 处，多余的报告数量。软件保留输入序列。[短 linker 研究](https://doi.org/10.1073/pnas.90.14.6444) · [Asn/Asp 风险](https://doi.org/10.1371/journal.pone.0100736) |

T05、T06 的负对照包括单／双侧 RF、普通 KiH、同链 CH3、未经证实的家族、`NPT`、掩码、跨链伪基序、`NGTP` 和内置末端候选。M5 验收还核对 Cλ 的 Kabat 标签、IgG1/IgG4 两方向模板边界只保留一个 G341、IgG4 模板提示及 IHH-AAA/VHH 的 Protein A 提示。M1/M3 的 Cλ C214、REM Fab/铰链键、非末端 K447del、IgG2 ΔG236 和 ds-scFv 分别在服务端定位、核心装配或往返用例中核对。逐链导出核对 FASTA、域后突变与两套配色。Batch PDF 核对工程提示和 Fab 键线的矢量坐标。[核心回归](../packages/core/src/engineering-review.test.ts) · [逐链下载](../scripts/verify-chain-downloads.mjs) · [Batch 验收](../scripts/verify-batch-browser.mjs)

## 可变域 N 端与接头边界

整链识别对高置信度（E-value ≤ 10⁻⁸ 且模型覆盖率 ≥ 0.8）的非拆分 VH、VL 和 VHH 检查原始 HMM 比对起点。坐标按零基计算，最早候选起点为 `max(上游命中终点, HMM 包络起点)`，链首以 0 为上游终点。候选区须有 1–3 个残基，且长度不得超过零基 HMM 模型起点，即比对跳过的模型位点数。缺少包络或模型区间、低置信度及超出长度的命中均保留原始起点。对应测试为 `test_envelope_supported_n_terminal_residue_joins_the_first_variable_domain` 和 `test_variable_nterm_restores_linkers_or_respects_a_preceding_gap`。[边界测试](../apps/sequence_service/test_recognize.py)

已有完整匹配的标准接头保留原切点。否则从原比对起点向 N 端逐位检查，使用保留最长标准接头的切点。标准接头包括仓库定义的 G/S 或 GKPGS 重复、EAAAK 重复、单个 G3–5S、Whitlow 218、Bird 和 DVD 接头。检查也覆盖参考支持的 CH3 尾段之后及 CH1 上铰链之后。前一域后无匹配接头时，按包络恢复自定义接头或未知前导区之后的可变域残基，并保留参考支持的 CH3 尾段。比如标准接头之后的 `IQLTQ` 或 `QVLTQ` 缺少 IMGT 首位残基，接头末端的 S 仍归接头。对应测试为 `test_variable_nterm_preserves_the_longest_exact_linker_in_the_envelope` 和 `test_variable_nterm_protects_the_reference_supported_ch3_tail`。[接头和 CH3 测试](../apps/sequence_service/test_recognize.py)

`junction_adjustment` 保留原始一基比对坐标。HMM 包络、精确接头和参考支持的 CH3 尾段只影响结构化边界记录。恢复的残基写入可变域的 `domain_sequences`（`ASEQ`），ANARCI 对最终序列编号。包络与接头匹配给出暂定边界，信号肽切割位置仍需独立证据。真实模型的 `test_variable_nterm_with_default_hmmer_and_anarci` 核对逐段拼回输入、两套编号与 ASEQ 的绑定以及 CH3 双删除。短 Fab 接头和同一可变域两端均调整时的证据，分别由 `test_short_serine_linker_requires_a_tethered_fab_and_complete_ch1_start` 和 `test_variable_nterm_and_observed_fab_seam_retain_evidence_without_warning` 覆盖。[端到端测试](../apps/sequence_service/test_recognize.py) · [七套基准](stage-5-patent-benchmark.md#可变域-n-端与标准接头边界回归)

## VHH 真实样本验收

使用 Git 中的[默认参考库](../reference/default/README.md)，运行 `sh scripts/test-sequence-service.sh`。这组验收经 `POST /v1/annotate` 提交仓库冻结的公开序列，使用真实 HMMER 和 ANARCI，不替换扫描或编号结果。断言域边界、AbML 逐段拼回原序列，以及 Kabat/IMGT 编号绑定到对应 ASEQ。

- **Ozoralizumab**：三段 VHH 与两段接头；首、末域通过无插入码的 IMGT R118 证据识别。另单独输入原链的第一段，核对独立 VHH 导入；这不是另一条独立登记的药物链。[来源清单：WHO INN 105、GSRS](../apps/sequence_service/acceptance/independent-full-chain-v2-manifest.json#L859)
- **Caplacizumab**：两段 VHH，中间的 3 aa 接头保留为 `L`；覆盖严格位点证据。[来源清单：加拿大产品专论、公开序列](../apps/sequence_service/acceptance/independent-full-chain-v1-manifest.json#L12)
- **Envafolimab**：公开 VHH–Fc 亚基序列识别为 `VHH–H–CH2–CH3`，保留严格位点识别。[来源清单：WHO INN 120、GSRS](../apps/sequence_service/acceptance/independent-full-chain-v2-manifest.json#L582)
- **Trastuzumab**：同时提交重链与轻链；保留 VH/VL 及常规 Fab 配对，作为误判反例。[冻结序列及来源](../apps/sequence_service/acceptance/patent-truth.csv#L3)

- **NbALFA（PDB 6I2G，entity 1，链 A）**：从[冻结的沉积链 FASTA](../apps/sequence_service/acceptance/6i2g-nbalfa-chain-a.fasta)取原样第 3–124 位作为独立域输入，不改任何残基。ANARCI 给出 IMGT `Y42/R49/R50/M52/W118`，只满足 42/50 两个位点，既不满足严格三位点规则，也不满足 R118 规则。HMM 初判高置信 VH，FASTA API 导入后变为 VHH。以含 N 端 `SG` 的完整沉积链作对照时，导入保留 `X–VH`，不删除输入残基。[RCSB 结构](https://www.rcsb.org/structure/6I2G) · [沉积序列 FASTA](https://www.rcsb.org/fasta/entry/6I2G/display)

NbALFA 是公开结构中的羊驼 VHH；此处的 Vincke-like 指软件的 42/50 判定条件，不表示该样本来自 [Vincke 等的人源化研究](https://doi.org/10.1074/jbc.M806889200) 或经过人源化。上述样本分别覆盖 42/50、R118 和严格位点路径，不用于估计所有 VHH 的导入准确率。

## 交互编辑与导入的判定边界

| 操作 | 如何解读结果 |
|---|---|
| 编辑 VH–CH1 或 VL–CL 接缝 | 在域首插入或删除 1–2 aa 时，原有参考编号跟随保留的残基，不会因链内位置改变而整体偏移；模板不会给新插入的残基分配参考坐标。IgG1(REM) 沿用 IgG1 的 H–CL 参考连接。 |
| 手动声明 S–S | 可用 Cys 的估算预留免疫球蛋白域内保守键，并考虑已占用的连接。缺少可用位点是复核提示，不是实测结论。同链 ds-scFv 也在提示中标明预测或注释证据。 |
| 读价态与拓扑 | 显式特异性互不重合的 VH–VL 标记为未解析，不计有效价态；明确标注特异性或 `ANTI` 的 `X` 可计入。倒置域序、零长接头、非典型配对等仍可留作草图复核；化学交联剂 `C` 不接受氨基酸 ASEQ。旧文本中的 CH2–CH2 直接配对仍可读取，新模板和自动配对不生成它。 |
| 读 Fc 工程标记 | IgG4 的 L235E 可与 S228P 分别管理。IgG4 cFAE 识别同一 Fc 单元中的 CH3 `F405/R409` 与 `L405/K409`：预设只在所选侧写入 F405L+R409K，Swap 把双突变移到对侧，原侧恢复；两侧必须有适用的 CH3 参考和残基证据。软件不自动写入铰链 S228P，也不把序列互补或 AbML `*` 当作交换成功的证明。旧 `F405L`/`R409K` 单突变标记不再被视为 IgG4 互补对；旧项目仍可打开，可删除历史标记，或在有绑定编号证据时撤销旧序列编辑。[IgG4 双突变/对侧 CH3 参考实例（两亲本均有 S228P）](https://patents.google.com/patent/WO2018141863A1/en#p1030) · [IgG1 cFAE 原始研究](https://doi.org/10.1073/pnas.1220145110) |
| 检查序列导入 | 区分经典和工程接点；共享轻链若无法唯一指派，显示待复核而非确认两条键。常见 IgG1 等位背景不作为工程替换；末端缺失与下游还有域的 CH3 分别处理。 |
| 检查结构图 | 典型 IgG Fc 的糖链向两侧 CH2 外侧绘制；含 CH4 的 IgM/IgE 类 Fc 图按 CH3 示意。图元表示候选位点，糖型与占有率需实验测定。铰链上的 S228P 是突变标签，不表示新增 S–S。 |

### 突变操作范围

- 普通 Apply 默认只写选中的物理域。对称预设可在配对侧也可编辑时选择双链。Apply combination 只处理同一链上属于组合的相邻域。无选择时 Apply all 遍历所有目标。无效选择不得回退到全局。
- Apply pair 只处理当前配对。无选择且有多对时 Apply all pairs 为每对分别预览角色。新配对可独立换向，部分完成时沿用已有角色，已应用时在 Applied mutations 中交换。多链存在未配对或歧义时阻止整笔配对编辑。未配对时禁用成对应用，旧记录仍可单侧移除或还原。
- RF 每对默认新增一侧。已有角色优先，否则沿用已有 KiH 分配或当前选择。应用前可单独反转任一对。双侧记录保留并如实展示。部分完成时只补缺少的目标，面板列出链和域。以两对为例，单独反转第二对后，目标可从链 1、3 变为链 1、4。
- Remove、Revert 与应用共用目标。组合用 combination，单对用 pair，全局用 all，多对用 all pairs。当前域的普通编辑不会把对侧误报成未配对。重复组合从选中域按相邻关系定位，不能跨链或跳过中间域。[原型](../.specs/prototype/fc-targets-and-diagram-parity.html)
- 单一参考亚型隐藏不兼容项。混合参考中，部分兼容时显示适用亚型并禁用，全部兼容仍要通过各目标的编号与冲突检查。全局操作不会略过失败的目标。移除与还原复用相同范围。已应用列表保留单侧操作。
- [单域、同链组合、配对方向与原子提交](../packages/core/src/fc-engineering.test.ts) · [混合亚型、换向与撤销验收](../scripts/verify-editor-browser.mjs)

### Fc 配对和工程编辑

- 序列识别优先采用唯一的互补 Fc 工程角色。两条兼容 Fc 链各有一套相邻、高置信度的 `CH2–CH3`，且没有竞争的 CH3 或冲突角色时，输出双向非共价 `CH3:CH3`。这适用于 IgG1、IgG1(REM)、IgG4 以及铰链 C226S/C229S 的 IgG1。只识别到一侧异源角色时发出 `fc_pairing` 复核提示。两条 IgG1(REM) 都只满足暂定的 E356K 角色时仍可作为兼容 Fc 配对。[序列回归](../apps/sequence_service/test_recognize.py) · [真实模型与 Library 回归](../apps/sequence_service/test_api.py)
- 铰链键依据局部 EU 位点证据独立判断。兼容 Fc 的非共价配对不产生 CH3 二硫键，IgG2/IgG3 铰链连接仍需复核。`CH2:CH2` 继续接受手工输入。CrossMab 的 Fab 和铰链键保留各自的域与残基证据。[二硫键语法](abml-grammar.md#二硫键校验和编辑) · [序列回归](../apps/sequence_service/test_recognize.py) · [CrossMab 残基回归](../apps/sequence_service/test_crossmab.py)
- Fc 工程单元识别需要 `H:H`、`CH2:CH2` 或 `CH3:CH3` 双向互指。Fab 才能在 CH1/CL 互指时进入交叉拓扑判断，Fv 也要求 VH/VL 互指。含 `CH4` 或 `CHS` 的链排除在 IgG Fc 工程及参考亚型选择之外。只有域双方均唯一时才从链级配对推断伙伴。重复域必须明确互指，已有伙伴不可借用。[Fc 工程回归](../packages/core/src/fc-engineering.test.ts) · [CrossMab 拓扑回归](../packages/core/src/crossmab.test.ts) · [双语提示回归](../apps/web/src/sequence-import-language.test.ts)
- 已有跨链 Fc 关联时，复制链会保留原链的配对，副本不会再连回原链的其他 Fc 域。两条已编号 Fc 链之间没有连接时分列绘制。两条 Fc 的接口域均未编号时可预览二聚体轮廓。[复制回归](../packages/core/src/abml-edit.test.ts) · [布局回归](../packages/core/src/abml-render.test.ts)
- CH3 电荷对按参考背景残基拆成明确的角色变体，不再出现 `D/E356K`、`K/R409D` 这类含糊记录。EU356 在 IgG1 的 G1m1 异型为 D356、在 nG1m1 异型及 IgG4 为 E356；EU409 在 IgG1 为 K409、在 IgG4 为 R409。因此 `DD–KK` 有 `DDKK-pos-D`／`DDKK-pos-E` 与 `DDKK-neg-K`／`DDKK-neg-R`，`ART-S3`（ART-Ig 平台中 Chugai 后续文献所称的经典单对版本）有 `ARTS3-pos-D`／`ARTS3-pos-E` 与 `ARTS3-neg`。可用性读取绑定证据而非仅冻结参考，证据判定为 `G1m17,nG1m1` 的 IgG1 命中 `-E` 变体。配对只看角色家族与正负号，两条链的背景后缀可以不同。完整的 DD–KK 签名优先于同号的 ART-S3 子集签名。[预设标识符](abml-grammar.md#预设标识符) · [Fc 工程回归](../packages/core/src/fc-engineering.test.ts) · [残基与背景回归](../packages/core/src/fc-sequence.test.ts) · [识别回归](../apps/sequence_service/test_eu_numbering.py)
- **Fab 键同步。** C220S 或删除上铰链后，清除失效的 H–CL 位点记录和无位点依据的常规声明。能在新序列定位的其他 Cys 配对保留，并据此更新双向声明和计数。会话保存本次移除的记录。单独回退时核对域、序列和占用情况，证据不足时提示复核。仅当原编号核实 EPKSC 对应 EU 216–220、保留 EU 221 锚点且编辑记录吻合时，截短才沿用原编号。恢复时还需对应的删除记录。[会话、占用与自定义键测试](../apps/web/src/editor-state.test.ts)
- 上铰链 EU C220 有两种处理方式，都在 **Modification** 中提供：`C220S` 取代该位点，`H-upper-del` 删除 EU 216–220 的 `EPKSC`。两者只对 IgG1 与 IgG1(REM) 开放，因为 IgG4 为 G220、其轻重链键在 CH1 C131。目标链的 EU220 若与某个 `CL` 域有已声明的 Fab 二硫键，套用前给出阻断式确认，因为该编辑会移除真实的链间成键。CrossMab 的交叉重链同样缺少 EU 216–220，但那是上铰链转移到伙伴 CH1，不作为上铰链删除：该角色只在序列服务已命名时才按导入识别。[Fc 工程回归](../packages/core/src/fc-engineering.test.ts) · [删除与锚点回归](../packages/core/src/fc-sequence.test.ts) · [识别回归](../apps/sequence_service/test_eu_numbering.py)
- 预设套用到的起点残基既不是参考残基也不是目标残基时（例如非参考起点的其他允许替换），应用前进入确认对话框并说明实际使用的起点和终点残基；应用后由 `PRESET-NON-WT` 复核项长期保留该事实，依据是 `fcEdits` 记录的起点残基与规则参考残基的比对。位点检测错误是另一类问题，由绑定编号的参考残基校验直接拒绝。[覆盖与复核回归](../packages/core/src/fc-engineering.test.ts)

### 审计新增的对照

- **格式识别。** 当 `VH–CH1` 与 `VL–CL` 互配且 CL 下游有 Fc 时，拓扑标为 CrossMab Fab。CH3 位于 CL 上游时不作为交叉依据。手工 IgE 示意中的两个 Cε2 键对应相反链的 C241 和 C328。手工 VHH 拆分可在 FR1 设边界，拼接后恢复所用参考序列。[CrossMab 测试](../packages/core/src/crossmab.test.ts) · [模板测试](../packages/core/src/abml-render.test.ts) · [人 IgE Fc 链间键研究](https://pubmed.ncbi.nlm.nih.gov/1828428/)
- **Protein A 与 FcRn。** 双侧 RF 提示 Fc 介导的 Protein A 结合预计丧失，已声明的 IGHV3 或 VHH 可贡献可变域结合。涉及 IgG3 的链不推断 Protein A 结合。审查同时识别独立 H435A/Q/E、残留 I253A/H310A、H435Q，以及 YTE/LS 与 IHH 同时存在的风险。`IHH-AAA` 要求同一链上 CH2 紧接 CH3，且分别通过当前序列的指纹与替换证据核验。插入 X 或接头会解除组合判断，仍可显示独立编号和替换。IgG4-PE 要求同一链的 IgG4 H 紧接 IgG4 CH2，分别支持 S228P 和 L235E。[工程审查回归](../packages/core/src/engineering-review.test.ts) · [Medesan 等，1997](https://doi.org/10.4049/jimmunol.158.5.2211) · [Kim 等，1999](https://doi.org/10.1002/%28SICI%291521-4141%28199909%2929%3A09%3C2819%3A%3AAID-IMMU2819%3E3.0.CO%3B2-6)
- **公共参考。** IgG1σ 的命名要求七个已发表的替换均满足。工程提示描述序列风险和建议复核的测定读数。[NCBI 收录的 IgG1σ 变体比较](https://pmc.ncbi.nlm.nih.gov/articles/PMC6698826/) · [Cλ 参考与回归](#cλ-参考与回归)

- **N297 图元。** 可靠 EU 297 映射定位 CH2 上的实际连续三个残基。IgG1 WT、N297A、N297D 与 T299A 的图元计数为 1、0、0、0。NPT 排除，NGTP 保留候选并提示第四位 Pro。编号证据不足时沿用构型示意，显式 `!` 和糖链显示开关优先决定隐藏。N297 候选丢失后，仍按序列扫描其他位置的候选。人 IgE 的已报道位点 Cε3 N394 与 IgG Cγ2 EU N297 各用本身坐标。[IgG1 实测](https://pmc.ncbi.nlm.nih.gov/articles/PMC2629253/) · [基序侧翼](https://pubmed.ncbi.nlm.nih.gov/14514714/) · [人 IgE 位点](https://pubmed.ncbi.nlm.nih.gov/25824821/) · [图元回归](../packages/core/src/abml-render.test.ts)
- **同种型与 CDC。** IgA、IgM、IgE 手工或旧项目允许查看真实 ASEQ，缺少序列的重链恒定域保持未知。有未解析片段时，整分子 FASTA 和序列 PDF 保持禁用。浏览器验收使用对应 UniProt 条目的 Ig-like 1 片段。CDC 提示使用无歧义参考，要求参考端与观测端同时匹配 K322A、P329G 或 P331S 的定义。IgG4 参考自身为 S331，IgG1 参考为 P331。在 IgG1 上证实 P331S 才提示该替换的 C1q/CDC 关联。[IgA1 P01876](https://www.uniprot.org/uniprotkb/P01876/entry) · [IgM P01871](https://www.uniprot.org/uniprotkb/P01871/entry) · [IgE P01854](https://www.uniprot.org/uniprotkb/P01854/entry) · [第 331 位实验](https://pubmed.ncbi.nlm.nih.gov/8106388/) · [工程审查测试](../packages/core/src/engineering-review.test.ts) · [序列导出测试](../scripts/verify-chain-downloads.mjs)


### Fc 突变目录与编号证据

**Editor → Modification → 预设详情** 覆盖工作簿 `MultiAb-toolkit_Fc突变审校与增补完整对比表.xlsx` 的「现有 Fc 突变审校」第 5–25 行和「建议增补 Fc 突变」第 5–27 行。界面按当前预设规则列出 EU 位点、结构域、参考亚类和工程用途。工作簿行号、原文、审计状态和估算数量仅用于内部溯源。详情卡的临床示例和期限参考分别按可核对的来源展示。IgG1 与 IgG4 cFAE 分别保留来源记录。PAA-PG 来自规则页的组合提示，在系统中定义为 IgG4 S228P 加 F234A/L235A/P329G，临床使用与专利范围待查。[目录及出处](../apps/web/src/fc-preset-catalog.json) · [目录测试](../apps/web/src/sequence-import-language.test.ts)

| 规则 | 操作与验收 |
| --- | --- |
| 同链 EU 435 互斥 | RF 使用 H435R/Y436F，IHH-AAA 的 CH3 使用 H435A。直接替换被阻断，AbML 的冲突声明报错。导入 RF 与 CH2 I253A/H310A 共存时保留实测位点并警告组合不完整。[编辑测试](../packages/core/src/fc-engineering.test.ts) · [序列服务测试](../apps/sequence_service/test_api.py) |
| RF 邻近与对称 RF | 同链验证到 RF 和 N434S/N434A 时允许保存并提示复核 FcRn 结合。唯一配对的两条 CH3 均具有 RF 时提示 Fc 介导的 Protein A 结合受影响。整分子的 Protein A 结合也受可变域和配基影响，实际 FcRn 结合和半衰期依实验判定。[复核测试](../packages/core/src/engineering-review.test.ts) · [配体研究](https://doi.org/10.1002/btpr.2622) |
| IgG4 铰链和 CH3 | IgG4 Fc 带有已确认的 EU S228 时，可在 Modification 复核并对该铰链补齐 S228P。缺少可用坐标时显示证据状态。KiH 或 ART-S3 背景的 R409 提示可评估 IgG4-R409K。IgG4 cFAE 的 CH3 伴链必须保留 F405/R409。[IgG4 组合编辑测试](../packages/core/src/fc-engineering.test.ts) · [R409K 研究](https://pmc.ncbi.nlm.nih.gov/articles/PMC7077836/) |
| KiH 方向与新角色 | 导入接受 knob S354C/hole Y349C 及互换方向。两条链各有唯一可用端点才给出预测二硫键。ZW1、EW-RVT 只有完整互补角色才用于配对，单侧命中提示补链。新建 KiH 二硫键仍使用经典方向。[导入测试](../apps/sequence_service/test_api.py) · [ZW1](https://pmc.ncbi.nlm.nih.gov/articles/PMC4866497/) · [EW-RVT](https://aacrjournals.org/mct/article/12/12/2748/91565/A-Heterodimeric-Fc-Based-Bispecific-Antibody) |
| 组合及尾端证据 | 导入优先完整超集，如 GASDALIE 优先于 DE/DLE/GAALIE。QL、IHH-AAA、LPLIL 分别需要 N→C 紧邻的 CH2/CH3。LPLIL 仅在导入序列命中时识别。已验证的 CH3 尾端或融合边界若同时删除 G446/K447，显示 GKdel；单删 K447 显示 K447del。共享位点（如 LS 和 QL 的 M428L）仍被保留设计使用时随其保留。[EU 测试](../apps/sequence_service/test_eu_numbering.py) · [编辑测试](../packages/core/src/fc-engineering.test.ts) |
| MOD 术语 | `REDUCEFCRN` 表示 FcRn 结合减弱，`ENHANCEFCGR` 与 `ENHANCEFCGR2B` 分别表示一般 FcγR 和 FcγRIIb 结合增强，`ENHANCECDC` 表示补体活性增强设计。术语描述预设用途，强度和适用性取决于分子和测定。[语法](abml-grammar.md#预设标识符) · [服务端和编辑器一致性](../apps/sequence_service/test_eu_numbering.py) |

## IgV 基因型证据

- ANARCI 2026.2.13.2 复用编号的 HMMER 命中和对齐状态。指派把 128 个匹配态投影回当前域序列，按 germline 参考的非缺口位置计算一致度（相同残基数 ÷ 参考非缺口位置数）。先在命中链型的所有可用物种中选一致度最高的 V 等位，再在该 V 物种的 J 库中选一致度最高的 J 等位。指派失败或任一片段缺少正一致度命中时显示不可用，已得到的 Kabat 和 IMGT 编号仍可使用。
- 一致度是与 ANARCI 随包参考的序列相似性。它用于复核指派，无法确证抗体的基因来源。Faricimab 的 λ 臂 HMM 命中 rhesus，V 指派为 human IGLV3-21*02，V 和 J 一致度均为 100%。Sonelokimab 的 N 端 VHH 开放物种后匹配 alpaca IGHV3-3*01（约 84.7%），仅限 human 时会指派给 human IGHV3-23*04（约 81.6%）。因此开放物种并同时保留 HMM 与 germline 的结果。V 一致度低于 0.80 时优先提示复核，其余情况下检查两项物种是否一致。
- 服务在全链导入和单域刷新中，以最终规范化 ASEQ 的 SHA-256 和域类型绑定 IgV 证据。它只依赖该域序列。序列或链型改变后需重新指派。VH/VHH 分类复核复用同一重链比对。会话 JSON 保存只读证据，AbML 导出只携带结构。CL 使用已绑定的恒定域比对参考（P01834 对应 IGKC，P0CG04/P0DOY2/P0DOY3/A0M8Q6 分别对应 IGLC1/2/3/7）。
- [服务已知答案与容差](../apps/sequence_service/test_api.py) · [ASEQ 绑定回归](../packages/core/src/variable-numbering.test.ts) · [复核提示测试](../apps/web/src/inspector-reference.test.ts)

## 构型图的证据边界

金色 S–S 表示输入声明或当前注释支持的连接。配对域按 ID 归并，声明和注释覆盖同一连接时取较大键数，避免相加。只有残基注释能提供端点编号。有匹配的 EU 映射时显示 EU，否则明确标为域内位置。只有拓扑声明时保留域名和键数。例如 IgG1 参考铰链的两条键分别提示 EU C226 和 C229。上铰链片段随所属 CH1 移动。

CH3 凹凸取自构型符号，额外二硫键另读连接证据。糖链图标不表达具体糖型、占有率或实测结果。详见[渲染验收](stage-2-acceptance.md#editor-抗体图)及[端点与位点测试](../packages/core/src/abml-render.test.ts)。

## Gallery 的 CVL006 研究构建体

- [Wang 等，Antibody Therapeutics，2025](https://doi.org/10.1093/abt/tbaf012) 的[补充图 S3A](https://pmc-oa-opendata.s3.amazonaws.com/PMC12202206.1/supplementary_figures_tbaf012.docx) 图注明确为 CVL006，原始 SPR 图内可读样品编号前缀 `W3256-U15T2.G6-1`。可在[作者预印本第 10 页](https://www.qeios.com/read/O2YWWI/pdf#page=10)复查。
- [US20230242645A1 表 4 及权利要求 11](https://patents.google.com/patent/US20230242645A1/en) 给出 W3256-U15T2.G6-1.uIgG1 两条完整多肽，同族 [WO2021147829A1](https://patents.google.com/patent/WO2021147829A1/en)。按论文研究样品对应的专利构建体展示，未独立核实临床批次。
- SEQ ID NO. 13 重链 451 aa，SHA-256 `25470dc5c9e584f9b6e058071c147ef353b4e0d71cc6cf72fd0dcc3170c00eca`。SEQ ID NO. 14 融合轻链 335 aa，SHA-256 `2aeafd0e7e9341b440c66894861556e97749d315cc57d3e881f4a6cf0bc0bf91`。哈希按大写氨基酸序列计算，不含 FASTA 标题或换行。
- H/L/H/L 四条物理链，重链识别 VEGF，融合轻链按 PD-L1、VEGF 排列。成键为序列模型注释。[映射与布局](../apps/web/src/gallery.test.ts) · [逐链 FASTA 和二硫键验收](../scripts/verify-editor-import-browser.mjs)

## Library 轻链恒定区替换

只有保留 Library 域来源、未拆分且序列仍匹配参考的 CL 提供替换。追加按域重映射来源，手动改序列后取消资格。切换 IGKC 和 IGLC1 使用[恒定区参考](../packages/core/src/sequence-references.ts)，仅替换选中域，VL 保持不变。重新比对并校验序列指纹和参考后一起提交，配对 Cys 在两条参考中的域内位置分别为 107 和 105，下游链坐标按长度差调整。失败保留原记录，成功可一次撤销。[浏览器验收](../scripts/verify-editor-import-browser.mjs)

### scFv 末端与自动 Fab 交换

Ivonescimab 重链的 VL 在 718 结束，719 位 R 独立保存为长度 1 的 L。布局判定允许唯一配对的末端 scFv 后保留一个无伙伴、长度 1 的接头。VH 和 VL 横向间隔 104 个图形单位，接头随末域定位。独立及串联 scFv 在计算模块数时同样排除该末端接头。后续功能域或参与配对的接头不享受此规则。[布局回归](../packages/core/src/abml-render.test.ts) · [边界与拼链](../scripts/verify-sequence-boundaries.mjs)

CrossMab 优先使用已有有效臂记录。常规 Fab 或 CH1–CL 交叉臂无记录时，先确认双向唯一配对、无歧义的 CH1 EU 参考、相邻铰链和各自 ASEQ。IgG1 或 REM 要求常规铰链以 EPKSC 开始或交换后 CH1 以该片段结束。IgG4 要求铰链以 ESKYG 开始，无需转移。边界调整仅在点击交换时与域交换一起提交。保留未受影响的键，随域一起移动的键降为预测，单端移动的旧键失效。反向交换还原构型，原始证据可用撤销恢复。拓扑不支持、序列冲突或缺边界时不开放交换。[核心测试](../packages/core/src/crossmab.test.ts) · [浏览器验收](../scripts/verify-crossmab-browser.mjs)

### 突变资料的口径

2026-12-13 核对目录。EU 位点、组合与允许的亚型由[预设规则](../packages/core/src/fc-preset-rules.ts)和[编辑测试](../packages/core/src/fc-engineering.test.ts)约束。示例只代表文献中的相应设计，可能同时包含其他改动。没有足够证据的字段显示未明确。参见[多特异性分子综述表 1 和表 2](https://pmc.ncbi.nlm.nih.gov/articles/PMC12818813/)、[Fc 变体对照](https://pmc.ncbi.nlm.nih.gov/articles/PMC11262234/)和[Faricimab 审评资料](https://www.accessdata.fda.gov/drugsatfda_docs/nda/2022/761235Orig1s000PharmR.pdf#page=18)。LPLIL 和 VLPLL 在文献中的实例归属需区分，目录不将 margetuximab 作为已核实的 LPLIL 案例。

专利链接按公开号定位，US、EP、IL 分别指美国、欧洲及以色列，WO 为国际公布。仅显示对应文献页面明列的期限参考，不从优先权日、申请年或其他同族成员推算。例如 [US8367805B2](https://patents.google.com/patent/US8367805B2/en) 的日期只对应该美国文献。排除与用途不符的 [EP0689549](https://patents.google.com/patent/EP0689549A1/en) 和缺乏 FES 归属依据的 [US7704497](https://patents.google.com/patent/US7704497B2/en)。链接是检索线索，未对各国权利要求、法律状态和有效期进行法律鉴定，不构成 FTO 意见。[目录和日期测试](../apps/web/src/sequence-import-language.test.ts)

下列信息来自公开来源，和工作簿的 44 条记录分别标注。临床计数只给出本轮可追溯的下限，按分子去重，不将链数、试验数或专利实施例当成分子数。暂时无法确认的字段不填 0。

| 项目 | 核心资料及临床证据 | 专利证据与限制 |
| --- | --- | --- |
| C220S | 至少 2 个可核对实例。[FDA 对 zanidatamab 的质量审评，第 33 页](https://www.accessdata.fda.gov/drugsatfda_docs/nda/2024/761416Orig1s000ChemR.pdf#page=33) 明确标注 B 链 C220S，见 [HERIZON-BTC-01](https://pubmed.ncbi.nlm.nih.gov/37276871/)。[Envafolimab 公开序列](https://www.kegg.jp/entry/D13233) 与 IgG1 参考比对支持该位点，见[临床研究](https://pubmed.ncbi.nlm.nih.gov/41351845/)。两者均有其他结构特征，临床研究不单独评估 C220S | [US20240132562A1](https://patents.google.com/patent/US20240132562A1/en) 列举含 C220S 的多位点组合。仅作披露线索，单点适用期限未确认 |
| H-upper-del | 本项目指 IgG1 EU 216–220 缺失。[Eftrenonacog alfa](https://www.kegg.jp/entry/D10522) 的 Fc 从 EU 221 起，见 [Powell 等，Ⅲ期研究](https://pubmed.ncbi.nlm.nih.gov/24304002/)。仅为同边界的凝血因子融合蛋白，不能据此推断删除工艺。临床抗体代表与数量待核实 | [IL284368B2 表 3](https://patents.google.com/patent/IL284368B2/en) 描述 EU 221–447 的 Fc。该边界不能代表通用删除预设的专利范围，期限未确认 |
| PAA-PG | 本项目指 IgG4 S228P/F234A/L235A/P329G。[IMGT 变体表](https://www.imgt.org/IMGTbiotechnology/IGHG_variant/Tableau1.html) 和 [Fc 工程综述](https://doi.org/10.1080/19420862.2025.2505092) 仅用作相关变体背景。尚未核实完整四位点组合的直接研究、临床代表或数量，不借用 IgG4-PAA、SPLE-PG 或 IgG1 LALA-PG 的资料 | [US8969526B2](https://patents.google.com/patent/US8969526B2/en) 中的相关 IgG4 组合含 L235E，不能直接套用其到期日。此预设适用期限待核实 |
| VH–VL 二硫键 | [PMID 8066084](https://pubmed.ncbi.nlm.nih.gov/8066084/) 明确对应 Kabat VH44–VL100。[WHO INN 资料，第 53 页](https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/biorev2010.pdf#page=53) 与[临床研究](https://pubmed.ncbi.nlm.nih.gov/30030507/) 支持 moxetumomab pasudotox 为临床 dsFv 融合物。其原文为链位置 45–101′，需核对编号映射后再计入精确位点实例。临床数量待核实 | [EP2480577B1](https://patents.google.com/patent/EP2480577B1/en) 涉及特定 Fab 融合构型，数据库预计 2030-09-24 到期。仅在该专利记录旁展示，并注明需核验各国状态。不能据此给所有 VH–VL 键指定统一到期日 |

### 导入突变的证据与移除范围

- 先按选中的实际域、相邻关系和配对选择目标，再逐个核实序列和编号。只有本次范围内全部组成项都能从导入证据确认，目录才显示 Initial。两个单独编辑恰好补全组合时，不推断共同来源。部分命中列出已存在项及待补齐的目标，不能在该行还原整组。
- 例如 Dupilumab 的 S228P 同时参与四个 IgG4 组合。补齐 IgG4-PE 只在缺少 L235E 的目标 CH2 添加该项。新增记录的 `fcEdits[].combination` 标明所属组合，`owned` 和 `fromChars` 记录位点归属与编辑前残基。移除新增项只处理该组合拥有的编辑。已有的导入项、单独编辑的 S228P 和无关的 K447del 保留。记录通过项目元数据进入历史、会话和批量编辑。旧记录缺少组合归属时按单项处理，不推测归属。
- 预览比较同一编辑计划前后的物理链，按链、域及序列顺序显示实际变化。Fc 使用已绑定 EU 或参考模板映射，VH 和 VL 使用 Kabat，保留插入码。仅在坐标唯一且观察残基一致时显示编号。缺号项标明域内序号，长度变化只列域和前后长度。证据过期时不能绕过编辑限制。[预览测试](../apps/web/src/mutation-preview.test.ts)
- 已应用的 Swap 以参考残基、编号与变更残基显示角色变化，例如 S354C → Y349C。RF 随 Hole 迁移、单侧移除 S228P、断开工程 KiH 键或覆盖已有残基时确认。初始携带标记本身不要求确认。取消不写入，Undo 撤销整次操作。
- dsFv 优先恢复编辑记录。原残基未知时，VH 默认 G，VL 的 κ 和未知类型默认 Q，λ 默认 G。菜单中可分别改选，候选不代表实测原残基。若只恢复完整配对的一端，需要确认残留的未配对 Cys。残基与连接记录一起更新。[操作测试](../scripts/verify-editor-browser.mjs)
- H 的局部缺口与已校验的 CrossMab 上铰链记录、CH1 末端序列、EU 坐标和对应参考残基一致时，序列面板和 PDF 按转移说明一次。Faricimab 的 EPKSC 从 H(10) 对应到 CH1(15)，EU 216–220 不重复列成五项独立删除。缺少证据或额外缺口仍列局部参考差异。末端差异本身不能确定加工原因。
- 无 Fc 单元时不列 Fc 预设。铰链标签沿用分类色，在左右外侧尝试避开域、连线及文字，确无空间时回退到编号清单。标签不画引线。

回归入口见 [Fc 归属与图示](../packages/core/src/fc-engineering.test.ts)、[报告转移与失效对照](../apps/web/src/chain-sequence-pdf.test.ts)、[Gallery 和序列导入](../scripts/verify-editor-import-browser.mjs)、[编辑器确认与历史](../scripts/verify-editor-browser.mjs)。

## 生物学评审与温和防呆规则（本轮补充）

以下规则只提示或请求确认，不阻止用户继续。每条规则都有对应测试。

| 规则 | 依据与假设 | 测试 |
|---|---|---|
| BiTE/串联 scFv 的 VL–VH 间隔不按 scFv 内部接头评级 | 相邻 VH/VL 声明了配对 ID 且互不指向时，不属于同一 Fv，不报 `SCFV-LINKER` 与 `zero-length-fv-linker`。无配对 ID 时保持原判定。 | [engineering-review.test.ts](../packages/core/src/engineering-review.test.ts) |
| Fc 保守脱酰胺热点 | 人 IgG1/IgG4 CH2 EU N315–G316、CH3 EU N384–G385 在提供序列时以 `ASN-MOTIF` 提示并标注“保守 Fc 热点”。 | [engineering-review.test.ts](../packages/core/src/engineering-review.test.ts) |
| HexaBody、SELF 与静音设计冲突，配对 Fc 的 FcRn 设计不对称 | E430G/E345R 与 C1q 降低或 IgG4 并存时报 `HEXABODY-CDC-CONFLICT`；S267E/L328F 与静音设计并存时报 `SELF-EFFECTOR-CONFLICT`；配对 Fc 链的 YTE/LS/QL/N434A 组合不同时报 `FCRN-ASYMMETRIC`。ZW1、EW-RVT 搭配 S354C/Y349C 视为互补设计。 | [engineering-review.test.ts](../packages/core/src/engineering-review.test.ts) |
| 种系推断 Protein L/A | 读取 ANARCI 种系：IGKV1/3/4 预期结合 Protein L，IGKV2 与 IGLV 不在其内；IGHV3 的 VH/VHH 可能贡献 Protein A 结合。无种系时保持“未解析”。 | [engineering-review.test.ts](../packages/core/src/engineering-review.test.ts) |
| IgG3 铰链 | 识别 0–4 个重复外显子并容许至多 2 个点替换；识别后标记超出工程范围。 | [test_recognize.py](../apps/sequence_service/test_recognize.py) · [engineering-review.test.ts](../packages/core/src/engineering-review.test.ts) |
| CrossMab 亚类覆盖 | IgG4 的 CH1 EU C131、IGLC7 的 `AECS` 末端、IgG1(REM) 的 `EPKSCD` 上铰链。 | [crossmab.test.ts](../packages/core/src/crossmab.test.ts) · [test_crossmab.py](../apps/sequence_service/test_crossmab.py) |
| 非 IgG 糖基化与 CH4 | `!` 允许用于含 CH4 重链的 H/CH1/CH3/CH4，其他可能含糖基的域为警告；CH4 少于两个 Cys 时提示。 | [abml-spec.test.ts](../packages/core/src/abml-spec.test.ts) · [engineering-review.test.ts](../packages/core/src/engineering-review.test.ts) |
| VHH 羊驼判定 | 以 HMM 与 V 基因均为羊驼为准，J 基因常比对到人，不再作为条件。 | [test_recognize.py](../apps/sequence_service/test_recognize.py) |
| ABML 注释往返 | 同一组内多条 NOTE 序列化为独立组，重新解析保持内容。保留字符仍由校验拒绝。 | [abml.test.ts](../packages/core/src/abml.test.ts) |
| 仅 DSEQ 的域 | DSEQ 不提供残基。无 ASEQ 时来源标注“DSEQ 无 ASEQ”，并写入 `mutationWarnings`。批量 ABML ZIP 与结果 CSV 可选包含内联序列。 | [chain-sequences.test.ts](../packages/core/src/chain-sequences.test.ts) · [abml-batch.test.ts](../packages/core/src/abml-batch.test.ts) |
| 模糊残基与模板导出 | 导入含 B/Z/J/U/O/X 的序列显示提示；复制和下载 FASTA 时列出模板链与模糊链，确认后继续。 | [sequence-request.test.ts](../apps/web/src/sequence-request.test.ts) |
| 批量自动配对与 Unique 分组 | 自动配对失败时保留原始链并附加警告，不中断整批。Unique 组内域边界不一致时在界面与 FASTA 标题行注明。 | [batch-sequences.test.ts](../apps/web/src/batch-sequences.test.ts) · [chain-sequences.test.ts](../packages/core/src/chain-sequences.test.ts) |
| 二硫键随序列位移 | 序列插入或删除后，Cys 按前后缀比对跟随位移，只有被替换或删除的 Cys 才移除二硫键。跨区域异常配对（如 CH1–CH3）确认后可声明。 | [chain-sequences.test.ts](../packages/core/src/chain-sequences.test.ts) |
| 导入序列保留阈值 | `VH`/`VHH` 编辑后与导入序列相差不超过 30% 时仍保留序列与编号；超出时先确认再重置。 | [editor-state.test.ts](../apps/web/src/editor-state.test.ts) |

### CrossMab 交换与恢复

恢复常规 Fab 时，只有来源明确、CH1 与 H 紧邻且两段 ASEQ 与记录匹配，才把上铰链从 CH1 末尾移回 H 起点。例如 DKKVEPKSC 与 DKT 恢复为 DKKV 与 EPKSCDKT，连接后的序列不变。域内位点随边界重算，原 H 位点加转移长度，转移片段上的位置减去剩余 CH1 长度。链位置按恢复后域顺序重新定位。同步调整 LENGTH、配对及 S–S 端点，清除受影响的旧编号并重新请求。缺域、重复后缀、序列不匹配或关联 DSEQ 时取消整笔操作。IgG4 无转移的情形保留原边界。

编辑器在本次会话内按每次交换的臂对象保留原始证据。两端都移动的键降为预测，仅一端移动的键暂时移除，其余键保留。恢复时按两端的域 ID 和域内残基位置匹配，端点顺序不影响结果。只有仍为预测且来源相同的双端移动键才恢复原证据。单端移动键仅在两端均空闲时补回。例如 H–CL 的 CL 位点已另行配对时，保留新键。快照不写入项目文件。

[残基匹配与独立编辑测试](../packages/core/src/crossmab.test.ts) · [交换和撤销验收](../scripts/verify-crossmab-browser.mjs)

## Phase 2

以下规则是工具的证据使用范围。所有配对与成键预测均需实验确认。

| 清单 | 判定与示例 | 可复现用例 |
|---|---|---|
| #06、#13、#14 | 默认库和扩展库均纳入 P01859 与 P01860。IgG2、IgG3 保留原序列、编号和手工声明，输出 OUT-OF-SCOPE，恒定区不套用模板、工程预设或专项评审。同链可变区独立复核 CDR 风险、dsFv 声明与 IGHV3 胚系结合风险。后者不能确定整分子 Protein A 纯化行为。[可变区对照](../packages/core/src/engineering-review.test.ts)。旧库若缺少与铰链相符的参考，撤下不可靠的恒定域 EU 映射，要求更新。IgG1、REM、IgG4 各自核对参考。 | [构建来源和校验和](../apps/sequence_service/acceptance/build_reference_profiles.py) · [五种参考](../apps/sequence_service/test_api.py) · [旧模型和混合链](../apps/sequence_service/test_recognize.py) · [自动配对](../packages/core/src/abml-edit.test.ts) |
| #02、#04、#05、#07、#17 | 已配对 VL 或邻接 CH1 的 VH 不因物种命中直接变为 VHH。只有有效 V 命中时保留 V 证据，J 字段整组省略。RF 单链不默认复制。交换后的证据按上节恢复。 | [编号](../apps/sequence_service/test_api.py) · [复制资格](../apps/web/src/sequence-request.test.ts) · [批量分组](../apps/web/src/batch-sequences.test.ts) · [交换](../packages/core/src/crossmab.test.ts) |
| #01、#10–#13 | IHH-AAA、QL、LPLIL 的两个半签名必须在同一条链相邻 CH2 和 CH3 上。删除或插入接头后保留局部替换。串联 Fc 分开判断。YTE、LS、QL、N434A 与 IHH 的冲突限于同一单元。IgG4 开放 E430G、E345R、SELF 双位点。对称修改和移除在确认后按选择范围执行。 | [组合](../apps/sequence_service/test_eu_numbering.py) · [编辑和撤销](../packages/core/src/fc-engineering.test.ts) · [跨链冲突](../packages/core/src/engineering-review.test.ts) |
| #08、#14 | 完整、高置信且无竞争的两方向 scFab 在 24–29 aa 自动配对并提示长度，低于 24 aa 不自动配对，30 aa 起不提示短接头。此阈值是软件规则。共享 VL 伙伴竞争时不预测 dsFv，独立物理副本分别核对。ZW1、EW-RVT 角色可支持非共价配对，预测键还需唯一互补 Cys。 | [配对回归](../apps/sequence_service/test_recognize.py) · [候选规则](../apps/sequence_service/disulfides.py) |
| #22 | IgG4 的 P01861 参考 EU 232–239 为 PEFLGGPS。匹配 PE、两个标准氨基酸和 GPS 时，按约定将单个 G 缺口归入 G236，保留 G237。PEFEGPS 同时报 L235E，PEAAGPS 同时报 F234A 和 L235A。双 G 完整时不套用。CH3 末端在 445 锚点之后按 GK、CK、G 和空尾分别判断原型、G446C、K447del 和双缺失。仅剩 K 时定位 447，标记边界歧义，不宣称 G446del。融合边界须有下游证据。 | [EU](../apps/sequence_service/test_eu_numbering.py) · [全链](../apps/sequence_service/test_recognize.py) · [刷新](../apps/sequence_service/test_api.py) |
| #23 | 四链常规 F(ab′)₂ 要求两臂同亚型、配对唯一、铰链端点无竞争，EU 226 和 229 分别同位点预测。仅在拓扑判断中略过可靠信号肽和末端整段匹配 (GS 或 LE 可选) 加连续 6 至 10 个 His 的 X，包括 7 和 9。H11 和 G 加 H6 等不匹配尾部仍需复核。原序列和原链坐标不变。交叉臂、未知末端、混合亚型或缺失 Cys 只提示复核。 | [模型验收](../apps/sequence_service/test_api.py) · [端点测试](../apps/sequence_service/test_recognize.py) |
| #03、#09、#15、#16、#18–#21 | Editor 与 Batch 依据同一组审核规则生成提示，纯拓扑也可复核。信息不升级为警告。导出风险与序列来源一致，冲突键声明不参与计数。 | [导入和导出](feature-map.md#phase-2-导入与批量复核) · [图形和计数](abml-grammar.md#声明冲突与图形) · [状态](../packages/core/src/abml-batch.test.ts) |

分段 CH2 需要各段长度和非空序列一致。按分段编号拼接并累计前段长度，定位 EU N297 所在段，再对完整序列检查跨段基序。信息缺失时退回首段默认图标，不标为已定位，显式禁用仍优先。[分段糖链测试](../packages/core/src/abml-render.test.ts)

冲突声明的键数不计入总数，独立结构证据仍有效。逐链 PDF 对 unknown 段在 250 aa 时显示占位残基，251 aa 起显示声明长度。[计数测试](../packages/core/src/abml-summary.test.ts) · [PDF 边界](../apps/web/src/chain-sequence-pdf.test.ts)

## Phase 4 局部 Fc 复核

- 先按 CH3 配对分单元，同链紧邻的 CH2 才参加组合判定。串联 Fc 需要明确的配对关系。GAALIE 与 DE、DLE、GASDALIE 复用完整签名。LPLIL 需要两个相邻域分别完整命中。单独的 ENHANCEADCC、ENHANCEFCGR 仅说明目标，不能据此报告已测活性。
- 完整 AEASS、FEA、DAPA、LALAPA 优先于被覆盖子项。沉默或 IgG4 背景和增强目标冲突时提示复核，YTE 或 LS 与增强并存时同时提示。配对比较使用实际签名，即使方向相同，只要两侧设计不同也提示。IHH-AAA 比较含 EU 253、310、435 的局部状态。缺失证据不能解释为 WT。提示只说明签名差异，功能差异尚未证实。
- IgG2/3 仍不参与 Fc 工程判定。同链 VHH 的候选额外 Cys 与已标注键分开。详见[判定和反例](../packages/core/src/engineering-review.test.ts)及[序列风险判定](../packages/core/src/sequence-liabilities.ts)。
- 变更前按链号及即将覆盖的 EU 位点反查现有签名。例如 LALAPG 改 FES 时提示 EU 234/235 冲突，保留 P329G。无法归属时展示起始残基。Swap 要求角色完整，RF 和 IgG4 cFAE 按各自的单侧设计规则检查。所有变更先生成完整预览，确认后作为一次历史记录写入。[编辑测试](../packages/core/src/fc-engineering.test.ts)

## Phase 5 工程规则

- **P5.1–3** 初始携带指在输入序列中验证的位点，编辑新增按操作记录判定。混合来源分链或分域标记。Knob / Hole 取同一 CH3 的 KiH 角色，单独交换 S354C 与 Y349C 不改变角色。缺少 KiH 证据时显示实际位点。[反向角色回归](../scripts/verify-editor-browser.mjs)含初始位点用 Revert / 还原，纯新增用 Remove / 移除。单域只改该域的目标位点，跨域和双链沿用组合归属规则。例如 Dupilumab 补齐 IgG4-PE 后移除新增项保留初始 S228P。ASEQ 预览按域内从 1 开始的序号列出残基差异，长度变化列出前后长度。未验证或只读项不能强制写入。[范围回归](../scripts/verify-editor-import-browser.mjs)
- **P5.9–11** 常规 IgG1 的 CL–H 接点在同侧两个 H–H 接点上方，纵坐标满足 y220 < y226 < y229。IgG4 的 CL–CH1 规则不变。线和框统一实线，逐键证据仍区分典型、注释与预测。图形不证明实际成键。无修饰 CH2 省去 N297 内文，保留糖链图元和位点提示。[坐标与证据回归](../packages/core/src/abml-render.test.ts)
- **P5.12–13** 根据同一 Fc 链 H、CH2、CH3 的有效亚类证据判断 IgG4，冲突时不猜测。无其他突变也检查 EU 228。Ser 可提示补齐，Pro 跳过，缺可靠编号单独提示。只合并可编辑链的变更，确认前不写入。[规则与组合](../packages/core/src/fc-engineering.test.ts) · [批量确认及撤销](../scripts/verify-editor-browser.mjs)
- **P5.14–15** [Library 序列源](../packages/core/src/abml-library-sequences.ts)使用本项目模板默认值。IgG4 完整铰链及截到 EU 229 的 F(ab′)₂ 均含 P228，Fab 不含 EU 228。IgG1 与 IgG4 各覆盖 2+1 scFv、2+2 scFv、2+2 VHH。只在 CH3 后接 (G4S)₂ 的重链删除 K447，保留 G446 和完整接头。2+1 的另一条链保留 K447。这些选择不改野生型参考、已保存项目或用户导入序列。[逐链检查](../packages/core/src/chain-sequences.test.ts)
