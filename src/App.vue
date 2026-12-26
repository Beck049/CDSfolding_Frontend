<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import exampleCodonCsv from '../examples/codon-usage.csv?raw'
import { RNAfold } from './api/RNAfold.ts'
import StructurePlot from './components/StructurePlot.vue'
import { readFoldingResult, validateCodonCsv, type FoldingResult, type Topology } from './folding'
import { useTheme } from './theme'

type Field = 'protein' | 'ires' | 'codon' | 'lambda' | 'kappa'
type Source = 'input' | 'default'

const proteinPresets = [
  {
    label: 'A9JR22 (short)',
    value:
      'A9JR22',
  },
  {
    label: 'Q9FX68 (medium)',
    value:
      'Q9FX68',
  },
]
const iresPresets = [
  {
    label: 'vir_ires_00293',
    value: '00293',
  },
  {
    label: 'vir_ires_00036',
    value: '00036',
  },
]

const topology = ref<Topology>('Circular')
const theme = useTheme()
const isCircular = computed(() => topology.value === 'Circular')
const topologies: Topology[] = ['Linear', 'Circular']
const proteinSource = ref<Source>('input')
const iresSource = ref<Source>('input')
const protein = ref('')
const ires = ref('')
const proteinPreset = ref('')
const iresPreset = ref('')
const codonCsv = ref('')
const codonFileName = ref('')
const lambda = ref<number | string>(1)
const kappa = ref<number | string>(0)
const fileInput = useTemplateRef<HTMLInputElement>('codon-file')
const readingFile = ref(false)
const isDragging = ref(false)
const errors = ref<Partial<Record<Field, string>>>({})
const serverError = ref('')
const running = ref(false)
const elapsedSeconds = ref(0)
const elapsedTime = computed(() =>
  [
    Math.floor(elapsedSeconds.value / 3600),
    Math.floor(elapsedSeconds.value / 60) % 60,
    elapsedSeconds.value % 60,
  ]
    .map((part) => String(part).padStart(2, '0'))
    .join(':'),
)
const result = ref<(FoldingResult & { topology: Topology }) | null>(null)
const iresLength = computed(() => ires.value.replaceAll('\n', '').length)
const minPlotHeight = 190
const maxPlotHeight = 1200
const customPlotHeight = ref<number>()
const plotHeight = computed(() => customPlotHeight.value ?? (result.value ? 310 : minPlotHeight))
let plotDrag: { pointerId: number; startY: number; startHeight: number } | undefined

function setPlotHeight(height: number) {
  customPlotHeight.value = Math.min(maxPlotHeight, Math.max(minPlotHeight, height))
}

function startPlotResize(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return
  const handle = event.currentTarget as HTMLElement
  // 即使指標移出拖曳把手或跨過 iframe，也能繼續接收拖曳事件。
  handle.setPointerCapture(event.pointerId)
  plotDrag = {
    pointerId: event.pointerId,
    startY: event.clientY,
    startHeight: plotHeight.value,
  }
}

function resizePlot(event: PointerEvent) {
  if (plotDrag?.pointerId !== event.pointerId) return
  setPlotHeight(plotDrag.startHeight + event.clientY - plotDrag.startY)
}

watch([protein, proteinSource, proteinPreset], () => delete errors.value.protein, { flush: 'sync' })
watch([ires, iresSource, iresPreset, topology], () => delete errors.value.ires, { flush: 'sync' })
watch(lambda, () => delete errors.value.lambda, { flush: 'sync' })
watch([kappa, topology], () => delete errors.value.kappa, { flush: 'sync' })
watch(
  running,
  (isRunning, _, onCleanup) => {
    if (!isRunning) return

    elapsedSeconds.value = 0
    const startedAt = Date.now()
    // 瀏覽器可能降低背景分頁的計時器觸發頻率，因此用實際經過的時間計算秒數。
    const timer = window.setInterval(() => {
      elapsedSeconds.value = Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
    }, 1000)
    onCleanup(() => window.clearInterval(timer))
  },
  { flush: 'sync' },
)

