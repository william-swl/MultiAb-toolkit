# AbML V1.3 语法约定

依据 Andrew C. R. Martin 的 2024 年 6 月 14 日版格式说明。以下 EBNF 分离结构与语义校验。字面量除注释值外大小写不敏感。忽略注释文字之外的空白，包括换行。规范化输出使用大写域名与关键字、小写特异性和 ASCII 撇号。

[AbML V1.3 格式说明](http://www.bioinf.org.uk/abs/abml/specification/AbMLFormatDescription_V1.3.pdf)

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
- 二硫键列表只能跟在带伙伴的引用之后。第 *i* 个值与第 *i* 个伙伴对应，列表长度必须相等。`J(81:8,80){1,1}` 含两个伙伴和两个二硫键值。两条都含 `CH4` 的链可以声明 `CH2:CH2` 键，其他 `CH2:CH2` 键提示复核。同一拆分域的互作校验汇总所有有效分段的修饰和特异性。
- `NOTE` 在同组注释里必须排在最后，其逗号保留为正文。括号组可重复，注释正文保留大小写和空白。`LENGTH` 为正整数，与 `ASEQ` 长度不一致时提示复核。拆分域使用各段之和。`TYPE` 在 `X` 上接受 `ZIPPER`、`FUSION` 或 `OTHER`，在 `C` 上接受 `OPDM`、`SPDP`、`SMCC` 或 `OTHER`。
- `MOD` 保留词以原规范 §14.2 为准。`NOFCGR` 按 FcγR 功能降低解释。`REMDISULPHIDE` 和 `REMDISULFIDE` 都是合法保留词。`CONJUGATION` 已退役并返回 `unknown-mod-term` 警告。
- 序列段位于构型末尾（AbML 1.3 可选语法）。`ASEQ(n)` 和 `DSEQ(n)` 分别关联域 `n` 的氨基酸与 DNA 文本。拆分域的 `ASEQ` 对应其各部分拼接后的完整域。化学交联剂 `C` 不接收序列记录。MultiAb 面向用户的编辑、复制（`serializePortableAbml`）与批量导出仅保留纯结构 AbML，同时剥离 `NOTE` 中的 `@MultiAb:` 私有项与内联序列；域序列由项目伴随字段承载，解析器仍兼容读入含 `ASEQ`/`DSEQ` 的标准 AbML 1.3 文本。

共轻链 Fv 在 VH 与 VL 均声明字母时按交集汇总。`VH.a` 和 `VH.b` 分别配 `VL.ab` 时，各得到一个 `a` 和 `b` 位点。残基级结构键与域级声明对同一组域端点取已声明数量与结构证据数中的较大者。[语法回归](../packages/core/src/abml-spec.test.ts) · [价态与键计数测试](../packages/core/src/abml-summary.test.ts)
- `VA`、`CA`、`VB`、`CB`、`VG`、`CG`、`VD`、`CD` 已退役。它们出现在域位置时，两种解析模式均返回 `unknown-domain`，并指出域名和源码位置。`[ANTI:CD3]`、注释正文和序列残基按原语法解析。
- 兼容模式接受 `CH5` 域和 `CLASS` 注释并提示扩展语法。严格模式使用上表的抗体域词表。

## 核心库用法

`parseAbml(text)` 返回可继续检查的分子模型和语法诊断；出错时模型可能不完整。再调用 `validateAbml(molecule)` 检查编号、伙伴与修饰等语义。两类诊断的位置都是相对于原文的 UTF-16 半开区间，可直接传给 `text.slice(start, end)`。应先检查两类诊断，再导出有效结构。

`serializeAbml(molecule)` 规范化文本、保留显式编号；传入 `{ numbering: 'sequential' }` 则按链顺序重编，并同步映射伙伴和序列引用；传入 `{ includeSequences: false }`（或调用 `serializeStructureAbml(molecule)`）只输出纯结构拓扑。`serializePortableAbml(molecule)` 输出不含 `@MultiAb:` 私有注释与内联序列的便携 AbML。重新编号遇到语义错误时会拒绝导出，避免悬空引用被误配。

## 规范示例的勘误

V1.3 第 4 页给出的 split 示例中，末端 `CL(4)` 与 `L(4)` 重号。测试夹具应使用 `VL'1(1)-L(2)-X(3)-L(4)-VL'2(1)-CL(5)`。同页的 `[ADC]` 示例将配对 `CL` 的第二个重链恒定域写成 `CH(11:9)`；按 V1.3 域表使用 `CH1(11:9)`。该示例的 `[ADC]` 在解析时返回 `retired-adc`。


## 特异性抗原标注

- `[ANTI:PD-1]` 是 AbML 域注释。相同特异性代码的域归为一组，例如 `VH.a[ANTI:PD-1]|VL.a` 在抗原模式下两个域都显示 `PD-1`。编辑该组会修剪名称首尾空白，同步域上的 ANTI 并保留其他注释。空名称清除组内 ANTI，名称中的 `]` 或半角逗号会被拒绝。
- 源码中的同组 ANTI 不一致时，显示按链顺序遇到的第一个非空值。共享特异性优先采用自身 ANTI。若 `.a` 和 `.b` 分别标注 `PD-1` 与 `VEGF`，无自身 ANTI 的 `VL.ab` 显示 `PD-1/VEGF`。任一组成代码未命名时回退 `.ab`，推导值只用于显示。
- 字号按域宽及字符估算宽度从 9 缩至 7。仍超出时按可见字素截断并加省略号，交互画布在悬停时提供完整名称。抗原显示保留原特异性配色及结合位点统计。默认代码模式沿用特异性代码。
- [汇总、清除与保留注释测试](../packages/core/src/abml-edit.test.ts) · [标签回退、中文宽度及 XML 转义测试](../packages/core/src/abml-render.test.ts)
