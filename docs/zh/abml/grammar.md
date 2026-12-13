# AbML 1.3 语法与数据规范

> [!TIP]
> **TL;DR**：MultiAb Toolkit 完整实现了 Andrew C. R. Martin 2024 年 6 月 14 日版 **AbML V1.3** 规范（并分离了语法解析与语义校验）。本页提供语法速查、交互式实时构型预览、完整 EBNF、二硫键规则与核心库 API。

参考原规范：[AbML V1.3 Format Description (PDF)](http://www.bioinf.org.uk/abs/abml/specification/AbMLFormatDescription_V1.3.pdf)

## 语法速查表

<ScienceDiagram name="abml-anatomy" />

字面量（注释值除外）大小写不敏感，忽略注释值之外的空白与换行；规范化序列化输出使用大写域名与关键字、小写特异性字母与 ASCII 撇号 `'`。

| 语法元素 | 写法示例 | 说明 |
| --- | --- | --- |
| 链分隔与域连接 | `VH-CH1 \| VL-CL` | `\|` 分隔物理链，`-` 按 N→C 连接同链结构域 |
| 合法结构域 | `VL` `CL` `VH` `VHH` `CH1` `H` `CH2` `CH3` `CH4` `CHS` `J` `L` `X` `C` | 兼容模式额外接受 `CH5` 并给出扩展提示 |
| 域修饰符 | `>` `@` `+` `_` `!` `*` | 依次为 Knob、Hole、正电荷、负电荷、去糖基化、其他工程修饰 |
| 拆分域 | `VH'1(1)-X(2)-VH'2(1)` | `'n` 表示逻辑域第 `n` 段；同链同类型共享域 ID，段号连续覆盖 `1…n` |
| 抗原特异性 | `VH.a`、`VL.ab` | 仅支持 `VH`、`VL`、`VHH`、`X`；多字母表示共享特异性（如共轻链） |
| 域编号与配对 | `H(3:7,10){1,2}` | 冒号前为本域 ID，冒号后为伙伴 ID 列表；`{…}` 逐一对应各伙伴的二硫键数 |
| 域注释组 | `[ANTI:VEGF]`、`[MOD:NOFCGR,NOTE:LALAPG]` | 支持 `ANTI`、`MOD`、`TYPE`、`LENGTH`、`NOTE`；同组中 `NOTE` 须放最后 |
| 内联序列 | `ASEQ(1)=ACD; DSEQ(1)=GCTTGTGAT;` | 位于分子末尾，按域 ID 绑定氨基酸或 DNA 序列（`C` 化学交联剂不接受序列） |

## 交互式构型示例

以下示例全部取自仓库真实快照并通过自动化解析测试。点击 **试改 AbML** 可实时体验语法校验与 SVG 渲染：

<AbmlPreview
  title="示例 1：标准人 IgG1（含 Fab 与 2 条铰链二硫键）"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:13)-CH1(9:14)-H(10:14,3){1,2}[LENGTH:16]-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9,10){0,1}"
/>

