# AbML 1.3 Grammar & Data Specification

AbML is the text format MultiAb Toolkit uses to describe antibody topologies, implementing Andrew C. R. Martin's AbML V1.3 specification. The first half of this page is a cheat sheet with examples for writing AbML; the second half is the formal specification for developers and anyone who needs to check the details. When you edit on the canvas you rarely need to type AbML yourself.

Reference specification: [AbML V1.3 Format Description (PDF)](http://www.bioinf.org.uk/abs/abml/specification/AbMLFormatDescription_V1.3.pdf)

## Syntax Cheat Sheet

The simplest AbML lists only domain order, for example `VH-CH1-H-CH2-CH3|VL-CL`; pairing, disulfides, specificity and modifications can be layered on afterwards.

<ScienceDiagram name="abml-anatomy" />

Keywords (excluding comment values) are case-insensitive; whitespace and newlines outside comment values are ignored. Canonical serialization emits uppercase domain/keyword names, lowercase specificity letters, and ASCII apostrophes `'`.

| Element | Example | Meaning |
| --- | --- | --- |
| Chain & domain links | `VH-CH1 \| VL-CL` | `\|` separates physical chains; `-` links domains N→C |
| Valid domain types | `VL` `CL` `VH` `VHH` `CH1` `H` `CH2` `CH3` `CH4` `CHS` `J` `L` `X` `C` | Lenient mode also accepts `CH5` with an extension diagnostic |
| Modifiers | `>` `@` `+` `_` `!` `*` | Knob, Hole, positive charge, negative charge, aglycosylation, other engineering modification |
| Split domains | `VH'1(1)-X(2)-VH'2(1)` | `'n` denotes segment `n` of one logical domain; segments share domain ID on the same chain and cover `1…n` |
| Specificity | `VH.a`, `VL.ab` | Allowed on `VH`, `VL`, `VHH`, `X`; multi-letter tags indicate shared specificity (e.g., common light chain) |
| IDs & disulfides | `H(3:7,10){1,2}` | Domain ID before `:`, partner IDs after `:`, `{…}` disulfide counts matching each partner positionally |
| Comment groups | `[ANTI:VEGF]`, `[MOD:NOFCGR,NOTE:LALAPG]` | Supports `ANTI`, `MOD`, `TYPE`, `LENGTH`, `NOTE`; `NOTE` must appear last within a group |
| Inline sequences | `ASEQ(1)=ACD; DSEQ(1)=GCTTGTGAT;` | Trailing sequence records bound by domain ID (`C` chemical cross-linkers do not accept sequences) |

## Interactive Topology Examples

All examples below are taken from verified repository snapshots and continuously checked by automated unit tests. Click **Edit AbML** to experiment live:

<AbmlPreview
  title="Example 1: Canonical Human IgG1 (Fab + 2 Hinge Disulfides)"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:13)-CH1(9:14)-H(10:14,3){1,2}[LENGTH:16]-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9,10){0,1}"
/>

