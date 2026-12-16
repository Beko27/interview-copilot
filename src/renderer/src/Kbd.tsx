import { isMac } from './api'

/** Key caps for a global shortcut, e.g. [Ctrl][⇧][1]. Without k: the modifiers alone. */
export function Kbd({ k }: { k?: string }) {
  return (
    <span className="kbd-group">
      <kbd>{isMac ? '⌘' : 'Ctrl'}</kbd>
      <kbd>⇧</kbd>
      {k && <kbd>{k}</kbd>}
    </span>
  )
}
