import { db } from './db'
import { useLive } from './live'

export interface Settings {
  theme: 'dark' | 'light'
  dailyGoal: number
  /** ISO date. JA 2027 isn't announced yet, so this is a guess he can edit. */
  examDate: string
  examName: string
  githubRepo: string
  githubToken: string
  geminiKey: string
  geminiModel: string
  /** Correct answers in a row before a Galti question graduates. */
  graduateAfter: number
  /** Chance that practice swaps the correct option for "None of these". */
  noneOfTheseRate: number
  practiceSize: number
  /** Level reached in "To Remember" practice, per chapter (or chapter set). */
  practiceLevels: Record<string, number>
  /** Chachu ki Bhatthi: the toughness he chose last (empty: automatic), and concepts or problems only. */
  bhatthiLevels: number[]
  bhatthiKind: '' | 'concept' | 'problem'
  rememberLevels: number[]
  notesSubject: string
  rememberKind: '' | 'notes' | 'made'
  /** He tapped "Not now" on the Home install card. */
  installHintDismissed: boolean
  lastBackupAt: number
  installedAt: number
  /** Handwriting pad: last pen colour and width he used. */
  inkColor: string
  inkWidth: number
  /** Palm guard (a strip at the bottom where touches are ignored): auto = on for iPad-size screens. */
  inkPalmGuard: 'auto' | 'on' | 'off'
  /** Palm guard height as a fraction of the screen. */
  inkPalmHeight: number
  /** Device sync through the private repo (needs a token that can also write). */
  syncEnabled: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'light',
  dailyGoal: 40,
  examDate: '2027-05-23',
  examName: 'JEE Advanced 2027',
  githubRepo: 'Pencilpapermeow/kagaku-content',
  githubToken: '',
  geminiKey: '',
  geminiModel: 'gemini-2.5-flash',
  graduateAfter: 3,
  noneOfTheseRate: 0.12,
  practiceSize: 20,
  practiceLevels: {},
  bhatthiLevels: [],
  bhatthiKind: '',
  rememberLevels: [],
  notesSubject: '',
  rememberKind: '',
  installHintDismissed: false,
  lastBackupAt: 0,
  installedAt: 0,
  inkColor: 'ink',
  inkWidth: 4,
  inkPalmGuard: 'auto',
  inkPalmHeight: 0.3,
  syncEnabled: false,
}

export async function getSettings(): Promise<Settings> {
  const rows = await db.settings.toArray()
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) out[r.key] = r.value
  return out as unknown as Settings
}

export async function getSetting<K extends keyof Settings>(key: K): Promise<Settings[K]> {
  const row = await db.settings.get(key)
  return (row?.value as Settings[K] | undefined) ?? DEFAULT_SETTINGS[key]
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await db.settings.put({ key, value })
}

export function useSettings(): Settings {
  // Remembered for the next start without the secrets (those stay only in the database).
  const last = useLive('settings', async () => ({ ...(await getSettings()), githubToken: '', geminiKey: '' }), { persist: true })
  const full = useLive('settings-full', getSettings)
  return full ?? (last ? { ...DEFAULT_SETTINGS, ...last } : DEFAULT_SETTINGS)
}
