<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useData } from 'vitepress'
import { parseAbml } from '../../../../packages/core/src/abml-parser'
import { renderAbmlSvg } from '../../../../packages/core/src/abml-svg'

interface ShowcaseItem {
  id: string
  group: string
  groupZh: string
  title: string
  titleZh: string
  summary: string
  summaryZh: string
  code: string
}

const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: 'igg1',
    group: 'Core',
    groupZh: '常规构型',
    title: 'Human IgG1',
    titleZh: '人 IgG1 常规单抗',
    summary: '2H + 2L with EU C220 Fab bonds and 2 hinge H–H bridges.',
    summaryZh: '2H + 2L，含 EU C220 轻重链键与 2 条铰链 H–H 桥。',
    code: 'VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:13)-CH1(9:14)-H(10:14,3){1,2}[LENGTH:16]-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9,10){0,1}',
  },
  {
    id: 'vhh-fc-igg1',
    group: 'Core',
    groupZh: '常规构型',
    title: 'VHH-Fc (IgG1)',
    titleZh: '双价 VHH-Fc (IgG1)',
    summary: 'Single-domain nanobody fusion with C220S removing unpaired hinge Cys.',
    summaryZh: '单域纳米抗体融合 Fc，默认携带 C220S 消除游离上铰链 Cys。',
    code: 'VHH.a(1)-H*(2:6){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(3)-CH3(4:8)|VHH.a(5)-H*(6:2){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(7)-CH3(8:4)',
  },
  {
    id: 'kih-crossmab-ch1-cl',
    group: '1+1',
    groupZh: '1+1 双抗',
    title: 'KiH CrossMab (CH1–CL)',
    titleZh: 'KiH CrossMab (CH1–CL)',
    summary: 'Asymmetric bispecific with CH1–CL swap, upper-hinge transfer & KiH S–S.',
    summaryZh: '经典 CH1–CL 交叉臂双抗，含上铰链转移与 KiH 工程二硫键。',
    code: 'VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:12){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:13)-CL(9:15){1}-H(10:3){2}[LENGTH:11]-CH2(11)-CH3@*(12:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.b(13:8)-L(14)[LENGTH:2]-CH1(15:9){1}',
  },
  {
    id: 'fab-scfv-fc',
    group: '1+1',
    groupZh: '1+1 双抗',
    title: 'Fab-scFv-Fc (KiH)',
    titleZh: 'Fab-scFv-Fc 异源双抗',
    summary: 'Conventional Fab arm paired with an scFv-Fc arm carrying C220S.',
    summaryZh: '常规 Fab 臂配对带 C220S 的 scFv-Fc 臂，避开轻链错配。',
    code: 'VH.a(1:6)-CH1(2:7)-H(3:7,11){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:13){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:10)-L(9)[LENGTH:15]-VL.b(10:8)-H*(11:3){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(12)-CH3@*(13:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]',
  },
  {
    id: 'common-light-kih',
    group: '1+1',
    groupZh: '1+1 双抗',
    title: 'Common-Light KiH',
    titleZh: '共轻链 KiH 双抗',
    summary: 'Two distinct VH arms sharing an identical light chain sequence.',
    summaryZh: '两条不同重链配对同一条共用轻链，简化表达与纯化。',
    code: 'VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:12){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:13)-CH1(9:14)-H(10:14,3){1,2}[LENGTH:16]-CH2(11)-CH3@*(12:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.b(13:8)-CL(14:9,10){0,1}',
  },
  {
    id: 'crossmab-2-1',
    group: '2+1',
    groupZh: '2+1 三价',
    title: 'KiH CrossMab (2+1)',
    titleZh: '5 链 2+1 CrossMab',
    summary: '5 chains forming 2 conventional Fabs (a) + 1 crossed Fab (b).',
    summaryZh: '5 条物理链组成两个常规 Fab（a）与一个交叉 Fab（b），价态 2:1。',
    code: 'VH.a(1:6)-CH1(2:7)-H(3:7,14){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:16){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:17)-CH1(9:18)-H(10:18){1}[LENGTH:5]-L(11)[LENGTH:10]-VH.b(12:19)-CL(13:21){1}-H(14:3){2}[LENGTH:11]-CH2(15)-CH3@*(16:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.a(17:8)-CL(18:9,10){0,1}|VL.b(19:12)-L(20)[LENGTH:2]-CH1(21:13){1}',
  },
  {
    id: 'dvd-ig',
    group: '2+2',
    groupZh: '2+2 四价',
    title: 'DVD-Ig (IgG1)',
    titleZh: 'DVD-Ig 双可变域四价',
    summary: 'Symmetric tetravalent format stacking outer and inner VH/VL pairs.',
    summaryZh: '对称四价构型，在常规 IgG 外侧串联第二组可变域与接头。',
    code: 'VH.a(1:8)-L(2)[LENGTH:10]-VH.b(3:10)-CH1(4:11)-H(5:11,16){1,2}[LENGTH:16]-CH2(6)-CH3(7:18)|VL.a(8:1)-L(9)[LENGTH:10]-VL.b(10:3)-CL(11:4,5){0,1}|VH.a(12:19)-L(13)[LENGTH:10]-VH.b(14:21)-CH1(15:22)-H(16:22,5){1,2}[LENGTH:16]-CH2(17)-CH3(18:7)|VL.a(19:12)-L(20)[LENGTH:10]-VL.b(21:14)-CL(22:15,16){0,1}',
  },
  {
    id: 'bite',
    group: '1+1',
    groupZh: '无 Fc 双抗',
    title: 'BiTE (Tandem scFv)',
    titleZh: 'BiTE 双特异串联 scFv',
    summary: 'Compact Fc-free tandem scFv connected by a 5-aa short linker.',
    summaryZh: '紧凑的无 Fc 串联 scFv 构型，通过 5 aa 短接头桥接双靶点。',
    code: 'VH.a(1:3)-L(2)[LENGTH:15]-VL.a(3:1)-L(4)[LENGTH:5]-VH.b(5:7)-L(6)[LENGTH:15]-VL.b(7:5)',
  },
]

