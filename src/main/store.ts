import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { DEFAULT_CONFIG, type AppConfig, type Records, type ScoreRecord } from '../shared/types'

const file = (name: string) => join(app.getPath('userData'), name)

async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file(name), 'utf8')) as T
  } catch {
    return fallback
  }
}

async function writeJson(name: string, data: unknown): Promise<void> {
  const target = file(name)
  const tmp = target + '.tmp'
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
  await fs.rename(tmp, target)
}

export async function getConfig(): Promise<AppConfig> {
  const saved = await readJson<Partial<AppConfig>>('config.json', {})
  return {
    ...DEFAULT_CONFIG,
    ...saved,
    keys: { ...DEFAULT_CONFIG.keys, ...(saved.keys ?? {}) },
    pad: { ...DEFAULT_CONFIG.pad, ...(saved.pad ?? {}) }
  }
}

export async function setConfig(cfg: AppConfig): Promise<void> {
  await writeJson('config.json', cfg)
}

export async function getRecords(): Promise<Records> {
  return readJson<Records>('records.json', {})
}

export async function setRecord(key: string, rec: ScoreRecord): Promise<void> {
  const all = await getRecords()
  all[key] = rec
  await writeJson('records.json', all)
}
