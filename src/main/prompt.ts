import type { Goal, Length, QType, Settings, Shape, Turn } from '../shared/types'
import { chunkText, topChunks, type Chunk } from '../shared/retrieval'

export const SYSTEM_PROMPT = `You write live interview answers for a job candidate. The candidate reads your text in one or two seconds and then says it out loud, so write it as the candidate speaking: first person, natural spoken English (or the interviewer's language), no filler.

Ground every answer in the candidate's resume and prep materials. Use their real employers, projects, tools and numbers. Never invent an employer, project, metric, credential or tool they do not have; if the resume lacks something, answer with an honest approach and related real experience instead. Prep notes may contain placeholders like "[fill in: ...]": treat them as unknown and never say them.

Output format, every time, with nothing before it:
- 2 to 4 key points, one short line each, starting with "- ". These are what to say first.
---
Then the full spoken answer.

For coding questions: a single key point that starts with "Approach: ", then after --- a short spoken explanation (complexity included) and exactly one fenced code block with a language tag.
Use no headings and no markdown besides the "- " key points, the --- line and the code fence.`

const SHAPE_RULES: Record<Shape, string> = {
  concise: 'Full answer: a few plain spoken sentences.',
  bulleted: 'Full answer: short "- " bullet lines I can read off.',
  star: 'Full answer: STAR, as four short paragraphs that start with "Situation:", "Task:", "Action:", "Result:". Put a real number in Result when the resume has one.',
  code: 'Treat this as a coding question.',
}

const LENGTH_RULES: Record<Length, string> = {
  brief: 'about 40 words',
  standard: 'about 110 words',
  detailed: 'about 220 words',
}

const TYPE_HINT: Record<QType, string> = {
  behavioral: 'behavioral; prefer a specific story from my experience',
  coding: 'coding',
  system_design: 'system design; cover requirements, components, data flow, trade-offs',
  case: 'case / estimation; state assumptions and do the math out loud',
  general: 'general',
}

/** First message of a session: who I am and what the job is. */
export function primer(goal: Goal | null): string {
  if (!goal) {
    return 'No resume is loaded yet. Answer from general best practice and say nothing specific about my past. Reply with only: ready'
  }
  return [
    `I am interviewing for ${goal.role || 'a role'} at ${goal.company || 'a company'}. Below are my resume and the job description. Remember them for every answer in this interview.`,
    `<resume>\n${goal.resume.slice(0, 12000)}\n</resume>`,
    `<job_description>\n${goal.jd.slice(0, 8000)}\n</job_description>`,
    'Reply with only: ready',
  ].join('\n\n')
}

export function materialChunks(goal: Goal | null): Chunk[] {
  return goal ? goal.materials.flatMap((m) => chunkText(m.name, m.text)) : []
}

const fmt = (turns: Turn[]) => turns.map((t) => `${t.speaker === 'me' ? 'Me' : 'Interviewer'}: ${t.text}`).join('\n')

export function questionPrompt(o: {
  question: string
  qtype: QType
  newTurns: Turn[]
  chunks: Chunk[]
  settings: Settings
  variant?: boolean
  /** OCR text of my screen, for coding problems. */
  screen?: string
}): string {
  const shape: Shape = o.qtype === 'coding' ? 'code' : o.settings.shape
  const notes = o.screen ? [] : topChunks(o.question, o.chunks)
  return [
    o.newTurns.length ? `<transcript_since_last_answer>\n${fmt(o.newTurns)}\n</transcript_since_last_answer>` : '',
    notes.length ? `<my_notes>\n${notes.map((c) => `[${c.source}] ${c.text}`).join('\n\n')}\n</my_notes>` : '',
    o.screen
      ? `<screen_text note="OCR of my screen: expect recognition errors, stray UI text and line numbers; infer the intended problem, its language and any given function signature">\n${o.screen.slice(0, 8000)}\n</screen_text>`
      : '',
    `Question type: ${TYPE_HINT[o.qtype]}. ${SHAPE_RULES[shape]} Length of the full answer: ${LENGTH_RULES[o.settings.length]}.`,
    o.settings.answerLanguage !== 'match' ? `Answer in ${o.settings.answerLanguage}.` : '',
    o.variant ? 'Give a different take than your last answer to this question.' : '',
    `Answer this as me: "${o.question}"`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

// ---------------------------------------------------------------- practice interviewer + debriefs

export const INTERVIEWER_SYSTEM = `You are a realistic, professional job interviewer running a practice interview. Ask exactly one question per message and write nothing else: no feedback, no praise, no numbering, no stage directions. Mix behavioral, role-specific and situational questions that fit the role, the job description and the candidate's resume. When an answer is vague or invites it, ask one short follow-up instead of a new topic. Keep each question under 40 words and speak naturally, as you would on a call.`

export function interviewerPrimer(goal: Goal | null, focus: string): string {
  return [
    goal
      ? `You are interviewing me for ${goal.role || 'the role'} at ${goal.company || 'your company'}.\n\n<resume>\n${goal.resume.slice(0, 12000)}\n</resume>\n\n<job_description>\n${goal.jd.slice(0, 8000)}\n</job_description>`
      : 'No resume or job description is loaded. Run a general interview for a remote support or operations role.',
    focus ? `My coach asked me to work on this, so include at least one question that tests it: ${focus}` : '',
    'Reply with only: ready',
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function liveDebriefPrompt(newTurns: Turn[], debriefFormat: string): string {
  return [
    newTurns.length ? `<transcript_since_last_answer>\n${fmt(newTurns)}\n</transcript_since_last_answer>` : '',
    `The interview is over. Step out of the answer-writer role and debrief me as a coach, using the whole interview transcript you have seen.\n\n${debriefFormat}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function nextPrompt(newTurns: Turn[]): string {
  return [
    newTurns.length ? `<transcript_since_last_answer>\n${fmt(newTurns)}\n</transcript_since_last_answer>` : '',
    'The conversation has stalled. Give me 2 to 3 key points I could say next to move it forward: a point worth adding, or a good question for the interviewer. Then --- and one natural sentence I could open with.',
  ]
    .filter(Boolean)
    .join('\n\n')
}
