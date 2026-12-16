import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isQuestion, classify, isNoise, looksLikeCodingScreen } from './detect.ts'

test('looksLikeCodingScreen', () => {
  assert.ok(looksLikeCodingScreen('HackerRank | Problem 1'))
  assert.ok(looksLikeCodingScreen('Given an array nums, return the indices.\nExample 1:\nInput: nums = [2,7]\nOutput: [0,1]'))
  assert.ok(!looksLikeCodingScreen('Inbox (3) - Gmail\nMeeting notes for Tuesday'))
})
import { parseAnswer } from './answer.ts'
import { chunkText, topChunks } from './retrieval.ts'
import { parseDebrief } from './debrief.ts'

test('parseDebrief', () => {
  const d = parseDebrief(
    'WHAT WORKED\n- Clear STAR story\n- **Real** numbers\nNEXT STEP\nPractise shorter intros.\nSTOOD OUT\n- The 40% backlog cut'
  )
  assert.deepEqual(d.worked, ['Clear STAR story', 'Real numbers'])
  assert.equal(d.next, 'Practise shorter intros.')
  assert.deepEqual(d.stoodOut, ['The 40% backlog cut'])
  assert.deepEqual(parseDebrief('WHAT WORKED\n- Partial'), { worked: ['Partial'], next: '', stoodOut: [] })
})

test('isQuestion', () => {
  assert.ok(isQuestion('Can you tell me about a time you handled an angry customer?'))
  assert.ok(isQuestion('Okay, so walk me through your experience with Zendesk.'))
  assert.ok(isQuestion('Great thanks. Tell me about yourself.'))
  assert.ok(isQuestion('How would you reverse a linked list'))
  assert.ok(!isQuestion('Yeah that makes sense.'))
  assert.ok(!isQuestion('Okay.'))
  assert.ok(!isQuestion('I worked at the company for two years.'))
})

test('classify', () => {
  assert.equal(classify('Write a function that reverses a linked list'), 'coding')
  assert.equal(classify('How would you design a URL shortener at scale?'), 'system_design')
  assert.equal(classify('Tell me about a time you disagreed with your manager'), 'behavioral')
  assert.equal(classify('Estimate how many piano tuners are in Chicago'), 'case')
  assert.equal(classify('What do you know about our product?'), 'general')
})

test('isNoise', () => {
  assert.ok(isNoise('Thank you.'))
  assert.ok(isNoise('Thanks for watching!'))
  assert.ok(!isNoise('Thank you for joining, let us start.'))
})

test('parseAnswer streaming and complete', () => {
  const partial = parseAnswer('- First point\n- Sec')
  assert.deepEqual(partial.points, ['First point', 'Sec'])
  assert.equal(partial.pointsDone, false)

  const done = parseAnswer('- **Bold** one\n- Two\n---\nFull answer here.\n```python\nprint(1)\n```\nAfter.')
  assert.deepEqual(done.points, ['Bold one', 'Two'])
  assert.equal(done.pointsDone, true)
  assert.deepEqual(done.code, { lang: 'python', code: 'print(1)' })
  assert.equal(done.full, 'Full answer here.\n\nAfter.')

  const openFence = parseAnswer('- Approach: two pointers\n---\n```ts\nconst a = 1')
  assert.deepEqual(openFence.code, { lang: 'ts', code: 'const a = 1' })
})

test('retrieval ranks the relevant chunk first', () => {
  const chunks = [
    ...chunkText('notes', 'I led the Zendesk migration and cut ticket backlog by 40%.'),
    ...chunkText('notes2', 'My favourite food is adobo and I like hiking.'),
  ]
  const top = topChunks('Tell me about the Zendesk migration you led', chunks, 1)
  assert.equal(top[0].source, 'notes')
  assert.deepEqual(topChunks('quantum', chunks), [])
  assert.ok(chunkText('x', 'a'.repeat(3000)).length >= 3)
})
