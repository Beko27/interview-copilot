import type { Api } from '../../preload'

declare global {
  interface Window {
    api: Api
    __startCapture?: () => Promise<{ ok: boolean; error?: string }>
    __stopCapture?: () => void
  }
}

export const api = window.api
export const isMac = navigator.userAgent.includes('Mac')
export const mod = isMac ? '⌘⇧' : 'Ctrl⇧'
