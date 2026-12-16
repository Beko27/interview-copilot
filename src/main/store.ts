import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type { Answer, Goal, Settings, Turn } from '../shared/types'

const dir = () => app.getPath('userData')
const dataFile = () => join(dir(), 'data.json')
export const sessionsDir = () => join(dir(), 'sessions')

export const DEFAULT_SETTINGS: Settings = {
  activeGoalId: null,
  shape: 'concise',
  length: 'standard',
  autoAnswer: true,
  autoCapture: true,
  language: 'auto',
  answerLanguage: 'match',
  whisperModel: 'large-v3-turbo',
  claudeModel: 'sonnet',
  claudePath: '',
  companion: false,
  companionToken: '',
  stealthPassed: false,
  overlayOpacity: 0.7,
}

interface Data {
  settings: Settings
  goals: Goal[]
}

let data: Data | null = null

export const newToken = () => randomBytes(18).toString('base64url')

export function load(): Data {
  if (data) return data
  let raw: Partial<Data> = {}
  if (existsSync(dataFile())) {
    try {
      raw = JSON.parse(readFileSync(dataFile(), 'utf8').replace(/^﻿/, '')) // editors may add a BOM
    } catch {
      // Unreadable: keep a copy so the next save cannot destroy the user's goals.
      renameSync(dataFile(), `${dataFile()}.unreadable-${Date.now()}`)
    }
  }
  data = { settings: { ...DEFAULT_SETTINGS, ...raw.settings }, goals: raw.goals ?? [] }
  if (!data.settings.companionToken) data.settings.companionToken = newToken()
  return data
}

function save() {
  // Write-then-rename so a crash mid-write never truncates the user's goals.
  const tmp = dataFile() + '.tmp'
  writeFileSync(tmp, JSON.stringify(data, null, 2))
  renameSync(tmp, dataFile())
}

export const getSettings = () => load().settings
export const getGoals = () => load().goals
export const activeGoal = () => load().goals.find((g) => g.id === load().settings.activeGoalId) ?? null

export function setSettings(patch: Partial<Settings>) {
  Object.assign(load().settings, patch)
  save()
  return load().settings
}

export function saveGoal(goal: Goal) {
  const goals = load().goals
  const i = goals.findIndex((g) => g.id === goal.id)
  if (i >= 0) goals[i] = goal
  else goals.push(goal)
  if (!load().settings.activeGoalId) load().settings.activeGoalId = goal.id
  save()
  return goals
}

export function deleteGoal(id: string) {
  const d = load()
  d.goals = d.goals.filter((g) => g.id !== id)
  if (d.settings.activeGoalId === id) d.settings.activeGoalId = d.goals[0]?.id ?? null
  save()
  return d.goals
}

export interface SessionRecord {
  id: string
  kind: 'live' | 'practice'
  startedAt: number
  goalName: string
  turns: Turn[]
  answers: Answer[]
  /** Raw debrief text (see shared/debrief.ts). */
  debrief?: string
}

export function saveSession(s: SessionRecord) {
  if (!existsSync(sessionsDir())) mkdirSync(sessionsDir(), { recursive: true })
  writeFileSync(join(sessionsDir(), `${s.id}.json`), JSON.stringify(s, null, 2))
}

// Ids come from the renderer; only plain file-name characters may reach the file system.
const sessionFile = (id: string) => {
  if (!/^[\w.-]+$/.test(id)) throw new Error('bad session id')
  return join(sessionsDir(), `${id}.json`)
}

export function getSession(id: string): SessionRecord | null {
  try {
    return { kind: 'live', ...JSON.parse(readFileSync(sessionFile(id), 'utf8')) }
  } catch {
    return null
  }
}

export function deleteSession(id: string) {
  rmSync(sessionFile(id), { force: true })
}

/** All saved sessions, newest first. */
export function readSessions(): SessionRecord[] {
  if (!existsSync(sessionsDir())) return []
  const out: SessionRecord[] = []
  for (const f of readdirSync(sessionsDir()).filter((f) => f.endsWith('.json'))) {
    try {
      out.push({ kind: 'live', ...JSON.parse(readFileSync(join(sessionsDir(), f), 'utf8')) })
    } catch {
      // skip a corrupt file rather than hide every session
    }
  }
  return out.sort((a, b) => b.startedAt - a.startedAt)
}
