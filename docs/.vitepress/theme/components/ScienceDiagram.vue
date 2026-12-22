<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'

export type ScienceDiagramName =
  | 'abml-anatomy'
  | 'disulfide-endpoints'
  | 'binding-states'
  | 'vh-vhh-tree'
  | 'crossmab-hinge'
  | 'architecture-flow'

defineProps<{
  name: ScienceDiagramName
}>()

const { lang } = useData()
const isZh = computed(() => lang.value.startsWith('zh'))
</script>

<template>
  <figure class="science-diagram">
    <!-- 1. AbML 1.3 Syntax Anatomy -->
    <svg
      v-if="name === 'abml-anatomy'"
      viewBox="0 0 820 230"
      role="img"
      :aria-label="isZh ? 'AbML 1.3 语法解剖图' : 'AbML 1.3 syntax anatomy diagram'"
    >
      <rect width="820" height="230" rx="10" fill="#ffffff" />
      <text x="24" y="30" fill="#0f172a" font-size="14" font-weight="700">
        {{ isZh ? 'AbML 1.3 单个结构域语法解剖' : 'AbML 1.3 Domain Token Anatomy' }}
      </text>

      <!-- Token chips -->
      <g font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" font-weight="700">
        <rect x="24" y="54" width="62" height="38" rx="6" fill="#dbeafe" stroke="#2563eb" stroke-width="1.5" />
        <text x="55" y="79" text-anchor="middle" fill="#1d4ed8">CH3</text>

        <rect x="92" y="54" width="44" height="38" rx="6" fill="#fce7f3" stroke="#db2777" stroke-width="1.5" />
        <text x="114" y="79" text-anchor="middle" fill="#be185d">&gt;*</text>

        <rect x="142" y="54" width="76" height="38" rx="6" fill="#e0e7ff" stroke="#4f46e5" stroke-width="1.5" />
        <text x="180" y="79" text-anchor="middle" fill="#4338ca">(5:12)</text>

        <rect x="224" y="54" width="48" height="38" rx="6" fill="#fef3c7" stroke="#d97706" stroke-width="1.5" />
        <text x="248" y="79" text-anchor="middle" fill="#b45309">{1}</text>

        <rect x="278" y="54" width="206" height="38" rx="6" fill="#dcfce7" stroke="#16a34a" stroke-width="1.5" />
        <text x="381" y="79" text-anchor="middle" fill="#15803d">[MOD:DISULFIDE,</text>

        <rect x="490" y="54" width="212" height="38" rx="6" fill="#f3e8ff" stroke="#9333ea" stroke-width="1.5" />
        <text x="596" y="79" text-anchor="middle" fill="#7e22ce">NOTE:KIH-S354C]</text>
      </g>

      <!-- Callout lines & labels -->
      <g font-size="12" font-weight="600">
        <line x1="55" y1="92" x2="55" y2="128" stroke="#2563eb" stroke-width="1.5" />
        <text x="55" y="145" text-anchor="middle" fill="#1d4ed8">{{ isZh ? '域类型' : 'Domain' }}</text>
        <text x="55" y="162" text-anchor="middle" fill="#475569" font-weight="400">VH / CH3 / H…</text>

        <line x1="114" y1="92" x2="114" y2="180" stroke="#db2777" stroke-width="1.5" />
        <text x="114" y="196" text-anchor="middle" fill="#be185d">{{ isZh ? '修饰符' : 'Modifiers' }}</text>
        <text x="114" y="212" text-anchor="middle" fill="#475569" font-weight="400">&gt; Knob · * Mod</text>

        <line x1="180" y1="92" x2="180" y2="128" stroke="#4f46e5" stroke-width="1.5" />
        <text x="180" y="145" text-anchor="middle" fill="#4338ca">{{ isZh ? '本域ID:伙伴' : 'ID : Partner' }}</text>
        <text x="180" y="162" text-anchor="middle" fill="#475569" font-weight="400">{{ isZh ? '域 5 配对域 12' : '5 pairs with 12' }}</text>

        <line x1="248" y1="92" x2="248" y2="180" stroke="#d97706" stroke-width="1.5" />
        <text x="248" y="196" text-anchor="middle" fill="#b45309">{{ isZh ? '二硫键数' : 'Disulfides' }}</text>
        <text x="248" y="212" text-anchor="middle" fill="#475569" font-weight="400">{{ isZh ? '1 条链间 S–S' : '1 inter-chain S–S' }}</text>

        <line x1="381" y1="92" x2="381" y2="128" stroke="#16a34a" stroke-width="1.5" />
        <text x="381" y="145" text-anchor="middle" fill="#15803d">{{ isZh ? '标准修饰保留词' : 'Reserved MOD Term' }}</text>
        <text x="381" y="162" text-anchor="middle" fill="#475569" font-weight="400">{{ isZh ? '遵循规范 §14.2' : 'Spec §14.2 vocabulary' }}</text>

        <line x1="596" y1="92" x2="596" y2="128" stroke="#9333ea" stroke-width="1.5" />
        <text x="596" y="145" text-anchor="middle" fill="#7e22ce">{{ isZh ? '备注（同组须置尾）' : 'NOTE (Must be last)' }}</text>
        <text x="596" y="162" text-anchor="middle" fill="#475569" font-weight="400">{{ isZh ? '保留大小写与逗号' : 'Preserves case & commas' }}</text>
      </g>

      <!-- Chain/Specificity pill -->
      <rect x="716" y="54" width="84" height="38" rx="6" fill="#f1f5f9" stroke="#94a3b8" stroke-dasharray="4 3" />
      <text x="758" y="77" text-anchor="middle" fill="#334155" font-family="ui-monospace, monospace" font-size="13" font-weight="700">| …</text>
      <text x="758" y="114" text-anchor="middle" fill="#475569" font-size="11">{{ isZh ? '| 分隔下一链' : '| Next chain' }}</text>
    </svg>

    <!-- 2. IgG1 vs IgG4 & Ck vs Cl Disulfide Endpoints -->
    <svg
      v-else-if="name === 'disulfide-endpoints'"
      viewBox="0 0 820 280"
      role="img"
      :aria-label="isZh ? 'IgG1 与 IgG4 及 Cκ 与 Cλ 二硫键端点对照图' : 'IgG1 vs IgG4 and Ckappa vs Clambda disulfide endpoints'"
    >
      <rect width="820" height="280" rx="10" fill="#ffffff" />

      <!-- Left Panel: IgG1 -->
      <rect x="18" y="18" width="380" height="244" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="36" y="44" fill="#0f172a" font-size="14" font-weight="700">
        {{ isZh ? '人 IgG1 / IgG1(REM) — 上铰链 EU C220' : 'Human IgG1 / IgG1(REM) — Upper-Hinge EU C220' }}
      </text>

      <!-- Heavy chain IgG1 -->
      <rect x="46" y="72" width="88" height="36" rx="6" fill="#dbeafe" stroke="#2563eb" stroke-width="1.5" />
      <text x="90" y="95" text-anchor="middle" fill="#1e3a8a" font-size="13" font-weight="700">CH1</text>
      <line x1="134" y1="90" x2="154" y2="90" stroke="#475569" stroke-width="2" />
      <rect x="154" y="72" width="112" height="36" rx="6" fill="#d1fae5" stroke="#059669" stroke-width="1.5" />
      <text x="210" y="88" text-anchor="middle" fill="#065f46" font-size="12" font-weight="700">H (EPKSC…)</text>
      <text x="210" y="102" text-anchor="middle" fill="#047857" font-size="10.5">EU C220 · C226/C229</text>
      <line x1="266" y1="90" x2="286" y2="90" stroke="#475569" stroke-width="2" />
      <rect x="286" y="72" width="88" height="36" rx="6" fill="#e2e8f0" stroke="#475569" stroke-width="1.5" />
      <text x="330" y="95" text-anchor="middle" fill="#1e293b" font-size="13" font-weight="700">CH2–CH3</text>

      <!-- Light chain Ck -->
      <rect x="46" y="156" width="142" height="38" rx="6" fill="#ffedd5" stroke="#ea580c" stroke-width="1.5" />
      <text x="117" y="173" text-anchor="middle" fill="#9a3412" font-size="12.5" font-weight="700">Cκ (P01834 · 107 aa)</text>
      <text x="117" y="187" text-anchor="middle" fill="#c2410c" font-size="10.5">…FNRGE[C214] (EU)</text>

      <!-- Disulfide bond H C220 to CL C214 -->
      <path d="M 184 108 C 184 134, 174 134, 174 156" fill="none" stroke="#d97706" stroke-width="2.5" />
      <circle cx="184" cy="108" r="4.5" fill="#f59e0b" stroke="#92400e" stroke-width="1.2" />
      <circle cx="174" cy="156" r="4.5" fill="#f59e0b" stroke="#92400e" stroke-width="1.2" />
      <rect x="192" y="121" width="110" height="22" rx="4" fill="#fef3c7" stroke="#d97706" />
      <text x="247" y="136" text-anchor="middle" fill="#92400e" font-size="11" font-weight="700">H C220 — CL C214</text>

      <text x="36" y="222" fill="#475569" font-size="11.5">
        {{ isZh ? '• Cκ 轻链：C214 位于序列最末端（…FNRGEC）' : '• Cκ light chain: C214 is the terminal residue (…FNRGEC)' }}
      </text>
      <text x="36" y="242" fill="#475569" font-size="11.5">
        {{ isZh ? '• H–H 核心铰链：2 条链间键（EU C226 / C229）' : '• H–H core hinge: 2 inter-chain bridges (EU C226 / C229)' }}
      </text>

      <!-- Right Panel: IgG4 + Clambda -->
      <rect x="422" y="18" width="380" height="244" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="440" y="44" fill="#0f172a" font-size="14" font-weight="700">
        {{ isZh ? '人 IgG4 — CH1 EU C131（配 Cλ 示意）' : 'Human IgG4 — CH1 EU C131 (with Cλ Example)' }}
      </text>

      <!-- Heavy chain IgG4 -->
      <rect x="450" y="72" width="106" height="36" rx="6" fill="#dbeafe" stroke="#2563eb" stroke-width="1.5" />
      <text x="503" y="88" text-anchor="middle" fill="#1e3a8a" font-size="12.5" font-weight="700">CH1 (IgG4)</text>
      <text x="503" y="102" text-anchor="middle" fill="#1d4ed8" font-size="10.5">EU C131</text>
      <line x1="556" y1="90" x2="574" y2="90" stroke="#475569" stroke-width="2" />
      <rect x="574" y="72" width="112" height="36" rx="6" fill="#d1fae5" stroke="#059669" stroke-width="1.5" />
      <text x="630" y="88" text-anchor="middle" fill="#065f46" font-size="12" font-weight="700">H (ESKYG…)</text>
      <text x="630" y="102" text-anchor="middle" fill="#047857" font-size="10.5">G220 · S228(P)</text>
      <line x1="686" y1="90" x2="704" y2="90" stroke="#475569" stroke-width="2" />
      <rect x="704" y="72" width="76" height="36" rx="6" fill="#e2e8f0" stroke="#475569" stroke-width="1.5" />
      <text x="742" y="95" text-anchor="middle" fill="#1e293b" font-size="12.5" font-weight="700">CH2–3</text>

      <!-- Light chain Cl -->
      <rect x="450" y="156" width="174" height="38" rx="6" fill="#ffedd5" stroke="#ea580c" stroke-width="1.5" />
      <text x="537" y="173" text-anchor="middle" fill="#9a3412" font-size="12.5" font-weight="700">Cλ1/2/3/7 (106 aa · Kabat)</text>
      <text x="537" y="187" text-anchor="middle" fill="#c2410c" font-size="10.5">…APTE[C214]S215 (107A)</text>

      <!-- Disulfide bond CH1 C131 to CL C214 -->
      <path d="M 488 108 C 488 134, 578 134, 578 156" fill="none" stroke="#d97706" stroke-width="2.5" />
      <circle cx="488" cy="108" r="4.5" fill="#f59e0b" stroke="#92400e" stroke-width="1.2" />
      <circle cx="578" cy="156" r="4.5" fill="#f59e0b" stroke="#92400e" stroke-width="1.2" />
      <rect x="592" y="121" width="128" height="22" rx="4" fill="#fef3c7" stroke="#d97706" />
      <text x="656" y="136" text-anchor="middle" fill="#92400e" font-size="11" font-weight="700">CH1 C131 — CL C214</text>

      <text x="440" y="222" fill="#475569" font-size="11.5">
        {{ isZh ? '• Cλ 轻链：C214 为倒数第二位，尾部保留 S215' : '• Cλ light chain: C214 is penultimate, retaining terminal S215' }}
      </text>
      <text x="440" y="242" fill="#475569" font-size="11.5">
        {{ isZh ? '• S228P 稳定 IgG4 铰链构象，不新增第三条二硫键' : '• S228P stabilizes IgG4 hinge without adding a 3rd S–S bond' }}
      </text>
    </svg>

    <!-- 3. SHA-256 Four-State Annotation Binding -->
    <svg
      v-else-if="name === 'binding-states'"
      viewBox="0 0 820 220"
      role="img"
      :aria-label="isZh ? '前端 SHA-256 四态编号绑定流转图' : 'Frontend SHA-256 four-state annotation binding diagram'"
    >
      <defs>
        <marker id="arrow-slate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
        </marker>
      </defs>
      <rect width="820" height="220" rx="10" fill="#ffffff" />
      <text x="24" y="30" fill="#0f172a" font-size="14" font-weight="700">
        {{ isZh ? '前端 SHA-256 指纹校验与四态绑定流转' : 'Frontend SHA-256 Fingerprint & Four-State Binding Lifecycle' }}
      </text>

      <!-- not-annotated -->
      <rect x="24" y="68" width="160" height="68" rx="8" fill="#f1f5f9" stroke="#64748b" stroke-width="1.5" />
      <text x="104" y="94" text-anchor="middle" fill="#334155" font-size="13" font-weight="700">not-annotated</text>
      <text x="104" y="114" text-anchor="middle" fill="#64748b" font-size="11">
        {{ isZh ? '纯拓扑 / 手工新建域' : 'Pure AbML / manual domain' }}
      </text>

      <!-- Arrow to valid -->
      <line x1="184" y1="102" x2="262" y2="102" stroke="#64748b" stroke-width="1.8" marker-end="url(#arrow-slate)" />
      <text x="223" y="92" text-anchor="middle" fill="#475569" font-size="10.5">/v1/annotate</text>

      <!-- valid -->
      <rect x="268" y="58" width="212" height="88" rx="8" fill="#ecfdf5" stroke="#059669" stroke-width="2" />
      <text x="374" y="84" text-anchor="middle" fill="#065f46" font-size="14" font-weight="700">valid</text>
      <text x="374" y="104" text-anchor="middle" fill="#047857" font-size="11">
        {{ isZh ? 'SHA-256 与依赖域均校验通过' : 'SHA-256 & dependencies verified' }}
      </text>
      <text x="374" y="124" text-anchor="middle" fill="#065f46" font-size="10.5" font-weight="600">
        {{ isZh ? '拖拽/注释/抗原名 → 保持 valid（0 请求）' : 'Pins/Notes/Antigen → stays valid (0 calls)' }}
      </text>

      <!-- Arrow valid -> stale -->
      <path d="M 480 84 C 520 68, 552 68, 594 84" fill="none" stroke="#d97706" stroke-width="1.8" marker-end="url(#arrow-slate)" />
      <text x="537" y="64" text-anchor="middle" fill="#b45309" font-size="10.5" font-weight="600">
        {{ isZh ? '修改 ASEQ / 依赖域' : 'Edit ASEQ / dep' }}
      </text>

      <!-- Arrow stale -> valid -->
      <path d="M 594 120 C 552 136, 520 136, 480 120" fill="none" stroke="#059669" stroke-width="1.8" marker-end="url(#arrow-slate)" />
      <text x="537" y="150" text-anchor="middle" fill="#047857" font-size="10.5" font-weight="600">
        {{ isZh ? 'Re-annotate 或 Undo' : 'Re-annotate or Undo' }}
      </text>

      <!-- stale -->
      <rect x="600" y="68" width="196" height="68" rx="8" fill="#fffbeb" stroke="#d97706" stroke-width="1.5" />
      <text x="698" y="94" text-anchor="middle" fill="#92400e" font-size="13" font-weight="700">stale</text>
      <text x="698" y="114" text-anchor="middle" fill="#b45309" font-size="11">
        {{ isZh ? '保留旧证据追溯，撤下过期审查' : 'Audit retained; stale review paused' }}
      </text>

      <!-- unavailable -->
      <rect x="268" y="168" width="528" height="36" rx="6" fill="#fef2f2" stroke="#fca5a5" />
      <text x="532" y="191" text-anchor="middle" fill="#991b1b" font-size="11.5">
        <tspan font-weight="700">unavailable</tspan>
        {{ isZh ? '：后端返回记录但无可用映射（如 L/X/C 域或运行受限）— 绝不伪造编号' : ': Backend returned no usable mapping (e.g., L/X/C or restricted runtime) — never fabricated' }}
      </text>
    </svg>

    <!-- 4. VH / VHH Decision Tree -->
    <svg
      v-else-if="name === 'vh-vhh-tree'"
      viewBox="0 0 820 270"
      role="img"
      :aria-label="isZh ? 'VH 与 VHH 分类决策流程图' : 'VH vs VHH classification decision tree'"
    >
      <defs>
        <marker id="arrow-tree" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
        </marker>
      </defs>
      <rect width="820" height="270" rx="10" fill="#ffffff" />
      <text x="24" y="30" fill="#0f172a" font-size="14" font-weight="700">
        {{ isZh ? '无已配对 VL 伙伴时的 VH / VHH 分级分类决策树' : 'VH / VHH Tiered Classification Tree (Unpaired Variable Candidates)' }}
      </text>

      <!-- Tier boxes -->
      <rect x="24" y="54" width="166" height="62" rx="8" fill="#dbeafe" stroke="#2563eb" stroke-width="1.5" />
      <text x="107" y="79" text-anchor="middle" fill="#1e3a8a" font-size="12" font-weight="700">
        {{ isZh ? '1. VHH HMM 或严格位点' : '1. VHH HMM / Strict IMGT' }}
      </text>
      <text x="107" y="99" text-anchor="middle" fill="#1d4ed8" font-size="10.5">≥3/4: 42·49·50·52</text>

      <line x1="190" y1="85" x2="220" y2="85" stroke="#475569" stroke-width="1.6" marker-end="url(#arrow-tree)" />

      <rect x="226" y="54" width="176" height="62" rx="8" fill="#f8fafc" stroke="#64748b" stroke-width="1.5" />
      <text x="314" y="79" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="700">
        {{ isZh ? '2. 紧邻 CH1 / CL (≤3 aa)?' : '2. Adjacent CH1/CL (≤3 aa)?' }}
      </text>
      <text x="314" y="99" text-anchor="middle" fill="#475569" font-size="10.5">constant_junction</text>

      <line x1="402" y1="85" x2="432" y2="85" stroke="#475569" stroke-width="1.6" marker-end="url(#arrow-tree)" />

      <rect x="438" y="54" width="174" height="62" rx="8" fill="#f8fafc" stroke="#64748b" stroke-width="1.5" />
      <text x="525" y="79" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="700">
        {{ isZh ? '3. 上下文特征 / 羊驼胚系' : '3. Contextual / Alpaca' }}
      </text>
      <text x="525" y="99" text-anchor="middle" fill="#475569" font-size="10.5">42+50 · R118 · alpaca</text>

      <line x1="612" y1="85" x2="642" y2="85" stroke="#475569" stroke-width="1.6" marker-end="url(#arrow-tree)" />

      <rect x="648" y="54" width="148" height="62" rx="8" fill="#f8fafc" stroke="#64748b" stroke-width="1.5" />
      <text x="722" y="79" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="700">
        {{ isZh ? '4. 单域融合拓扑' : '4. Fusion Topology' }}
      </text>
      <text x="722" y="99" text-anchor="middle" fill="#475569" font-size="10.5">3–40 aa L / pre-H</text>

      <!-- Outcomes row -->
      <line x1="107" y1="116" x2="107" y2="156" stroke="#059669" stroke-width="1.6" marker-end="url(#arrow-tree)" />
      <rect x="24" y="162" width="166" height="58" rx="8" fill="#ecfdf5" stroke="#059669" stroke-width="1.5" />
      <text x="107" y="185" text-anchor="middle" fill="#065f46" font-size="12.5" font-weight="700">
        {{ isZh ? '确定 VHH' : 'Definite VHH' }}
      </text>
      <text x="107" y="204" text-anchor="middle" fill="#047857" font-size="10.5">
        {{ isZh ? '无需人工复核' : 'No review needed' }}
      </text>

      <line x1="314" y1="116" x2="314" y2="156" stroke="#d97706" stroke-width="1.6" marker-end="url(#arrow-tree)" />
      <rect x="226" y="162" width="176" height="58" rx="8" fill="#fffbeb" stroke="#d97706" stroke-width="1.5" />
      <text x="314" y="185" text-anchor="middle" fill="#92400e" font-size="12.5" font-weight="700">
        {{ isZh ? '保留 VH（待复核）' : 'Keep VH (Review)' }}
      </text>
      <text x="314" y="204" text-anchor="middle" fill="#b45309" font-size="10.5">
        {{ isZh ? '附 classification_review' : 'Emits classification_review' }}
      </text>

      <line x1="525" y1="116" x2="525" y2="156" stroke="#d97706" stroke-width="1.6" marker-end="url(#arrow-tree)" />
      <rect x="438" y="162" width="174" height="58" rx="8" fill="#fffbeb" stroke="#d97706" stroke-width="1.5" />
      <text x="525" y="185" text-anchor="middle" fill="#92400e" font-size="12.5" font-weight="700">
        {{ isZh ? '暂定 VHH（待复核）' : 'Tentative VHH (Review)' }}
      </text>
      <text x="525" y="204" text-anchor="middle" fill="#b45309" font-size="10.5">
        {{ isZh ? '如 NbALFA · Ozoralizumab' : 'e.g. NbALFA · Ozoralizumab' }}
      </text>

      <line x1="722" y1="116" x2="722" y2="156" stroke="#d97706" stroke-width="1.6" marker-end="url(#arrow-tree)" />
      <rect x="648" y="162" width="148" height="58" rx="8" fill="#fffbeb" stroke="#d97706" stroke-width="1.5" />
      <text x="722" y="185" text-anchor="middle" fill="#92400e" font-size="12.5" font-weight="700">
        {{ isZh ? '暂定 VHH（待复核）' : 'Tentative VHH (Review)' }}
      </text>
      <text x="722" y="204" text-anchor="middle" fill="#b45309" font-size="10.5">
        {{ isZh ? '一键确认或切回 VH' : 'Confirm or toggle to VH' }}
      </text>

      <text x="24" y="250" fill="#64748b" font-size="11">
        {{ isZh ? '注：已有配对 VL 的常规 VH–VL 保持 VH；在 Editor/Batch 中同序列同规则拷贝支持一键批量确认或切换。' : 'Note: Paired VH–VL remains VH; identical sequence/rule copies confirm or toggle together in Editor & Batch.' }}
      </text>
    </svg>

    <!-- 5. CrossMab CH1-CL Upper-Hinge Transfer -->
    <svg
      v-else-if="name === 'crossmab-hinge'"
      viewBox="0 0 820 265"
      role="img"
      :aria-label="isZh ? '常规 Fab 与 CrossMab CH1-CL 上铰链转移边界对比图' : 'Conventional Fab vs CrossMab CH1-CL upper-hinge transfer diagram'"
    >
      <rect width="820" height="265" rx="10" fill="#ffffff" />

      <!-- Top: Conventional IgG1 Fab -->
      <rect x="18" y="16" width="784" height="106" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="34" y="40" fill="#0f172a" font-size="13" font-weight="700">
        {{ isZh ? '常规 IgG1 Fab 臂（上铰链 EPKSC 位于重链）' : 'Conventional IgG1 Fab Arm (EPKSC Upper Hinge on Heavy Chain)' }}
      </text>

      <rect x="34" y="54" width="90" height="28" rx="5" fill="#2563eb" />
      <text x="79" y="73" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="700">VH</text>
      <rect x="132" y="54" width="120" height="28" rx="5" fill="#dbeafe" stroke="#2563eb" />
      <text x="192" y="73" text-anchor="middle" fill="#1e3a8a" font-size="12" font-weight="700">CH1 (…DKKV)</text>
      <rect x="256" y="54" width="96" height="28" rx="5" fill="#fef3c7" stroke="#d97706" stroke-width="1.5" />
      <text x="304" y="73" text-anchor="middle" fill="#92400e" font-size="11.5" font-weight="700">EPKSC (216–220)</text>
      <rect x="356" y="54" width="144" height="28" rx="5" fill="#d1fae5" stroke="#059669" />
      <text x="428" y="73" text-anchor="middle" fill="#065f46" font-size="11.5" font-weight="700">DKTHTCPPCPA → Fc</text>

      <rect x="540" y="54" width="90" height="28" rx="5" fill="#93c5fd" />
      <text x="585" y="73" text-anchor="middle" fill="#1e3a8a" font-size="12" font-weight="700">VL</text>
      <rect x="638" y="54" width="144" height="28" rx="5" fill="#ffedd5" stroke="#ea580c" />
      <text x="710" y="73" text-anchor="middle" fill="#9a3412" font-size="11.5" font-weight="700">Cκ (…FNRGEC214)</text>

      <text x="34" y="106" fill="#475569" font-size="11">
        {{ isZh ? '轻重链二硫键：重链 EPKSC 的 EU C220 ↔ 轻链 Cκ C214' : 'Fab disulfide: Heavy EPKSC EU C220 ↔ Light Cκ C214' }}
      </text>

      <!-- Bottom: CrossMab CH1-CL (Faricimab Ang-2) -->
      <rect x="18" y="138" width="784" height="112" rx="8" fill="#fffbeb" stroke="#fcd34d" />
      <text x="34" y="162" fill="#78350f" font-size="13" font-weight="700">
        {{ isZh ? 'CrossMab CH1–CL 交叉臂（Faricimab Ang-2：EPKSC 完整随 CH1 转移至短链）' : 'CrossMab CH1–CL Crossed Arm (Faricimab Ang-2: EPKSC Transfers Intact with CH1)' }}
      </text>

      <!-- Long chain ANG2-HC -->
      <text x="34" y="190" fill="#78350f" font-size="11.5" font-weight="700">ANG2-HC (463 aa):</text>
      <rect x="156" y="173" width="74" height="26" rx="5" fill="#ea580c" />
      <text x="193" y="191" text-anchor="middle" fill="#ffffff" font-size="11.5" font-weight="700">VH 1–129</text>
      <rect x="236" y="173" width="170" height="26" rx="5" fill="#ffedd5" stroke="#ea580c" stroke-width="1.5" />
      <text x="321" y="191" text-anchor="middle" fill="#9a3412" font-size="11.5" font-weight="700">Cκ CL 130–236 (…C236)</text>
      <rect x="412" y="173" width="166" height="26" rx="5" fill="#d1fae5" stroke="#059669" />
      <text x="495" y="191" text-anchor="middle" fill="#065f46" font-size="11.5" font-weight="700">DKTHTCPPC (237+) → Fc</text>

      <!-- Short chain ANG2-LC -->
      <text x="34" y="228" fill="#78350f" font-size="11.5" font-weight="700">ANG2-LC (213 aa):</text>
      <rect x="156" y="211" width="74" height="26" rx="5" fill="#fdba74" />
      <text x="193" y="229" text-anchor="middle" fill="#7c2d12" font-size="11.5" font-weight="700">VL 1–108</text>
      <rect x="236" y="211" width="54" height="26" rx="5" fill="#f3e8ff" stroke="#9333ea" />
      <text x="263" y="229" text-anchor="middle" fill="#6b21a8" font-size="11" font-weight="700">L: SS</text>
      <rect x="296" y="211" width="110" height="26" rx="5" fill="#dbeafe" stroke="#2563eb" />
      <text x="351" y="229" text-anchor="middle" fill="#1e3a8a" font-size="11.5" font-weight="700">CH1 111–208</text>
      <rect x="412" y="211" width="166" height="26" rx="5" fill="#fef3c7" stroke="#d97706" stroke-width="1.8" />
      <text x="495" y="229" text-anchor="middle" fill="#92400e" font-size="11.5" font-weight="700">EPKSC 209–213 (EU C220)</text>

      <!-- Bond badge -->
      <rect x="594" y="185" width="192" height="44" rx="6" fill="#ffffff" stroke="#d97706" stroke-width="1.5" />
      <text x="690" y="204" text-anchor="middle" fill="#92400e" font-size="11.5" font-weight="700">
        {{ isZh ? '交叉臂 S–S 端点' : 'Crossed-Arm S–S Bond' }}
      </text>
      <text x="690" y="221" text-anchor="middle" fill="#78350f" font-size="11">CL C236 ↔ CH1-H C213</text>
    </svg>

    <!-- 6. Architecture & /v1/annotate Data Flow -->
    <svg
      v-else-if="name === 'architecture-flow'"
      viewBox="0 0 820 250"
      role="img"
      :aria-label="isZh ? 'MultiAb Toolkit 单端口架构与数据流图' : 'MultiAb Toolkit single-port architecture and data flow'"
    >
      <defs>
        <marker id="arrow-arch" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563eb" />
        </marker>
      </defs>
      <rect width="820" height="250" rx="10" fill="#ffffff" />
      <text x="24" y="30" fill="#0f172a" font-size="14" font-weight="700">
        {{ isZh ? '本地单端口架构（just start · 127.0.0.1:8274）与离线数据流' : 'Local Single-Port Architecture (just start · 127.0.0.1:8274) & Offline Flow' }}
      </text>

      <!-- Browser / Web -->
      <rect x="24" y="56" width="214" height="148" rx="8" fill="#eff6ff" stroke="#2563eb" stroke-width="1.5" />
      <text x="131" y="80" text-anchor="middle" fill="#1e3a8a" font-size="13" font-weight="700">apps/web (React 19)</text>
      <rect x="38" y="94" width="186" height="44" rx="6" fill="#ffffff" stroke="#93c5fd" />
      <text x="131" y="113" text-anchor="middle" fill="#1d4ed8" font-size="11.5" font-weight="700">packages/core (Pure TS)</text>
      <text x="131" y="129" text-anchor="middle" fill="#475569" font-size="10.5">AbML · SVG · Fc/CrossMab · SHA-256</text>
      <text x="131" y="160" text-anchor="middle" fill="#334155" font-size="11">
        {{ isZh ? '• 编辑 / 组装 / 合集 + Worker' : '• Editor / Assemble / Collection + Worker' }}
      </text>
      <text x="131" y="178" text-anchor="middle" fill="#334155" font-size="10.5">
        {{ isZh ? '• PNG / FASTA / PDF / Excel / 会话 v3' : '• PNG / FASTA / PDF / Excel / Session v3' }}
      </text>

      <!-- Arrow Web <-> FastAPI -->
      <line x1="238" y1="112" x2="316" y2="112" stroke="#2563eb" stroke-width="1.8" marker-end="url(#arrow-arch)" />
      <text x="277" y="102" text-anchor="middle" fill="#1d4ed8" font-size="10.5" font-weight="600">POST /v1/annotate</text>
      <line x1="316" y1="142" x2="238" y2="142" stroke="#2563eb" stroke-width="1.8" marker-end="url(#arrow-arch)" />
      <text x="277" y="158" text-anchor="middle" fill="#475569" font-size="10.5">AbML + EU/IMGT</text>

      <!-- FastAPI -->
      <rect x="322" y="56" width="212" height="148" rx="8" fill="#f0fdf4" stroke="#16a34a" stroke-width="1.5" />
      <text x="428" y="80" text-anchor="middle" fill="#14532d" font-size="13" font-weight="700">apps/sequence_service</text>
      <text x="428" y="100" text-anchor="middle" fill="#15803d" font-size="11.5" font-weight="600">FastAPI + Uvicorn (:8274)</text>
      <text x="428" y="124" text-anchor="middle" fill="#334155" font-size="11">• GET /healthz</text>
      <text x="428" y="142" text-anchor="middle" fill="#334155" font-size="11">• POST /v1/annotate (fasta/csv/domain)</text>
      <text x="428" y="160" text-anchor="middle" fill="#334155" font-size="11">
        {{ isZh ? '• 2 MB 限流 · 2 并发槽位' : '• 2 MB body cap · 2-slot semaphores' }}
      </text>
      <text x="428" y="178" text-anchor="middle" fill="#334155" font-size="11">
        {{ isZh ? '• 可托管静态 apps/web/dist' : '• Serves static apps/web/dist' }}
      </text>

      <!-- Arrow FastAPI -> Local Engines -->
      <line x1="534" y1="100" x2="594" y2="100" stroke="#2563eb" stroke-width="1.8" marker-end="url(#arrow-arch)" />
      <line x1="534" y1="158" x2="594" y2="158" stroke="#2563eb" stroke-width="1.8" marker-end="url(#arrow-arch)" />

      <!-- Local Engines -->
      <rect x="600" y="56" width="196" height="72" rx="8" fill="#fffbeb" stroke="#d97706" stroke-width="1.5" />
      <text x="698" y="82" text-anchor="middle" fill="#92400e" font-size="12.5" font-weight="700">HMMER 3.4 + reference/default</text>
      <text x="698" y="104" text-anchor="middle" fill="#b45309" font-size="10.5">
        {{ isZh ? '20 个 HMM profile + EU/Kabat 参考包' : '20 HMM profiles + EU/Kabat bundle' }}
      </text>

      <rect x="600" y="138" width="196" height="66" rx="8" fill="#faf5ff" stroke="#9333ea" stroke-width="1.5" />
      <text x="698" y="164" text-anchor="middle" fill="#6b21a8" font-size="12.5" font-weight="700">ANARCI (Pinned)</text>
      <text x="698" y="185" text-anchor="middle" fill="#7e22ce" font-size="10.5">
        {{ isZh ? 'IMGT / Kabat 编号 + IgV 胚系' : 'IMGT / Kabat + IgV germlines' }}
      </text>

      <!-- Footer note -->
      <text x="24" y="232" fill="#64748b" font-size="11">
        {{ isZh ? '独立 CLI（bin/multiab.mjs）直接调用 packages/core + 无头 Chromium，无需启动 Web 服务。' : 'Standalone CLI (bin/multiab.mjs) calls packages/core + headless Chromium directly without starting the web server.' }}
      </text>
    </svg>
  </figure>
</template>
