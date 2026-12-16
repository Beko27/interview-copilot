// One list for every place that shows or registers a global shortcut. All use Ctrl+Shift (Cmd+Shift on macOS).
export type HotkeyId = 'listen' | 'answer' | 'solve' | 'region' | 'next' | 'shape' | 'hide' | 'keys'

export interface Hotkey {
  id: HotkeyId
  /** Electron accelerator key after CommandOrControl+Shift+ */
  key: string
  /** What the key cap shows. */
  cap: string
  short: string
  desc: string
  /** Shown in the overlay footer. */
  top?: boolean
}

export const HOTKEYS: Hotkey[] = [
  { id: 'listen', key: '1', cap: '1', short: 'listen', desc: 'Start / stop listening', top: true },
  { id: 'answer', key: 'Enter', cap: '↵', short: 'answer', desc: 'Answer the last question now', top: true },
  { id: 'solve', key: '2', cap: '2', short: 'solve', desc: 'Solve the coding problem on screen', top: true },
  { id: 'region', key: '3', cap: '3', short: 'region', desc: 'Solve a selected region of the screen' },
  { id: 'next', key: 'N', cap: 'N', short: 'next', desc: 'What to say next' },
  { id: 'shape', key: 'S', cap: 'S', short: 'shape', desc: 'Cycle answer shape' },
  { id: 'hide', key: 'H', cap: 'H', short: 'hide', desc: 'Hide / show overlay (panic)', top: true },
  { id: 'keys', key: '/', cap: '/', short: 'keys', desc: 'Show / hide this shortcut list' },
]

export const accel = (id: HotkeyId) => `CommandOrControl+Shift+${HOTKEYS.find((h) => h.id === id)!.key}`
