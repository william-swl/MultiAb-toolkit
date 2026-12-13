# AbML V1.3 语法约定

依据 Andrew C. R. Martin 的 2024 年 6 月 14 日版格式说明。以下 EBNF 分离结构与语义校验。字面量除注释值外大小写不敏感。忽略注释文字之外的空白，包括换行。规范化输出使用大写域名与关键字、小写特异性和 ASCII 撇号。

[AbML V1.3 格式说明](http://www.bioinf.org.uk/abs/abml/specification/AbMLFormatDescription_V1.3.pdf)

## AbML 1.3 速查表

表内可单独引用语法片段。要在编辑器里试用，请将下方示例逐行分别粘贴。

| 语法元素 | 写法示例 | 含义说明 |
|---|---|---|
| 链分隔 / 域连接 | `VH-CH1 \| VL-CL` | `\|` 分隔物理链，`-` 按 N→C 连接链内结构域 |
| 合法结构域 | `VL` `CL` `VH` `VHH` `CH1` `H` `CH2` `CH3` `CH4` `CHS` `J` `L` `X` `C` | 兼容模式另接受 `CH5` 并给出扩展提示 |
| 修饰符 | `>` `@` `+` `_` `!` `*` | 依次表示 Knob、Hole、正电荷、负电荷、去糖基化（CH2 / 含 CH4 链的 CH3）、其他工程修饰 |
| 拆分域 | `VH'1(1)-X(2)-VH'2(1)` | `'n` 表示同一逻辑域的第 `n` 段，同链同类型共享域 ID，段号须连续覆盖 `1…n` |
| 特异性 | `VH.a`、`VL.ab` | 支持 `VH`、`VL`、`VHH`、`X`；多字母表示共享特异性（如共轻链） |
| 编号与配对 | `H(1:2){2}` | 括号内冒号前为本域 ID，冒号后为逗号分隔的伙伴 ID；花括号 `{…}` 与伙伴逐一对应二硫键数 |
| 域注释 | `[ANTI:VEGF]`、`[MOD:NOFCGR,NOTE:LALAPG]` | 支持 `ANTI`、`MOD`、`TYPE`、`LENGTH`、`NOTE`；同组中 `NOTE` 必须放最后 |
| 内联序列 | `ASEQ(1)=ACD; DSEQ(1)=GCTTGTGAT;` | 位于构型末尾，按域 ID 绑定氨基酸或 DNA 序列（`C` 化学交联剂不接受序列） |

```abml
VH.a(1:3)[ANTI:VEGF]-CH1(2:4)|VL.a(3:1)-CL(4:2)
H(1:2){2}|H(2:1){2}
VH'1(1)-X(2)-VH'2(1)
X(1) ASEQ(1)=ACD; DSEQ(1)=GCTTGTGAT;
```

第一行的 1 和 3 互为伙伴，第二行两端声明同一组两条键。第三行的两段 VH 共用编号 1。第四行仅演示两种序列记录如何关联到同一域。要保留编号证据和布局，请使用[会话 JSON](#会话-json)。

## 正式语法

```ebnf
molecule        = chain, { "|", chain }, { sequence } ;
chain           = domain, { "-", domain } ;
domain          = domain-type, qualifiers, [ reference, [ disulfides ] ], { comment-group } ;
domain-type     = "VL" | "CL" | "VH" | "VHH" | "CH1" | "H" | "CH2" | "CH3"
                | "CH4" | "CHS" | "J" | "L" | "X" | "C" ;
qualifiers      = { modification | split | specificity } ;
modification    = ">" | "@" | "+" | "_" | "!" | "*" ;
split           = ( "'" | "’" ), positive-int ;
specificity     = ".", letter, { letter } ;
reference       = "(", positive-int, [ ":", partner-list ], ")" ;
partner-list    = positive-int, { ",", positive-int } ;
disulfides      = "{", unsigned-int, { ",", unsigned-int }, "}" ;
comment-group   = "[", comment, { ",", comment }, "]" ;
comment         = ( "ANTI" | "MOD" | "TYPE" | "LENGTH" | "NOTE" ), ":", comment-value ;
sequence        = ( "ASEQ" | "DSEQ" ), "(", positive-int, ")", "=", residues, ";" ;
residues        = letter, { letter } ;
unsigned-int    = digit, { digit } ;
positive-int    = unsigned-int ;  (* numerical value > 0 *)
letter          = ? ASCII A–Z or a–z ? ;
digit           = ? ASCII 0–9 ? ;
comment-value   = ? text through the next comment delimiter or closing bracket ? ;
```

## 解析和序列化规则

- 分子级伪链 `[ADC]` 与域级修饰符 `^` 已退役。两种解析模式均对 `[ADC]` 返回 `retired-adc` 错误，对 `^` 返回 `retired-conjugation` 错误，并继续解析后续内容。
- 修饰符、split 序号和特异性可按任意顺序读入。同一域最多有一个 split 序号和一组特异性。序列化顺序固定为域类型、修饰符（`> @ + _ ! *`）、`'n`、`.特异性`。`VH`、`VL`、`VHH` 和 `X` 支持特异性。`CH2` 允许去糖基化标记 `!`，含 `CH4` 的 IgM、IgE 类链也允许 `CH3!`。
- 可省略域编号。只有同一条链内、同类型、split 序号不同的拆分部分可共用显式编号。重新编号时，这些部分仍共享编号，伙伴和序列引用一起重映射。
- 拆分域须至少有两段，片段号恰好连续覆盖 `1…n`。中间允许穿插接头或其他域。若给出完整 `ASEQ` 和每段 `LENGTH`，各段长度之和必须等于序列长度。只给第 1 段，或给第 1、第 3 段但缺第 2 段，均保留原图和输入、报告警告，并计入未解析域。价态只计确定的位点，完整的第 1、第 2 段 VHH 计一个位点。存在其他配对歧义时，价态仍保留未确定状态。[摘要回归](../packages/core/src/abml-summary.test.ts) · [批量 CSV 回归](../packages/core/src/abml-batch.test.ts)
- 二硫键列表跟在带伙伴的引用之后。同一拆分域的互作校验汇总所有有效分段的修饰和特异性。[二硫键校验和编辑](#二硫键校验和编辑)
- `NOTE` 在同组注释里必须排在最后，其逗号保留为正文。括号组可重复，注释正文保留大小写和空白。`LENGTH` 为正整数，与 `ASEQ` 长度不一致时提示复核。拆分域使用各段之和。`TYPE` 在 `X` 上接受 `ZIPPER`、`FUSION` 或 `OTHER`，在 `C` 上接受 `OPDM`、`SPDP`、`SMCC` 或 `OTHER`。
- `MOD` 保留词以原规范 §14.2 为准。`NOFCGR` 按 FcγR 功能降低解释。`REMDISULPHIDE` 和 `REMDISULFIDE` 都是合法保留词。`CONJUGATION` 已退役并返回 `unknown-mod-term` 警告。
- 序列段位于构型末尾（AbML 1.3 可选语法）。`ASEQ(n)` 和 `DSEQ(n)` 分别关联域 `n` 的氨基酸与 DNA 文本。拆分域的 `ASEQ` 对应其各部分拼接后的完整域。化学交联剂 `C` 不接收序列记录。工作台导入该标准语法后，将序列存入项目伴随数据。编辑区与 **Copy AbML** 显示相同的源码文本。
- 生成的预设使用标准注释，例如 `CH3*(4)[MOD:DISULFIDE,NOTE:KIH-Y349C]`。CH2 去糖基化用 `!`，N297Q 预设写为 `CH2!(2)[NOTE:N297Q]`。组内分隔写成 `[MOD:...,NOTE:...]`。

- 共轻链 Fv 在 VH 与 VL 均声明字母时按交集汇总。`VH.a` 和 `VH.b` 分别配 `VL.ab` 时，各得到一个 `a` 和 `b` 位点。[价态回归](../packages/core/src/abml-summary.test.ts)
- `VA`、`CA`、`VB`、`CB`、`VG`、`CG`、`VD`、`CD` 已退役。它们出现在域位置时，两种解析模式均返回 `unknown-domain`，并指出域名和源码位置。`[ANTI:CD3]`、注释正文和序列残基按原语法解析。
- 兼容模式接受 `CH5` 域和 `CLASS` 注释并提示扩展语法。严格模式使用上表的抗体域词表。

## 核心库用法

`parseAbml(text)` 返回可继续检查的分子模型和语法诊断；出错时模型可能不完整。再调用 `validateAbml(molecule)` 检查编号、伙伴与修饰等语义。两类诊断的位置都是相对于原文的 UTF-16 半开区间，可直接传给 `text.slice(start, end)`。应先检查两类诊断，再导出有效结构。

`serializeAbml(molecule)` 规范化文本并保留显式编号。给出 `{ numbering: 'sequential' }` 时按链顺序重编，并同步映射伙伴和序列引用。`serializeStructureAbml` 省略序列段，`serializePortableAbml` 也会清理输入中旧的私有备注。重复出现的合法拆分 ID 在重编后仍共享编号。

## 二硫键校验和编辑

- `{…}` 每一项与同位置的伙伴 ID 对应。`J(81:8,80){1,1}` 有两个伙伴，各声明一条键。`VH(1){2}` 缺少伙伴，`H(3:7,10){1}` 少一个计数。两种错误均在语法校验中拦截，序列化同样拒绝输出。[语法回归](../packages/core/src/abml.test.ts)
- 已列出的伙伴省略 `{…}` 时，该项计数为 0。`H(3:7,10){1,2}` 与 `CL(7:2,3)` 对域 3 和域 7 的声明冲突，校验报告 `conflicting-disulfides`，摘要标记一组冲突。对 `CH1(2:7)` 与 `CL(7:2,3){0,1}`，两端对域 2 和域 7 均声明 0。单向引用仍可显示并报告 `one-way-pair`。摘要对同一域对取一致的声明计数与结构证据数的较大值，冲突时由结构证据提供计数。[规范回归](../packages/core/src/abml-spec.test.ts) · [摘要回归](../packages/core/src/abml-summary.test.ts) · [注释证据回归](../packages/core/src/crossmab.test.ts)
- 核心库删除域或复制链时去掉操作后只剩零的计数列表。改域类型时可以保留 `CH2:CH2` 配对，两条链都含 `CH4` 时才保留其共价计数。编辑已有二硫键可把 `{2}` 和 `{1}` 同步为两端各 `{2}`。编辑 ASEQ 移除有证据的 Cys 时，用两端声明的最大计数减去失去的键数，保留仍有残基证据支持的计数。[域编辑回归](../packages/core/src/abml-edit.test.ts) · [键编辑回归](../packages/core/src/crossmab.test.ts) · [ASEQ 编辑回归](../apps/web/src/editor-state.test.ts)

## Standard 与 Mini

- **Standard** 保留结构域 ID、标准注释与编辑能力。**Mini** 以只读形式按链和域的出现顺序重编显示 ID，保留配对及其 `{n}`，省去方括号注释和内联序列。输入框右上角复制当前视图，Mini 复制后可通过通知导出会话。拆分片段继续按各自位置解析与渲染。[最简构型测试](../packages/core/src/abml-spec.test.ts) · [浏览器验收](../scripts/verify-editor-browser.mjs)
- 报错时画布显示最近一次有效结构。点击 **Error** 展开诊断，选择条目定位原文。只有警告的 AbML 仍显示 **Valid**，可点击查看警告。诊断区用图标标记严重度。[浏览器验收](../scripts/verify-editor-browser.mjs)

## 会话 JSON

- 顶栏 **Export session** 下载 `<名称>.multiab.json`。**Import session** 或将 `.json` 拖入画布可离线恢复。版本标识为 `format: "MultiAb session"` 和 `version: 1`。两种入口也可读取普通 AbML 文本。

下表列出主要字段。可选数据依项目内容保存，具体见[编辑器状态定义](../apps/web/src/editor-state.ts)。

| 字段 | 说明 |
|---|---|
| `abml` | 最近一次校验通过的标准 AbML 文本 |
| `draft` | （可选）当前存在语法错误时的待修正草稿文本 |
| `sequences` | 逐域 `ASEQ` / `DSEQ` 序列列表 |
| `annotations` | 残基级二硫键（`disulfides`）与 CrossMab 交叉臂（`arms`）结构证据 |
| `baselineSequences` | 可选的载入基线。按域 ID 记录序列与初始工程变化，分段域加分段号，无 ID 时用链和域位置。只用于显示修改绿点。旧会话从打开时开始比较。[会话测试](../apps/web/src/editor-state.test.ts) |
| `domainMetadata` | 按域 ID 索引的参考亚类、交界编辑与受管预设所有权 |
| `domainAnnotations` | 逐域 EU / Kabat / IMGT 编号映射、SHA-256 指纹与跨域依赖 |
| `moleculeName` | 分子名称（最多 80 个 UTF-16 代码单元） |
| `pins` | 手动拖拽固定的结构域坐标偏移 |
| `specificityDisplay` | 显示模式：`'code'` 或 `'antigen'` |
| `provenance` | 来源与注释状态。source 支持 `abml-paste`、`abml-file`、`library`、`gallery`、`sequences`、`batch-abml`、`batch-sequences`、`unknown` |

- 浏览器缩放、平移、面板布局和撤销历史保存在各自的工作区状态。
- 导入先校验版本、各字段、AbML 及固定位置，再以一次可撤销操作恢复。编号列表内的损坏或重复记录会单独隔离并提示，其他记录仍可恢复。有效编号继续由序列指纹和上下文依赖校验。旧 SVG 只作图片使用。[会话单测](../apps/web/src/editor-state.test.ts) · [文件选择与拖放验收](../scripts/verify-editor-browser.mjs) · [编号隔离验收](../scripts/verify-editor-import-browser.mjs)

## Notes 显示规则

- 同一方括号中相配的 `MOD` 与 `NOTE` 显示为一组，独立注释可单独删除。受 Modification 管理的组列出已知位点，并显示一个锁定提示。帮助列出 NOTE、MOD、ANTI、TYPE、LENGTH 的含义和例子。
- Notes 读取当前结构域及相关的项目字段，展示 Fc/FR 预设、参考亚类、交叉臂与边界来源、Junction 编辑及二硫键。域级声明与残基级证据使用各自的标签，残基级条目保留证据类别和来源。应用、移除和撤销使用相同的项目状态。[浏览器验收](../scripts/verify-editor-browser.mjs) · [二硫键证据验收](../scripts/verify-crossmab-browser.mjs)

## 预设标识符

- CH3 电荷对预设按参考背景残基拆分，`NOTE` 值即标识符：`DDKK-pos-D`／`DDKK-pos-E`（EU356 在 IgG1 G1m1 异型为 D356，在 nG1m1 及 IgG4 为 E356）、`DDKK-neg-K`／`DDKK-neg-R`（EU409 在 IgG1 为 K409，在 IgG4 为 R409）、`ARTS3-pos-D`／`ARTS3-pos-E`／`ARTS3-neg`。配对只看角色家族与正负号，两条链的背景后缀可以不同。
- 这些标识符替代了旧的 `DDKK-pos`、`DDKK-neg`、`ARTIG-pos`、`ARTIG-neg`。按不留旧物原则不提供兼容垫片：含旧 `NOTE` 值的 AbML 与会话 JSON 不再解析为受管预设，相应注释会作为普通 NOTE 保留，需重新套用预设。

- Fc 修饰导出使用 `REDUCEFCRN`（IHH-AAA）、`ENHANCEFCGR`（如 DE/DLE）、`ENHANCEFCGR2B`（SELF）和 `ENHANCECDC`（如 E430G）。跨域组合按域存为 `QL-CH2` / `QL-CH3` 或 `LPLIL-CH2` / `LPLIL-CH3`。一对异源 CH3 的角色分别用 `ZW1-A` / `ZW1-B` 或 `EW-RVT-A` / `EW-RVT-B`。同一 CH3 的 `RF` 和 `IHH-AAA-CH3` 声明违反 EU 435 互斥规则。[规则及验收](antibody-engineering-qa.md#fc-突变目录与编号证据)


## 规范示例的勘误

V1.3 第 4 页给出的 split 示例中，末端 `CL(4)` 与 `L(4)` 重号。测试夹具应使用 `VL'1(1)-L(2)-X(3)-L(4)-VL'2(1)-CL(5)`。同页的 `[ADC]` 示例将配对 `CL` 的第二个重链恒定域写成 `CH(11:9)`；按 V1.3 域表使用 `CH1(11:9)`。该示例的 `[ADC]` 在解析时返回 `retired-adc`。


## 特异性抗原标注

- `[ANTI:PD-1]` 是 AbML 域注释。相同特异性代码的域归为一组，例如 `VH.a[ANTI:PD-1]|VL.a` 在抗原模式下两个域都显示 `PD-1`。编辑该组会修剪名称首尾空白，同步域上的 ANTI 并保留其他注释。空名称清除组内 ANTI，名称中的 `]` 或半角逗号会被拒绝。
- 源码中的同组 ANTI 不一致时，显示按链顺序遇到的第一个非空值。共享特异性优先采用自身 ANTI。若 `.a` 和 `.b` 分别标注 `PD-1` 与 `VEGF`，无自身 ANTI 的 `VL.ab` 显示 `PD-1/VEGF`。任一组成代码未命名时回退 `.ab`，推导值只用于显示。
- 域内抗原名随域旋转，外置名称保持水平，均不截断、不加省略号。域内优先 18 号字，按估算字宽可缩至 16。倾斜的域内文字随域一起旋转，可用宽度同未倾斜时，高度不足的拆分域不放域内。16 号仍放不下时，用 18 号字把完整名称换行后写在该域附近的空白处，并用细引线指向所属域，域内保留特异性代码。配对的 scFv（VH–L–VL，同一特异性）共用一个外置名称。外置名称避开其他域、糖链、接头、二硫键和已放置的标签，并计入视口及导出边界。抗原显示保留原特异性配色及结合位点统计。默认代码模式沿用特异性代码。测试：[abml-render.test.ts](../packages/core/src/abml-render.test.ts) 中的「writes … inside the domain」「moves an antigen name … beside its domain」「shares one outside antigen label」及 34 个 Library 条目的逐条回归。
- [汇总、清除与保留注释测试](../packages/core/src/abml-edit.test.ts) · [标签回退、中文宽度及 XML 转义测试](../packages/core/src/abml-render.test.ts)

### 编辑器状态与帮助

Standard 和 Mini 共用 AbML 1.3 版本及校验状态。Notes 帮助在顶层浮窗显示，点击外部或按 Esc 关闭，保持相邻控件位置。两侧面板的折叠按钮与标签同排。[浏览器回归](../scripts/verify-editor-browser.mjs)

### 声明冲突与图形

同一对域的双向声明只计一次。双方声明 1 和 0 时记录一次冲突，声明本身贡献 0，另有有效的独立结构证据时以该证据计数。通用多键声明仍保留原值。铰链上超过三条键时合并显示数量徽标，关闭标签时绘制平行线，最多 64 条。连线和 S–S 徽标按证据取样式。预测键用虚线和虚框，canonical、annotated 和 AbML 声明用实线与实框。声明只描述设计意图，实线不能证明实验成键。混合证据按各条路径分别绘制，预测键与其余键不共享一个总数徽标。正负电荷统一使用半径 11 的白底圆与跨度 10、线宽 2.2 的深色符号，在 Fc 界面向内偏移 12。SVG、PNG 和报告共用此图形。

拆分 CH2 按分段编号拼回逻辑域，已绑定的 EU 297 只在拥有该残基的片段显示糖链，需符合 N-X-S/T 且 X 非 Pro。缺少编号时仅在第一段画默认示意，显式非 IgG 不套用该规则。糖链图标不代表实测糖基化。

[汇总测试](../packages/core/src/abml-summary.test.ts) · [结构证据](../packages/core/src/crossmab.test.ts) · [SVG 测试](../packages/core/src/abml-render.test.ts)
