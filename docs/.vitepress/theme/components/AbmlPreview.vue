<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useData } from 'vitepress'
import { parseAbml } from '../../../../packages/core/src/abml-parser'
import { validateAbml } from '../../../../packages/core/src/abml-validation'
import { renderAbmlSvg } from '../../../../packages/core/src/abml-svg'
import { serializeMinimalAbml } from '../../../../packages/core/src/abml-serializer'
import type { AbmlDiagnostic } from '../../../../packages/core/src/abml-model'

export interface AbmlPresetOption {
  id: string
  label: string
  labelZh?: string
  code: string
}

const DEFAULT_PRESETS: AbmlPresetOption[] = [
  {
    id: 'igg1',
    label: 'IgG1',
    labelZh: 'IgG1 常规单抗',
    code: 'VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2,3){0,1}|VH.a(8:13)-CH1(9:14)-H(10:14,3){1,2}[LENGTH:16]-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9,10){0,1}',
  },
  {
    id: 'crossmab',
    label: 'KiH CrossMab (CH1-CL)',
    labelZh: 'KiH CrossMab (CH1-CL)',
    code: 'VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}[LENGTH:16]-CH2(4)-CH3>*(5:12){1}[NOTE:KIH-knob][MOD:DISULFIDE,NOTE:KIH-S354C]|VL.a(6:1)-CL(7:2,3){0,1}|VH.b(8:13)-CL(9:15){1}-H(10:3){2}[LENGTH:11]-CH2(11)-CH3@*(12:5){1}[NOTE:KIH-hole][MOD:DISULFIDE,NOTE:KIH-Y349C]|VL.b(13:8)-L(14)[LENGTH:2]-CH1(15:9){1}',
  },
  {
    id: 'vhh-fc',
    label: 'VHH-Fc (IgG1)',
    labelZh: 'VHH-Fc (IgG1)',
    code: 'VHH.a(1)-H*(2:6){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(3)-CH3(4:8)|VHH.a(5)-H*(6:2){2}[LENGTH:16][MOD:OTHER,NOTE:C220S]-CH2(7)-CH3(8:4)',
  },
  {
    id: 'bite',
    label: 'BiTE (scFv-scFv)',
    labelZh: 'BiTE 双特异串联 scFv',
    code: 'VH.a(1:3)-L(2)[LENGTH:15]-VL.a(3:1)-L(4)[LENGTH:5]-VH.b(5:7)-L(6)[LENGTH:15]-VL.b(7:5)',
  },
]

const props = withDefaults(
  defineProps<{
    code?: string
    title?: string
    playground?: boolean
    presets?: AbmlPresetOption[]
  }>(),
  {
    code: '',
    title: 'AbML 1.3 Preview',
    playground: false,
    presets: undefined,
  },
)

const { lang } = useData()
const isZh = computed(() => lang.value.startsWith('zh'))

const activePresets = computed(() => {
  if (props.presets && props.presets.length > 0) return props.presets
  if (props.playground) return DEFAULT_PRESETS
  return []
})

const selectedPresetId = ref(
  props.presets?.[0]?.id ?? (props.playground ? DEFAULT_PRESETS[0].id : ''),
)

function initialCode(): string {
  if (props.code.trim()) return props.code.trim()
  const first = activePresets.value[0]
  return first ? first.code.trim() : DEFAULT_PRESETS[0].code
}

const containerRef = ref<HTMLElement | null>(null)
const isVisible = ref(false)
const showEditor = ref(false)
const miniMode = ref(false)
const standardEditor = ref<HTMLTextAreaElement | null>(null)
const draft = ref(initialCode())
const baseline = ref(initialCode())
const lastValidSvg = ref('')
const lastMinimal = ref('')

let observer: IntersectionObserver | null = null

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || !containerRef.value) {
    isVisible.value = true
    return
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        isVisible.value = true
        observer?.disconnect()
        observer = null
      }
    },
    { rootMargin: '160px' },
  )
  observer.observe(containerRef.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
})

function selectPreset(preset: AbmlPresetOption) {
  selectedPresetId.value = preset.id
  draft.value = preset.code.trim()
  baseline.value = preset.code.trim()
}

async function pasteMini(event: ClipboardEvent) {
  if (!event.clipboardData?.types.includes('text/plain')) return
  event.preventDefault()
  draft.value = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
  miniMode.value = false
  await nextTick()
  standardEditor.value?.focus({ preventScroll: true })
}

function resetCode() {
  draft.value = baseline.value
}

// Standard / Mini switch the AbML source view only (as in the editor); the canvas is unaffected.
function selectView(mini: boolean) {
  miniMode.value = mini
  if (mini) showEditor.value = true
}

const evaluated = computed(() => {
  if (!isVisible.value) {
    return {
      svg: '',
      minimal: '',
      errors: [] as AbmlDiagnostic[],
      warnings: [] as AbmlDiagnostic[],
      runtimeError: '',
    }
  }
  try {
    const parsed = parseAbml(draft.value)
    const semantic = validateAbml(parsed.molecule)
    const all = [...parsed.diagnostics, ...semantic]
    const errors = all.filter((d) => d.severity === 'error')
    const warnings = all.filter((d) => d.severity === 'warning')
    if (!parsed.molecule.chains.length && !errors.length) {
      errors.push({ severity: 'error', code: 'empty-chain', span: { start: 0, end: draft.value.length },
        message: isZh.value ? '未找到 AbML 链。' : 'No AbML chains found.' })
    }
    if (errors.length > 0) {
      return { svg: '', minimal: '', errors, warnings, runtimeError: '' }
    }
    const svg = renderAbmlSvg(parsed.molecule, {
      labels: true,
      chainLabels: true,
      comments: false,
      glycans: true,
    })
    return { svg, minimal: serializeMinimalAbml(parsed.molecule), errors, warnings, runtimeError: '' }
  } catch (err) {
    return {
      svg: '',
      minimal: '',
      errors: [] as AbmlDiagnostic[],
      warnings: [] as AbmlDiagnostic[],
      runtimeError: err instanceof Error ? err.message : String(err),
    }
  }
})

