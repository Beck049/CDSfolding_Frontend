<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import type { Topology } from '../folding'
import type { ThemeMode } from '../theme'

type FornaFrame = Window & {
  renderStructure?: (sequence: string, structure: string, circular: boolean) => void
}

const props = defineProps<{
  sequence: string
  structure: string
  topology: Topology
  theme: ThemeMode
}>()
const frame = useTemplateRef<HTMLIFrameElement>('plot')
const frameUrl = `${import.meta.env.BASE_URL}fornac/index.html`
const loaded = ref(false)
const error = ref('')
const sequenceMatches = computed(() => props.sequence.length === props.structure.length)

function draw() {
  error.value = ''
  try {
    const render = (frame.value?.contentWindow as FornaFrame | null)?.renderStructure
    if (!render) throw new Error('The structure viewer did not load.')

    // 結構可能涵蓋 CDS 以外的區段。長度不同時，統一用 N 標記未知鹼基。
    const sequence = sequenceMatches.value
      ? props.sequence.toUpperCase()
      : 'N'.repeat(props.structure.length)
    render(sequence, props.structure, props.topology === 'Circular')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function applyTheme() {
  const root = frame.value?.contentDocument?.documentElement
  if (root) root.dataset.theme = props.theme
}

function onLoad() {
  // iframe 載入時會註冊繪圖函式。主題也需要套用到 iframe 裡的文件。
  applyTheme()
  loaded.value = true
  draw()
}

watch(() => props.theme, applyTheme)

watch(
  () => [props.sequence, props.structure, props.topology],
  () => {
    if (loaded.value) draw()
  },
)
</script>

<template>
  <iframe
    ref="plot"
    class="structure-plot"
    :src="frameUrl"
    :title="`${topology} RNA secondary structure`"
    :hidden="!!error"
    @load="onLoad"
  ></iframe>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <p v-else-if="loaded && !sequenceMatches" class="field-meta">
    CDS and structure lengths differ. N marks an unknown base.
  </p>
</template>