<AbmlPreview
  title="Example 2: Fab-scFv-Fc Heterodimer (KiH + Engineered Disulfide + C220S)"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,11){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:13){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:10)-L(9)[LENGTH:15]-VL.b(10:8)-H*(11:3){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(12)-CH3@*(13:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]"
/>

<AbmlPreview
  title="Example 3: 5-Chain 2+1 KiH CrossMab (a:2, b:1)"
  code="VH.a(1:6)-CH1(2:7)-H(3:7,14){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:16){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:17)-CH1(9:18)-H(10:18){1}[LENGTH:5]-L(11)[LENGTH:10]-VH.b(12:19)-CL(13:21){1}-H(14:3){2}[LENGTH:11]-CH2(15)-CH3@*(16:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.a(17:8)-CL(18:9,10){0,1}|VL.b(19:12)-L(20)[LENGTH:2]-CH1(21:13){1}"
/>

::: details Common Pitfalls (❌ Avoid vs ✅ Valid AbML 1.3)
| Case | ❌ Avoid | ✅ Valid AbML 1.3 | Why |
| --- | --- | --- | --- |
| Chain separator | Newlines with `H1:` prefix | `VH.a(1:3)-CH1(2:4)\|VL.a(3:1)-CL(4:2)` | Chains are delimited by `\|`, not named prefixes |
| Hinge keyword | `HINGE` | `H` | Canonical hinge domain type is `H` |
| Specificity | `VH(A)` or `VH[A]` | `VH.a` (antigen name in `[ANTI:VEGF]`) | `.letters` denotes specificity; `(n)` denotes domain ID |
| Disulfide without partner | `VH(1){2}` | `H(3:10){2}` | `{…}` must follow a `(id:partners)` reference |
| Partner / count mismatch | `H(3:7,10){1}` | `H(3:7,10){1,2}` | Disulfide counts must match partner count 1-to-1 |
| Retired syntax | `[ADC]`, `CH2^`, `VA`, `CB` | Standard antibody domains + `[MOD:…]` | `[ADC]`, `^`, and TCR domains are retired errors |
:::

---

## Formal Specification

The rest of this page is for developers and readers who need to verify rule details.

### EBNF Grammar

::: details Expand Full EBNF Production Rules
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

### Parsing, Validation & Serialization Rules

#### 1. Modifier & Domain Constraints
- Qualifiers may appear in any order during input; canonical serialization emits `domain-type → modifiers (> @ + _ ! *) → 'n → .specificity`.
- `>` / `@` (Knob / Hole) are allowed only on `CH3`; `+` / `_` on `CH3`, `CH1`, `CL`; `!` (aglycosylation) on `CH2` and on `H` / `CH1` / `CH3` / `CH4` of `CH4`-bearing chains; `*` on any domain.
- Molecule-level `[ADC]` emits `retired-adc`, domain-level `^` emits `retired-conjugation`, and retired TCR domain names (`VA`/`CA`/`VB`/`CB`/`VG`/`CG`/`VD`/`CD`) emit `unknown-domain`.

#### 2. Split Domains & Shared Specificity
- Split domains require at least 2 segments covering `1…n` contiguously, sharing one explicit domain ID on the same chain; when `ASEQ` and per-segment `LENGTH` are present, segment lengths must sum to `ASEQ.length`.
- Common light chain Fv valency computes the **letter intersection** when both VH and VL declare specificity (`VH.a` + `VL.ab` yields 1 `a` site; `VH.b` + `VL.ab` yields 1 `b` site).

#### 3. Comment Keys & Reserved Terms
- `TYPE` accepts `ZIPPER`, `FUSION`, `OTHER` on `X`, and `OPDM`, `SPDP`, `SMCC`, `OTHER` on `C`.
- `MOD` reserved terms follow §14.2 (`DISULFIDE`, `REMDISULFIDE`/`REMDISULPHIDE`, `NOFCGR`, `NOPROTEINA`, `ENHANCEADCC`, `ENHANCEFCGR`, `ENHANCEFCGR2B`, `ENHANCECDC`, `REDUCEFCRN`, `OTHER`); retired `CONJUGATION` produces an `unknown-mod-term` warning.
- `NOTE` must appear last inside a bracket group so internal commas remain literal text; multiple `NOTE` entries serialize into separate bracket groups.

#### 4. Disulfide Declarations, Fc Conflicts & Structure-Only Serialization
- Omitting `{…}` on a listed partner defaults its bond count to `0`.
- Disagreement between two domains (e.g., `H(3:7,10){1,2}` vs. `CL(7:2,3)`) raises `conflicting-disulfides`; asymmetric references raise `one-way-pair`.
- Summaries take `max(consistent declared count, residue-level structural evidence)` per pair rather than summing; when declarations conflict, structural evidence supplies the count.
- Paired `CH3:CH3` domains declaring different heterodimerization platforms (including `[MOD:OTHER,NOTE:SEED]`) emit a `fc-platform-conflict` warning, and mutually exclusive Fc presets on a single `CH2`/`CH3` domain emit `fc-preset-conflict`.
- Exported AbML is **structure-only**: `serializeAbml` never emits `ASEQ`/`DSEQ` sequence tails, and portable exports (`serializePortableAbml`, batch manifests, Summary Excel) additionally strip internal `@MultiAb:*` note tokens.
