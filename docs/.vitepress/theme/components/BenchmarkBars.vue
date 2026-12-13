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
    label: 'Frozen Full-Chain Cohort (v4)',
    labelZh: '独立全链冻结队列（v4）',
    ratio: '61 / 61',
    pct: 100,
    note: '32 / 32 molecules · 23-model antibody library',
    noteZh: '32 / 32 个分子 · 23 模型抗体参考库',
  },
  {
    label: 'Exact Annotated Boundaries',
    labelZh: '标注精确域边界',
    ratio: '19 / 19',
    pct: 100,
    note: 'v4 cohort annotated boundary truth',
    noteZh: 'v4 队列已标注真值区间',
  },
  {
    label: 'Fab Pairing Calls',
    labelZh: 'Fab 轻重链配对识别',
    ratio: '29 / 29',
    pct: 100,
    note: '0 false splits across 61 negative chains',
    noteZh: '61 条阴性链零误报拆分',
  },
  {
    label: '7-Cohort Variable N-Term Order',
    labelZh: '七套基准 N 端与配对回归',
    ratio: '235 / 235',
    pct: 100,
    note: 'Blinatumomab 7/7 · Nebratamig 14/17 exact spans',
    noteZh: 'Blinatumomab 7/7 · Nebratamig 14/17 精确区间',
  },
  {
    label: 'Library Snapshot Parity (CI)',
    labelZh: '内置 Library 快照一致性（CI）',
    ratio: '34 / 34',
    pct: 100,
    note: 'Recomputed via POST /v1/annotate --check',
    noteZh: '经真实 POST /v1/annotate 逐字段校验',
  },
  {
    label: 'Real Light Chains (Cκ / Cλ1–3,7)',
    labelZh: '真实轻链参考归属（Cκ / Cλ）',
    ratio: '108 / 108',
    pct: 100,
    note: '99 κ + 9 λ chains · 4/4 Cλ self-matches',
    noteZh: '99 条 κ + 9 条 λ · 4/4 Cλ 参考零误报替换',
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