function validateCsv() {
  try {
    const csv = validateCodonCsv(codonCsv.value)
    delete errors.value.codon
    return csv
  } catch (error) {
    errors.value.codon = (error as Error).message
    return undefined
  }
}

function editCsv(event: Event) {
  codonCsv.value = (event.target as HTMLTextAreaElement).value
  codonFileName.value = ''
  delete errors.value.codon
}

function clearCsv() {
  codonCsv.value = ''
  codonFileName.value = ''
  delete errors.value.codon
}

function loadExampleCsv() {
  codonCsv.value = exampleCodonCsv.trim()
  codonFileName.value = ''
  validateCsv()
}

async function loadCsv(file?: File) {
  if (!file || readingFile.value || running.value) return
  try {
    if (!/\.csv$/i.test(file.name)) throw new Error('Choose a .csv file.')
    if (file.size > 64 * 1024) throw new Error('Choose a CSV file smaller than 64 KB.')
    readingFile.value = true
    codonCsv.value = await file.text()
    codonFileName.value = file.name
    validateCsv()
  } catch (error) {
    errors.value.codon = (error as Error).message
  } finally {
    readingFile.value = false
  }
}

function pickCsv(event: Event) {
  const input = event.target as HTMLInputElement
  void loadCsv(input.files?.[0])
  // 清空檔案選擇器，讓重新選取同一個檔案時也會觸發 change 事件。
  input.value = ''
}

function dropCsv(event: DragEvent) {
  isDragging.value = false
  const files = event.dataTransfer?.files
  if (files?.length === 1) void loadCsv(files[0])
  else if (files?.length) errors.value.codon = 'Upload one CSV file at a time.'
}

function leaveCsv(event: DragEvent) {
  const { currentTarget, relatedTarget } = event
  if (currentTarget instanceof HTMLElement && relatedTarget instanceof Node) {
    if (currentTarget.contains(relatedTarget)) return
  }
  isDragging.value = false
}

async function submit() {
  if (running.value || readingFile.value) return
  errors.value = {}
  serverError.value = ''

  const proteinSequence = proteinSource.value === 'input' ? protein.value : proteinPreset.value
  const iresInput = isCircular.value
    ? iresSource.value === 'input'
      ? ires.value
      : iresPreset.value
    : ''
  const [iSeq = '', iStruct = '', extra] = iresInput.split('\n')
  const isIresId = /^[0-9]{5}$/.test(iSeq) && iStruct === '' && extra === undefined


  if (!/^(?:[A-Z]{1,3000}|[A-Z0-9]{6})$/.test(proteinSequence)) {
    errors.value.protein =
      proteinSource.value === 'input'
        ? 'Enter 1–3,000 uppercase English letters or a 6-character alphanumeric protein ID.'
        : 'Select a protein sequence.'
  }

  if (isCircular.value) {
    if (!iresInput && iresSource.value === 'default') {
      errors.value.ires = 'Select an IRES example.'
    } else if (!isIresId) {
      if (!iSeq || !iStruct || extra !== undefined) {
        errors.value.ires = 'Enter exactly two lines, sequence first and structure second.'
      } else if (iSeq.length !== iStruct.length || iSeq.length + iStruct.length > 1201) {
        errors.value.ires = 'Both lines must be equally long, with up to 1,200 characters combined.'
      } else if (!/^[AUTCG]+$/.test(iSeq) || !/^[().[\]]+$/.test(iStruct)) {
        errors.value.ires = 'Use A, U, T, C, G on line 1 and only ( ) . [ ] on line 2.'
      }
    }
  }

  const csv = validateCsv()
  const l = Number(lambda.value)
  const k = isCircular.value ? Number(kappa.value) : 0
  if (lambda.value === '' || !Number.isFinite(l)) errors.value.lambda = 'Enter a finite number.'
  if (isCircular.value && (kappa.value === '' || !Number.isFinite(k))) {
    errors.value.kappa = 'Enter a finite number.'
  }
  if (!csv || Object.keys(errors.value).length) return

  // 記住送出當下的拓撲，避免等待期間切換選項影響結果顯示。
  const requestedTopology = topology.value
  running.value = true
  result.value = null

  try {
    const response = await RNAfold({
      type: requestedTopology,
      p_seq: proteinSequence,
      i_seq: iSeq,
      i_struct: iStruct,
      cai: csv,
      l,
      k,
    })
    result.value = { ...readFoldingResult(response), topology: requestedTopology }
  } catch (error) {
    serverError.value = error instanceof Error ? error.message : 'Folding request failed.'
  } finally {
    running.value = false
  }
}
</script>

