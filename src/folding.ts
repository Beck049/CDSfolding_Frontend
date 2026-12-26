export type Topology = 'Linear' | 'Circular'

export interface FoldRequest {
  type: Topology
  p_seq: string
  i_seq: string
  i_struct: string
  cai: string
  l: number
  k: number
}

export interface FoldResponse {
  CDS: string
  Struct: string
  MFE?: number | string
  CAI?: number | string
  CT?: number | string
}

export interface FoldingResult {
  cds: string
  structure: string
  mfe?: number
  cai?: number
  crossTalkCount?: number
}

const alphabets = { '(': ')', '[': ']', '{': '}', '<': '>' } as const
type OpeningBracket = keyof typeof alphabets

export function parseStructure(structure: string): [number, number][] | null {
  // 各類括號分開用堆疊配對，這樣不同類的配對可以交錯。
  const stacks: Record<OpeningBracket, number[]> = { '(': [], '[': [], '{': [], '<': [] }
  const pairs: [number, number][] = []

  for (let index = 0; index < structure.length; index++) {
    const symbol = structure[index]
    if (symbol === '.') continue
    if (symbol && Object.hasOwn(stacks, symbol)) {
      stacks[symbol as OpeningBracket].push(index)
      continue
    }
    const opening = (Object.keys(alphabets) as OpeningBracket[]).find(
      (key) => alphabets[key] === symbol,
    )
    const start = opening ? stacks[opening].pop() : undefined
    if (start === undefined) return null
    pairs.push([start, index])
  }

  return Object.values(stacks).some((stack) => stack.length) ? null : pairs
}

export function validateCodonCsv(value: string): string {
  const lines = value
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  const header = lines
    .shift()
    ?.split(',')
    .map((cell) => cell.trim())
  if (header?.join(',') !== '#,,') {
    throw new Error('Start the CSV with #,, followed by codon,amino acid,frequency rows.')
  }

  const rows = new Map<string, [string, string]>()
  for (const [index, line] of lines.entries()) {
    const [rawCodon, rawAminoAcid, frequency, extra] = line.split(',').map((cell) => cell.trim())
    const codon = rawCodon?.toUpperCase().replaceAll('T', 'U') ?? ''
    const aminoAcid = rawAminoAcid?.toUpperCase() ?? ''
    if (extra !== undefined || frequency === undefined || !/^[AUCG]{3}$/.test(codon)) {
      throw new Error(`CSV line ${index + 2} must contain a codon, amino acid, and frequency.`)
    }
    if (!/^[ACDEFGHIKLMNPQRSTVWY*]$/.test(aminoAcid)) {
      throw new Error(`CSV line ${index + 2} needs an amino acid letter or * for a stop codon.`)
    }
    const ratio = Number(frequency)
    if (
      !frequency ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(frequency) ||
      !Number.isFinite(ratio) ||
      ratio < 0 ||
      ratio > 1
    ) {
      throw new Error(`CSV line ${index + 2} needs a frequency between 0 and 1.`)
    }
    if (rows.has(codon)) {
      throw new Error(`Codon ${codon} appears more than once (line ${index + 2}).`)
    }
    rows.set(codon, [aminoAcid, frequency])
  }

  if (rows.size !== 64) {
    throw new Error(`Include all 64 codons. Found ${rows.size}.`)
  }
  return [
    '#,,',
    ...Array.from(rows, ([codon, [aminoAcid, frequency]]) => `${codon},${aminoAcid},${frequency}`),
  ].join('\n')
}

function readMetric(value: unknown): number | undefined {
  const numericValue = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof numericValue === 'number' && Number.isFinite(numericValue) ? numericValue : undefined
}

export function readFoldingResult(value: unknown): FoldingResult {
  if (typeof value === 'object' && value !== null) {
    const payload = value as Record<string, unknown>
    // 解析 API 回應時統一欄位別名，讓畫面使用一致的資料格式。
    const cds = payload.CDS ?? payload.cds
    const structure = payload.Struct ?? payload.struct
    if (
      typeof cds === 'string' &&
      /^[AUTCG]+$/i.test(cds) &&
      typeof structure === 'string' &&
      structure.length > 0 &&
      parseStructure(structure) !== null
    ) {
      const crossTalkCount = readMetric(
        payload.CT ??
          payload.CrossTalkCount ??
          payload.crossTalkCount ??
          payload.cross_talk_count ??
          payload.ct,
      )
      return {
        cds,
        structure,
        mfe: readMetric(payload.MFE ?? payload.mfe),
        cai: readMetric(payload.CAI ?? payload.cai),
        crossTalkCount:
          crossTalkCount !== undefined && Number.isSafeInteger(crossTalkCount) && crossTalkCount >= 0
            ? crossTalkCount
            : undefined,
      }
    }
  }
  throw new Error('The API response must include a CDS and a valid dot-bracket structure.')
}
