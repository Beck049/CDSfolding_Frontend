import { ref, watch } from 'vue'

export type ThemeMode = 'system' | 'light' | 'dark'

const storageKey = 'mrna-folding-theme'

function savedTheme(): ThemeMode {
  try {
    const value = window.localStorage.getItem(storageKey)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

export function useTheme() {
  const theme = ref<ThemeMode>(savedTheme())
  // 選擇系統主題時，由 CSS 的 prefers-color-scheme 套用淺色或深色外觀。
  document.documentElement.dataset.theme = theme.value

  watch(theme, (value) => {
    document.documentElement.dataset.theme = value
    try {
      window.localStorage.setItem(storageKey, value)
    } catch {
      // 瀏覽器儲存空間無法使用時，主題仍會套用到目前頁面。
    }
  })

  return theme
}
