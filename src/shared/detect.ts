// Question detection and type classification. Plain heuristics: no extra model call, so no added latency.

const LEAD_IN = /^(okay|ok|so|alright|all right|great|cool|and|now|um+|uh+|right|well|perfect|thanks|thank you)[,.!\s]+/i

const QUESTION_START =
  /^(what|why|how|when|where|who|which|can you|could you|would you|will you|do you|did you|does|is there|are you|have you|has|tell me|walk me|take me|describe|explain|give me|talk (me )?(about|through)|share|design|implement|write|imagine|suppose|let'?s say|say you|if you (had|were|could)|in your (opinion|experience))\b/i

/** True when an interviewer utterance contains a question or a prompt to answer. */
export function isQuestion(text: string): boolean {
  const t = text.trim()
  if (t.split(/\s+/).length < 4) return false
  const sentences = t.split(/(?<=[.?!])\s+/)
  return sentences.some((raw) => {
    let s = raw.trim()
    while (LEAD_IN.test(s)) s = s.replace(LEAD_IN, '')
    return /\?$/.test(s) || QUESTION_START.test(s)
  })
}

const CODING =
  /\b(write (a|an|the|some)? ?(function|code|program|query|method|class|script)|implement|algorithm|time complexity|space complexity|big[- ]?o|array|linked list|binary (tree|search)|hash ?map|dictionary|leetcode|recursion|recursive|dynamic programming|two pointers|sliding window|sql query|regex|palindrome|anagram|fibonacci|sort (an|the|a)|code (this|it|that))\b/i
const SYSTEM_DESIGN =
  /\b(design (a|an|the)|system design|architecture|architect|scale|scalab|high availability|throughput|latency|load balanc|microservices?|sharding|caching layer|rate limit)\w*/i
const BEHAVIORAL =
  /\b(tell me about (a time|yourself|your)|describe a (time|situation)|give me an example|example of a time|conflict|disagree|challenge|failure|mistake|proud|strength|weakness|why (do you want|should we|are you leaving|this (role|company))|walk me through your (resume|background|experience)|difficult (customer|person|situation)|handled|pressure|deadline)\b/i
const CASE =
  /\b(estimate|how many .* (are there|in)|market size|case|profitab|revenue (drop|declin)|how would you price|guesstimate)\w*/i

export type DetectedType = 'behavioral' | 'coding' | 'system_design' | 'case' | 'general'

export function classify(text: string): DetectedType {
  if (CODING.test(text)) return 'coding'
  if (SYSTEM_DESIGN.test(text)) return 'system_design'
  if (BEHAVIORAL.test(text)) return 'behavioral'
  if (CASE.test(text)) return 'case'
  return 'general'
}

const PLATFORM = /\b(hackerrank|coderpad|codesignal|leetcode|codility|hackerearth|codewars|replit)\b/i
const PROBLEM_WORDS = ['example', 'input', 'output', 'constraints', 'return', 'function', 'given']

/** True when OCR text looks like a coding problem or a coding platform. */
export function looksLikeCodingScreen(text: string): boolean {
  if (PLATFORM.test(text)) return true
  const t = text.toLowerCase()
  return PROBLEM_WORDS.filter((w) => t.includes(w)).length >= 3
}

// Whisper hallucinates these on near-silence; drop them.
const HALLUCINATIONS =
  /^(thank you\.?|thanks( for watching)?[.!]?|you\.?|bye\.?|\.+|subtitles by .*|please subscribe.*)$/i

export function isNoise(text: string): boolean {
  const t = text.trim()
  return t.length < 2 || HALLUCINATIONS.test(t)
}
