// Practice interview: a second warm Claude session plays the interviewer; my mic answers are transcribed
// locally; at the end the same session writes a debrief, which is saved and steers the next practice.
import { DEBRIEF_FORMAT, parseDebrief, type Debrief } from '../shared/debrief'
import type { Goal } from '../shared/types'
import type { ClaudeSession } from './claude'
import { INTERVIEWER_SYSTEM, interviewerPrimer } from './prompt'
import * as store from './store'

export type PracticePhase = 'idle' | 'asking' | 'answering' | 'debriefing' | 'done'

export interface PracticeState {
  active: boolean
  phase: PracticePhase
  qn: number
  question: string
  answer: string[]
  debrief: Debrief | null
  focus: string
  goalName: string
  error: string
}

const initial = (): PracticeState => ({
  active: false,
  phase: 'idle',
  qn: 0,
  question: '',
  answer: [],
  debrief: null,
  focus: '',
  goalName: '',
  error: '',
})

export class Practice {
  state = initial()
  private session: ClaudeSession | null = null
  private rec: store.SessionRecord | null = null

  constructor(
    private deps: {
      makeSession: (system: string, primer: string, onFatal: (msg: string) => void) => ClaudeSession | null
      push: (s: PracticeState) => void
    }
  ) {}

  private push() {
    this.deps.push(this.state)
  }

  private save() {
    if (this.rec && this.rec.turns.length) store.saveSession(this.rec)
  }

  /** The "next step" from the newest saved debrief, to steer this practice. */
  static lastFocus(): string {
    const s = store.readSessions().find((r) => r.debrief)
    return s ? parseDebrief(s.debrief!).next : ''
  }

  start(goal: Goal | null) {
    this.stop()
    const focus = Practice.lastFocus()
    this.state = { ...initial(), active: true, focus, goalName: goal?.name ?? '' }
    this.session = this.deps.makeSession(INTERVIEWER_SYSTEM, interviewerPrimer(goal, focus), (msg) => {
      this.state.error = msg
      this.push()
    })
    if (!this.session) {
      this.state = { ...initial(), error: 'Claude Code not found. See Settings → Claude Code.' }
      return this.push()
    }
    this.rec = {
      id: 'practice-' + new Date().toISOString().replace(/[:.]/g, '-'),
      kind: 'practice',
      startedAt: Date.now(),
      goalName: goal?.name ?? '',
      turns: [],
      answers: [],
    }
    this.ask('Start the interview: greet me in one short sentence, then ask your first question.')
  }

  private ask(text: string) {
    const s = this.state
    s.qn++
    s.question = ''
    s.answer = []
    s.phase = 'asking'
    s.error = ''
    this.push()
    this.session!.ask(text, {
      onDelta: (t) => {
        s.question += t
        this.push()
      },
      onDone: () => {
        this.rec?.turns.push({ speaker: 'interviewer', text: s.question.trim(), t: Date.now() })
        s.phase = 'answering'
        this.save()
        this.push()
      },
      onError: (m) => {
        s.error = m
        s.phase = 'answering'
        this.push()
      },
    })
  }

  onMyText(text: string) {
    if (!this.state.active || (this.state.phase !== 'answering' && this.state.phase !== 'asking')) return
    this.state.answer.push(text)
    this.rec?.turns.push({ speaker: 'me', text, t: Date.now() })
    this.push()
  }

  next() {
    if (!this.session || this.state.phase !== 'answering') return
    const ans = this.state.answer.join(' ').trim() || '(I did not answer.)'
    this.ask(`My answer: "${ans}"\n\nAsk the next question.`)
  }

  end() {
    if (!this.session || this.state.phase === 'debriefing') return
    const s = this.state
    const ans = s.answer.join(' ').trim()
    s.phase = 'debriefing'
    s.debrief = null
    this.push()
    let text = ''
    this.session.ask(
      `${ans ? `My answer: "${ans}"\n\n` : ''}The practice interview is over. Step out of the interviewer role and debrief me as a coach, based only on my answers in this interview.\n\n${DEBRIEF_FORMAT}`,
      {
        onDelta: (t) => {
          text += t
          s.debrief = parseDebrief(text)
          this.push()
        },
        onDone: () => {
          if (this.rec) this.rec.debrief = text
          this.save()
          this.rec = null // finished: nothing left to save on close
          s.phase = 'done'
          s.active = false
          this.session?.stop()
          this.session = null
          this.push()
        },
        onError: (m) => {
          s.error = m
          s.phase = 'done'
          s.active = false
          this.push()
        },
      }
    )
  }

  stop() {
    this.session?.stop()
    this.session = null
    this.save()
    this.state.active = false
  }
}