<AbmlPreview
  title="示例 2：Fab-scFv-Fc 异源二聚双抗（KiH + 工程二硫键 + C220S）"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,11){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:13){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:10)-L(9)[LENGTH:15]-VL.b(10:8)-H*(11:3){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(12)-CH3@*(13:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]"
/>

<AbmlPreview
  title="示例 3：5 链 2+1 KiH CrossMab（a:2, b:1）"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,14){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:16){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:17)-CH1(9:18)-H(10:18){1}[LENGTH:5]-L(11)[LENGTH:10]-VH.b(12:19)-CL(13:21){1}-H(14:3){2}[LENGTH:11]-CH2(15)-CH3@*(16:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.a(17:8)-CL(18:9,10){0,1}|VL.b(19:12)-L(20)[LENGTH:2]-CH1(21:13){1}"
/>

::: details 常见写法对比（❌ 容易踩坑 vs ✅ 正确写法）
| 场景 | ❌ 错误写法 | ✅ 正确写法 | 原因 |
| --- | --- | --- | --- |
| 链分隔符 | 换行加 `H1:` 前缀 | `VH.a(1:3)-CH1(2:4)\|VL.a(3:1)-CL(4:2)` | AbML 1.3 用 `\|` 分链，无链名前缀语法 |
| 铰链域名 | `HINGE` | `H` | 标准铰链关键字为 `H` |
| 抗原特异性 | `VH(A)` 或 `VH[A]` | `VH.a`（抗原名写 `[ANTI:VEGF]`） | `.字母` 为特异性代码，`(n)` 为域 ID |
| 缺失伙伴的二硫键 | `VH(1){2}` | `H(3:10){2}` | `{…}` 必须跟在含伙伴列表的 `(id:partners)` 后 |
| 键数与伙伴数不等 | `H(3:7,10){1}` | `H(3:7,10){1,2}` | `{…}` 每项与伙伴 ID 一一对应 |
| 退役语法 | `[ADC]`、`CH2^`、`VA`、`CB` | 使用标准抗体域与 `[MOD:…]` | `[ADC]`、`^` 与 TCR 域已退役，解析器报错 |
:::

## 正式 EBNF 语法

::: details 展开查看完整 EBNF 产生式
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
:::

## 解析、校验与序列化规则

### 1. 修饰符与域类型约束
- 输入时修饰符、split 序号与特异性可按任意顺序出现；序列化固定输出顺序为 `域类型 → 修饰符 (> @ + _ ! *) → 'n → .特异性`。
- `>` / `@`（Knob / Hole）仅允许用于 `CH3`；`+` / `_` 允许用于 `CH3`、`CH1`、`CL`；`!`（去糖基化）允许用于 `CH2`，以及含 `CH4` 重链的 `H` / `CH1` / `CH3` / `CH4`；`*` 允许用于任意域。
- 分子级伪链 `[ADC]` 返回 `retired-adc` 错误，域级修饰符 `^` 返回 `retired-conjugation` 错误，已退役的 TCR 域（`VA`/`CA`/`VB`/`CB`/`VG`/`CG`/`VD`/`CD`）返回 `unknown-domain` 错误。

### 2. 拆分域与共享特异性
- 拆分域至少包含两段，段号连续覆盖 `1…n`，同链同类型共享同一域 ID；若给出 `ASEQ` 与每段 `LENGTH`，各段长度之和须等于 `ASEQ` 长度。
- 共轻链 Fv 当 VH 与 VL 均声明特异性时按**字母交集**计价态：例如 `VH.a` 与 `VH.b` 分别配 `VL.ab`，各计 1 个 `a` 位点与 1 个 `b` 位点。

### 3. 注释键与保留词
- `TYPE` 在 `X` 上接受 `ZIPPER`、`FUSION`、`OTHER`；在 `C` 上接受 `OPDM`、`SPDP`、`SMCC`、`OTHER`。
- `MOD` 保留词遵循原规范 §14.2，包括 `DISULFIDE`、`REMDISULFIDE`/`REMDISULPHIDE`、`NOFCGR`、`NOPROTEINA`、`ENHANCEADCC`、`ENHANCEFCGR`、`ENHANCEFCGR2B`、`ENHANCECDC`、`REDUCEFCRN`、`OTHER` 等；退役词 `CONJUGATION` 触发 `unknown-mod-term` 警告。
- 同组注释中 `NOTE` 必须位于最后，其内部逗号保留为正文；同组出现多条 `NOTE` 时序列化为独立方括号组。

### 4. 二硫键声明与冲突判定
- 已列出的伙伴若省略 `{…}`，默认该伙伴计数为 `0`。
- 两端对同一域对声明不一致时（如 `H(3:7,10){1,2}` 与 `CL(7:2,3)` 对 3–7 分别为 1 和 0），语义校验报告 `conflicting-disulfides`，摘要标记冲突；单向引用报告 `one-way-pair`。
- 摘要对同一域对取「一致声明计数」与「残基结构证据数」的较大值（避免重复相加）；冲突时优先由残基结构证据提供计数。

## `@multiab/core` 编程接口

```ts
import {
  parseAbml,
  validateAbml,
  serializeAbml,
  renderAbmlSvg,
} from '@multiab/core'

const { molecule, diagnostics: syntaxDiagnostics } = parseAbml(abmlText)
const semanticDiagnostics = validateAbml(molecule)
const allDiagnostics = [...syntaxDiagnostics, ...semanticDiagnostics]

// 规范化输出（可选 sequential 顺序重编 ID 并同步映射伙伴与序列）
const normalized = serializeAbml(molecule, { numbering: 'sequential' })

// 渲染 SVG（零 React / DOM 依赖，可在浏览器、Worker 与 Node 中运行）
const svg = renderAbmlSvg(molecule, {
  labels: true,
  chainLabels: true,
  glycans: true,
})
```

> [!NOTE]
> 所有诊断项的 `span` 均为相对于原文的 UTF-16 半开区间 `{ start, end }`，可直接传给 `abmlText.slice(start, end)` 做高亮定位。
