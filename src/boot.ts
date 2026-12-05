/**
 * Environment for the bundled upstream server.
 *
 * `vendor/razzia/server.mjs` reads its settings from `process.env` the moment it
 * is imported (MANAGER_PASSWORD, JWT_SECRET, CONFIG_PATH), so this module has to
 * run first. It is listed before that import in `server.ts`, and ES module
 * evaluation order guarantees it completes first.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

/** The app's own data folder: `ACDE_APP_DATA` on Dopame, `.data/` when run by hand. */
export const DATA_DIR = process.env.ACDE_APP_DATA ?? join(ROOT, '.data')

/** Where quizzes, results, uploads and branding live (upstream read `config/`). */
export const CONFIG_DIR = join(DATA_DIR, 'config')

/** The built front end: `public/` in the project, `web/` in a built package. */
export function resolveWebRoot(): string {
  const candidates = [join(ROOT, 'public'), join(ROOT, '..', 'web'), join(ROOT, 'web'), join(process.cwd(), 'public')]
  for (const dir of candidates) {
    if (existsSync(join(dir, 'index.html'))) return dir
  }
  return candidates[0]
}

export const WEB_ROOT = resolveWebRoot()

mkdirSync(DATA_DIR, { recursive: true })
mkdirSync(CONFIG_DIR, { recursive: true })

process.env.CONFIG_PATH = CONFIG_DIR

/* The manager interface is unusable without a password; Dopame has nowhere to
 * ask for one, so the app ships a documented default. */
if (!process.env.MANAGER_PASSWORD) process.env.MANAGER_PASSWORD = 'dopame'

/* Sessions must survive a restart of the backend, so the signing secret is
 * generated once and kept in the app's data folder. */
const secretFile = join(DATA_DIR, 'jwt.secret')
function readSecret(): string | null {
  if (!existsSync(secretFile)) return null
  try {
    const value = readFileSync(secretFile, 'utf8').trim()
    return value.length >= 32 ? value : null
  } catch {
    return null
  }
}
if (!process.env.JWT_SECRET) {
  let secret = readSecret()
  if (!secret) {
    secret = randomBytes(32).toString('hex')
    writeFileSync(secretFile, secret, { mode: 0o600 })
  }
  process.env.JWT_SECRET = secret
}
