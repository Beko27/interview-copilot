export type Status = 'idle' | 'listening' | 'thinking' | 'answering'
export type Shape = 'concise' | 'bulleted' | 'star' | 'code'
export type Length = 'brief' | 'standard' | 'detailed'
export type QType = 'behavioral' | 'coding' | 'system_design' | 'case' | 'general'
export type Speaker = 'interviewer' | 'me'

export const SHAPES: Shape[] = ['concise', 'bulleted', 'star', 'code']
export const LENGTHS: Length[] = ['brief', 'standard', 'detailed']

export interface Turn {
  speaker: Speaker
  text: string
  t: number
}

export interface Material {
  name: string
  text: string
}

export interface Goal {
  id: string
  name: string
  company: string
  role: string
  resumeName: string
  resume: string
  jd: string
  materials: Material[]
}

export interface Settings {
  activeGoalId: string | null
  shape: Shape
  length: Length
  autoAnswer: boolean
  /** On a spoken coding question, OCR the screen and include the problem text. */
  autoCapture: boolean
  /** Whisper language code, or "auto". */
  language: string
  /** Answer language; "match" answers in the interviewer's language. */
  answerLanguage: string
  whisperModel: string
  claudeModel: string
  /** Optional override for the claude executable path. */
  claudePath: string
  /** Serve the read-only phone panel on the local network. */
  companion: boolean
  /** Secret in the phone link; regenerate to lock out old devices. */
  companionToken: string
  /** The built-in stealth test has passed on this machine (for the Get started checklist). */
  stealthPassed: boolean
  /** Overlay and code sidebar opacity when the mouse is not over them, 0.4 to 1. */
  overlayOpacity: number
}

export interface Answer {
  id: number
  question: string
  qtype: QType
  shape: Shape
  text: string
  done: boolean
  error?: string
  /** When the answer started; places it in the transcript in History. */
  t?: number
}

export interface OverlayState {
  status: Status
  listening: boolean
  question: string
  transcript: Turn[]
  answer: Answer | null
  shape: Shape
  goalName: string
  /** One-line inline status (setup problems, model loading). */
  notice: string
  noticeLevel: 'info' | 'error'
  /** Resting opacity; the overlay is solid while hovered. */
  opacity: number
}
