import type { FoldRequest, FoldResponse } from '../folding'

// API 基底網址可以包含路徑前綴，例如 /api。
const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim()

export async function RNAfold(data: FoldRequest): Promise<FoldResponse> {
  if (!apiUrl) {
    throw new Error('Set VITE_API_URL to connect a folding API.')
  }

  const endpoint = `${apiUrl.replace(/\/+$/, '')}/fold`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })

  if (!response.ok) throw new Error(`API Error: ${response.status}`)
  return response.json()
}
