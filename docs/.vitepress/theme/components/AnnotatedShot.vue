<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'

export interface CalloutPin {
  n: number
  x: number
  y: number
  label: string
}

const props = withDefaults(
  defineProps<{
    src: string
    alt: string
    caption?: string
    pins?: CalloutPin[]
  }>(),
  {
    caption: '',
    pins: () => [],
  },
)

const resolvedSrc = computed(() => withBase(props.src))
</script>

<template>
  <figure class="annotated-shot">
    <div class="annotated-frame">
      <img :src="resolvedSrc" :alt="alt" loading="lazy" decoding="async" />
      <span
        v-for="pin in pins"
        :key="pin.n"
        class="annotated-pin"
        :style="{ left: pin.x + '%', top: pin.y + '%' }"
        :title="pin.label"
        aria-hidden="true"
      >
        {{ pin.n }}
      </span>
    </div>
    <figcaption v-if="caption || pins.length" class="annotated-caption">
      <p v-if="caption" class="annotated-title">{{ caption }}</p>
      <ol v-if="pins.length" class="annotated-legend">
        <li v-for="pin in pins" :key="pin.n">
          <span class="annotated-legend-num">{{ pin.n }}</span>
          <span>{{ pin.label }}</span>
        </li>
      </ol>
    </figcaption>
  </figure>
</template>