<template>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="./">
        <span class="brand-icon" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        CDS<span>folding</span>
      </a>
      <label class="theme-control">
        <select v-model="theme">
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
    </div>
  </header>

  <main class="workspace">
    <div class="page-heading">
      <h1>CDS Folding</h1>
      <p>Configure a linear or circular CDS folding run.</p>
    </div>

    <form class="panel" novalidate @submit.prevent="submit">
      <div class="form-controls">
        <div class="form-section topology-section">
          <h2 id="topology-label">RNA topology</h2>
          <div class="topology-options" role="group" aria-labelledby="topology-label">
            <label
              v-for="option in topologies"
              :key="option"
              class="topology-option"
              :class="{ selected: topology === option }"
            >
              <input v-model="topology" type="radio" name="topology" :value="option" />
              <span class="topology-icon" :class="option.toLowerCase()" aria-hidden="true"></span>
              {{ option }}
            </label>
          </div>
        </div>

        <section class="form-section">
          <div class="field-heading">
            <h2><label for="protein">Protein sequence</label></h2>
            <div class="segmented" role="group" aria-label="Protein sequence source">
              <button
                type="button"
                :aria-pressed="proteinSource === 'input'"
                @click="proteinSource = 'input'"
              >
                Input
              </button>
              <button
                type="button"
                :aria-pressed="proteinSource === 'default'"
                @click="proteinSource = 'default'"
              >
                Default
              </button>
            </div>
          </div>
          <div v-if="proteinSource === 'input'" class="input-wrap">
            <textarea
              id="protein"
              v-model="protein"
              class="sequence-input"
              rows="2"
              maxlength="3000"
              spellcheck="false"
              placeholder="Enter protein sequence"
              :aria-invalid="!!errors.protein"
              :aria-describedby="errors.protein ? 'protein-help protein-error' : 'protein-help'"
            ></textarea>
            <button
              v-if="protein"
              type="button"
              class="clear-button"
              aria-label="Clear protein sequence"
              @click="protein = ''"
            >
              ×
            </button>
          </div>
          <select
            v-else
            id="protein"
            v-model="proteinPreset"
            :aria-invalid="!!errors.protein"
            :aria-describedby="errors.protein ? 'protein-error' : undefined"
          >
            <option disabled value="">Select an example sequence</option>
            <option v-for="preset in proteinPresets" :key="preset.label" :value="preset.value">
              {{ preset.label }}
            </option>
          </select>
          <div v-if="proteinSource === 'input'" class="field-meta">
            <span id="protein-help">Uppercase A–Z</span>
            <span>{{ protein.length.toLocaleString('en-US') }} / 3,000</span>
          </div>
          <p v-if="errors.protein" id="protein-error" class="error" role="alert">
            {{ errors.protein }}
          </p>
        </section>

        <section v-if="isCircular" class="form-section">
          <div class="field-heading">
            <h2><label for="ires">IRES sequence</label></h2>
            <div class="segmented" role="group" aria-label="IRES sequence source">
              <button
                type="button"
                :aria-pressed="iresSource === 'input'"
                @click="iresSource = 'input'"
              >
                Input
              </button>
              <button
                type="button"
                :aria-pressed="iresSource === 'default'"
                @click="iresSource = 'default'"
              >
                Default
              </button>
            </div>
          </div>
          <div v-if="iresSource === 'input'" class="input-wrap">
            <textarea
              id="ires"
              v-model="ires"
              class="sequence-input"
              rows="2"
              maxlength="1201"
              spellcheck="false"
              :placeholder="'Line 1 · RNA sequence\nLine 2 · Dot-bracket structure'"
              :aria-invalid="!!errors.ires"
              :aria-describedby="errors.ires ? 'ires-help ires-error' : 'ires-help'"
            ></textarea>
            <button
              v-if="ires"
              type="button"
              class="clear-button"
              aria-label="Clear IRES sequence"
              @click="ires = ''"
            >
              ×
            </button>
          </div>
          <select
            v-else
            id="ires"
            v-model="iresPreset"
            :aria-invalid="!!errors.ires"
            :aria-describedby="errors.ires ? 'ires-error' : undefined"
          >
            <option disabled value="">Select an example structure</option>
            <option v-for="preset in iresPresets" :key="preset.label" :value="preset.value">
              {{ preset.label }}
            </option>
          </select>
          <div v-if="iresSource === 'input'" class="field-meta">
            <span id="ires-help">Two lines of equal length</span>
            <span>{{ iresLength.toLocaleString('en-US') }} / 1,200</span>
          </div>
          <p v-if="errors.ires" id="ires-error" class="error" role="alert">{{ errors.ires }}</p>
        </section>

        <section class="form-section">
          <div class="field-heading">
            <h2><label for="codon">Codon usage frequency</label></h2>
            <button
              v-if="!codonCsv"
              class="upload-button"
              type="button"
              :disabled="readingFile || running"
              @click="loadExampleCsv"
            >
              Use example CSV
            </button>
          </div>
          <div
            class="csv-box"
            :class="{ dragging: isDragging }"
            @dragover.prevent="isDragging = true"
            @dragleave.prevent="leaveCsv"
            @drop.prevent="dropCsv"
          >
            <div class="input-wrap">
              <textarea
                id="codon"
                class="sequence-input"
                :value="codonCsv"
                :disabled="readingFile"
                rows="2"
                placeholder="Paste CSV data here"
                spellcheck="false"
                :aria-invalid="!!errors.codon"
                :aria-describedby="errors.codon ? 'codon-help codon-error' : 'codon-help'"
                @input="editCsv"
                @blur="codonCsv && validateCsv()"
              ></textarea>
              <button
                v-if="codonCsv"
                type="button"
                class="clear-button"
                aria-label="Clear codon usage CSV"
                :disabled="readingFile"
                @click="clearCsv"
              >
                ×
              </button>
            </div>
            <div class="upload-row">
              <span>{{
                readingFile ? 'Reading CSV…' : codonFileName || 'Drop a .csv file here'
              }}</span>
              <button
                class="upload-button"
                type="button"
                :disabled="readingFile || running"
                @click="fileInput?.click()"
              >
                Upload CSV
              </button>
              <input ref="codon-file" type="file" accept=".csv,text/csv" hidden @change="pickCsv" />
            </div>
          </div>
          <p id="codon-help" class="field-meta">
            Start with <code>#,,</code>, then include all 64 codons as codon, amino acid, and
            frequency. Use <code>*</code> for stop codons.
          </p>
          <p v-if="errors.codon" id="codon-error" class="error" role="alert">{{ errors.codon }}</p>
        </section>

        <section class="form-section objective-section">
          <div class="field-heading"><h2>Objective function</h2></div>
          <div class="formula">
            <span>MFE(R)</span>
            <label class="coefficient"
              ><span aria-hidden="true">−</span><span class="sr-only">Lambda (λ)</span
              ><input
                v-model="lambda"
                type="number"
                step="any"
                :aria-invalid="!!errors.lambda"
                :aria-describedby="errors.lambda ? 'lambda-error' : undefined"
              /><span>× CAI(R)</span></label
            >
            <label v-if="isCircular" class="coefficient"
              ><span aria-hidden="true">+</span><span class="sr-only">Kappa (κ)</span
              ><input
                v-model="kappa"
                type="number"
                step="any"
                :aria-invalid="!!errors.kappa"
                :aria-describedby="errors.kappa ? 'kappa-error' : undefined"
              /><span>× CT(R)</span></label
            >
          </div>
          <p class="field-meta">
            {{ isCircular ? 'CAI coefficient λ · CT coefficient κ' : 'CAI coefficient λ' }}
          </p>
          <p v-if="errors.lambda" id="lambda-error" class="error" role="alert">
            λ · {{ errors.lambda }}
          </p>
          <p v-if="isCircular && errors.kappa" id="kappa-error" class="error" role="alert">
            κ · {{ errors.kappa }}
          </p>
        </section>
      </div>

      <div class="form-footer">
        <p v-if="serverError" class="error" role="alert">{{ serverError }}</p>
        <p v-else-if="Object.keys(errors).length" class="error" role="status">
          Check the highlighted fields.
        </p>
        <button type="submit" class="submit-button" :disabled="running || readingFile">
          {{ running ? 'Folding…' : 'Run folding' }} <span aria-hidden="true">→</span>
        </button>
      </div>
    </form>

    <section class="panel results" aria-labelledby="results-heading">
      <h2 id="results-heading">Folding results</h2>
      <p class="sr-only" role="status">
        {{ running ? 'Waiting for folding results.' : result ? 'Folding results are ready.' : '' }}
      </p>
      <dl :aria-busy="running">
        <div>
          <dt>CDS</dt>
          <dd>{{ result?.cds ?? '—' }}</dd>
        </div>
        <div>
          <dt>Structure</dt>
          <dd>{{ result?.structure ?? '—' }}</dd>
        </div>
        <div>
          <dt>MFE</dt>
          <dd>{{ result?.mfe ?? '—' }}</dd>
        </div>
        <div>
          <dt>CAI</dt>
          <dd>{{ result?.cai ?? '—' }}</dd>
        </div>
        <div v-if="result?.topology === 'Circular'">
          <dt>Cross-Talk Count</dt>
          <dd>{{ result.crossTalkCount ?? '—' }}</dd>
        </div>
      </dl>
      <h3>Structure Image</h3>
      <div id="structure-image" class="plot-area" :style="{ height: `${plotHeight}px` }">
        <StructurePlot
          v-if="result"
          :sequence="result.cds"
          :structure="result.structure"
          :topology="result.topology"
          :theme="theme"
        />
        <div v-else-if="running" class="folding-wait">
          <span class="folding-spinner" aria-hidden="true"></span>
          <p class="folding-wait-title">Waiting for folding results…</p>
          <p>Elapsed <span class="folding-elapsed">{{ elapsedTime }}</span></p>
          <p>Folding can take up to 2 hours. Keep this tab open.</p>
        </div>
        <p v-else-if="serverError">Folding failed. Check the error above.</p>
        <p v-else>Run folding to view the structure.</p>
      </div>
      <div
        class="plot-resize-handle"
        role="separator"
        tabindex="0"
        aria-label="Resize structure image"
        aria-orientation="horizontal"
        aria-controls="structure-image"
        :aria-valuemin="minPlotHeight"
        :aria-valuemax="maxPlotHeight"
        :aria-valuenow="plotHeight"
        @pointerdown="startPlotResize"
        @pointermove="resizePlot"
        @lostpointercapture="plotDrag = undefined"
        @keydown.up.prevent="setPlotHeight(plotHeight - 20)"
        @keydown.down.prevent="setPlotHeight(plotHeight + 20)"
        @keydown.home.prevent="setPlotHeight(minPlotHeight)"
        @keydown.end.prevent="setPlotHeight(maxPlotHeight)"
      ></div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="footer-inner">
      <div class="footer-lab">
        <h2>清大 ABLAB</h2>
      </div>
      <div class="footer-credits">
        <p>Contributor · <a href="https://github.com/Beck049">Beck Hsiao</a></p>
        <p>Contact emailr · <a href="mailto:beckxiao2001323@gmail.com">beckxiao2001323@gmail.com</a></p>
      </div>
    </div>
  </footer>
</template>