const { lang } = useData()
const isZh = computed(() => lang.value.startsWith('zh'))

const rootRef = ref<HTMLElement | null>(null)
const visible = ref(false)
const activeId = ref<string | null>(null)
const copiedId = ref<string | null>(null)
let observer: IntersectionObserver | null = null

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || !rootRef.value) {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        visible.value = true
        observer?.disconnect()
        observer = null
      }
    },
    { rootMargin: '160px' },
  )
  observer.observe(rootRef.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
})

const cards = computed(() =>
  SHOWCASE_ITEMS.map((item) => {
    let svg = ''
    if (visible.value) {
      const { molecule } = parseAbml(item.code)
      svg = renderAbmlSvg(molecule, {
        labels: false,
        chainLabels: false,
        comments: false,
        glycans: true,
      })
    }
    return { ...item, svg }
  }),
)

const activeItem = computed(() => SHOWCASE_ITEMS.find((i) => i.id === activeId.value) ?? null)

function toggleCard(id: string) {
  activeId.value = activeId.value === id ? null : id
}

async function copyCode(item: ShowcaseItem) {
  try {
    await navigator.clipboard.writeText(item.code)
    copiedId.value = item.id
    setTimeout(() => {
      if (copiedId.value === item.id) copiedId.value = null
    }, 1800)
  } catch {
    // clipboard unavailable
  }
}
</script>

<template>
  <div ref="rootRef" class="topology-showcase">
    <div class="topology-grid">
      <button
        v-for="card in cards"
        :key="card.id"
        type="button"
        class="topology-card"
        :class="{ active: activeId === card.id }"
        @click="toggleCard(card.id)"
      >
        <div class="topology-card-top">
          <span class="topology-badge">{{ isZh ? card.groupZh : card.group }}</span>
          <span class="topology-title">{{ isZh ? card.titleZh : card.title }}</span>
        </div>
        <div class="topology-thumb">
          <div v-if="card.svg" class="topology-svg" v-html="card.svg" />
          <span v-else class="abml-preview-placeholder">…</span>
        </div>
        <p class="topology-summary">{{ isZh ? card.summaryZh : card.summary }}</p>
      </button>
    </div>

    <div v-if="activeItem" class="topology-detail">
      <div class="topology-detail-head">
        <strong>{{ isZh ? activeItem.titleZh : activeItem.title }} — AbML 1.3</strong>
        <button type="button" class="abml-preview-btn" @click="copyCode(activeItem)">
          {{ copiedId === activeItem.id ? (isZh ? '已复制' : 'Copied') : (isZh ? '复制 AbML' : 'Copy AbML') }}
        </button>
      </div>
      <pre class="topology-code"><code>{{ activeItem.code }}</code></pre>
    </div>
  </div>
</template>
