<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'

interface Metric {
  label: string
  labelZh: string
  ratio: string
  pct: number
  note: string
  noteZh: string
}

const METRICS: Metric[] = [
  {
    label: 'Independent Full-Chain Cohort',
    labelZh: '独立全链评测队列',
    ratio: '61 / 61',
    pct: 100,
    note: '32 / 32 molecules · 20-profile antibody reference library',
    noteZh: '32 / 32 个分子 · 20 个 HMM profile 抗体参考库',
  },
  {
    label: 'Exact Annotated Domain Boundaries',
    labelZh: '真值域边界精确命中',
    ratio: '19 / 19',
    pct: 100,
    note: 'Verified against published boundary annotations',
    noteZh: '对照公开真值域起止区间',
  },
  {
    label: 'Fab Heavy–Light Pairing',
    labelZh: 'Fab 轻重链配对识别',
    ratio: '29 / 29',
    pct: 100,
    note: '0 false split-domain calls across 61 negative chains',
    noteZh: '61 条常规链零误报拆分域',
  },
  {
    label: 'Variable N-Term & Linker Seams',
    labelZh: '可变域 N 端与接头边界回归',
    ratio: '235 / 235',
    pct: 100,
    note: 'Domain order & pairing across 7 benchmark cohorts',
    noteZh: '7 套公开基准队列域顺序与配对全部一致',
  },
  {
    label: 'Offline Library Formats (CI)',
    labelZh: '内置构型库一致性校验（CI）',
    ratio: '42 / 42',
    pct: 100,
    note: '42 entries (24 cards) recomputed via local annotation pipeline',
    noteZh: '42 个条目（24 张卡）经本地注释流水线逐字段核对一致',
  },
  {
    label: 'Real Light Chains (Cκ / Cλ1–3,7)',
    labelZh: '真实轻链恒定区参考归属',
    ratio: '108 / 108',
    pct: 100,
    note: '99 κ + 9 λ chains · 4/4 Cλ self-matches',
    noteZh: '99 条 κ + 9 条 λ 链 · 4/4 Cλ 参考零误报替换',
  },
]

const { lang } = useData()
const isZh = computed(() => lang.value.startsWith('zh'))
</script>

<template>
  <div class="bench-grid">
    <div v-for="m in METRICS" :key="m.label" class="bench-card">
      <div class="bench-top">
        <span class="bench-label">{{ isZh ? m.labelZh : m.label }}</span>
        <strong class="bench-ratio">{{ m.ratio }}</strong>
      </div>
      <div class="bench-track" role="progressbar" :aria-valuenow="m.pct" aria-valuemin="0" aria-valuemax="100">
        <div class="bench-fill" :style="{ width: m.pct + '%' }" />
      </div>
      <div class="bench-note">{{ isZh ? m.noteZh : m.note }}</div>
    </div>
  </div>
</template>