watch(
  () => evaluated.value.svg,
  (svg) => {
    if (svg) lastValidSvg.value = svg
  },
  { immediate: true },
)

watch(
  () => evaluated.value.minimal,
  (minimal) => {
    if (minimal) lastMinimal.value = minimal
  },
  { immediate: true },
)

const displayMinimal = computed(() => evaluated.value.minimal || lastMinimal.value)
const displaySvg = computed(() => evaluated.value.svg || lastValidSvg.value)
const hasErrors = computed(
  () => evaluated.value.errors.length > 0 || Boolean(evaluated.value.runtimeError),
)
</script>

<template>
  <div ref="containerRef" class="abml-preview-card">
    <div class="abml-preview-header">
      <div class="abml-preview-title-group">
        <span class="abml-preview-title">{{ title }}</span>
        <span
          v-if="isVisible"
          class="abml-status-badge"
          :class="hasErrors ? 'is-error' : evaluated.warnings.length ? 'is-warn' : 'is-valid'"
        >
          {{
            hasErrors
              ? (isZh ? '语法错误' : 'Error')
              : evaluated.warnings.length
                ? (isZh ? `有效 (${evaluated.warnings.length} 警告)` : `Valid (${evaluated.warnings.length} warn)`)
                : (isZh ? '有效' : 'Valid')
          }}
        </span>
      </div>

      <div class="abml-preview-actions">
        <button
          type="button"
          class="abml-preview-btn"
          :class="{ active: !miniMode }"
          @click="selectView(false)"
        >
          {{ isZh ? '标准 AbML' : 'Standard' }}
        </button>
        <button
          type="button"
          class="abml-preview-btn"
          :class="{ active: miniMode }"
          @click="selectView(true)"
        >
          {{ isZh ? '最简 AbML' : 'Mini' }}
        </button>
        <button
          type="button"
          class="abml-preview-btn"
          :class="{ active: showEditor }"
          @click="showEditor = !showEditor"
        >
          {{ showEditor ? (isZh ? '收起 AbML' : 'Hide AbML') : (isZh ? '试改 AbML' : 'Edit AbML') }}
        </button>
        <button
          v-if="showEditor && !miniMode && draft !== baseline"
          type="button"
          class="abml-preview-btn"
          @click="resetCode"
        >
          {{ isZh ? '重置' : 'Reset' }}
        </button>
      </div>
    </div>

    <div v-if="activePresets.length > 1" class="abml-preset-bar">
      <button
        v-for="preset in activePresets"
        :key="preset.id"
        type="button"
        class="abml-preset-chip"
        :class="{ active: selectedPresetId === preset.id }"
        @click="selectPreset(preset)"
      >
        {{ isZh && preset.labelZh ? preset.labelZh : preset.label }}
      </button>
    </div>

    <div class="abml-preview-stage" :class="{ 'is-stale': hasErrors && displaySvg }">
      <div v-if="!isVisible" class="abml-preview-placeholder">
        {{ isZh ? '滚动至此处加载构型预览…' : 'Loading schematic preview…' }}
      </div>
      <div v-else-if="displaySvg" class="abml-preview-svg" v-html="displaySvg" />
      <div v-else class="abml-preview-error">
        {{ evaluated.runtimeError || evaluated.errors[0]?.message || (isZh ? '无法解析 AbML' : 'Unable to parse AbML') }}
      </div>
    </div>

    <div v-if="showEditor" class="abml-preview-editor">
      <textarea
        v-if="miniMode"
        :value="displayMinimal"
        class="abml-preview-textarea"
        readonly
        @paste="pasteMini"
        spellcheck="false"
        :aria-label="isZh ? '最简 AbML 1.3（只读）' : 'Mini AbML 1.3 (read-only)'"
      />
      <textarea
        v-else
        ref="standardEditor"
        v-model="draft"
        class="abml-preview-textarea"
        spellcheck="false"
        :aria-label="isZh ? '编辑 AbML 1.3 代码' : 'Edit AbML 1.3 code'"
      />
    </div>

    <div v-if="isVisible && (hasErrors || evaluated.warnings.length > 0)" class="abml-diagnostics" aria-live="polite">
      <div v-if="hasErrors && lastValidSvg" class="abml-diag-item">{{ isZh ? '当前显示上次有效构型。' : 'Showing the last valid structure.' }}</div>
      <div v-if="evaluated.runtimeError" class="abml-diag-item is-error">
        <strong>{{ isZh ? '错误' : 'Error' }}</strong> {{ evaluated.runtimeError }}
      </div>
      <div
        v-for="(diag, idx) in evaluated.errors"
        :key="'e-' + idx"
        class="abml-diag-item is-error"
      >
        <strong>{{ diag.code }}</strong>: {{ diag.message }}
      </div>
      <div
        v-for="(diag, idx) in evaluated.warnings"
        :key="'w-' + idx"
        class="abml-diag-item is-warn"
      >
        <strong>{{ diag.code }}</strong>: {{ diag.message }}
      </div>
    </div>
  </div>
</template>
