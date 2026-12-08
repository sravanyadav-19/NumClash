/**
 * Minimal .env loader — zero dependency, import FIRST so config.js sees it.
 *
 * Why this exists: Node only reads `.env` if you pass `--env-file`, so a
 * `backend/.env` would otherwise be silently ignored and people spend an hour
 * wondering why their PORT change did nothing.
 *
 * Rules:
 *  - A real environment variable ALWAYS wins (so Render/Vercel/docker settings
 *    are never overridden by a stray local file).
 *  - A missing file is fine.
 *  - Supports `KEY=value`, `KEY="value"`, `KEY='value'`, `#` comments, and
 *    blank lines. That is all this project needs.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const envPath = process.env.ENV_FILE ?? resolve(here, '../.env');

if (existsSync(envPath)) {
  const contents = readFileSync(envPath, 'utf8');
  let loaded = 0;

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;

    const eq = line.indexOf('=');
    if (eq === -1) continue;

    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    if (key === '') continue;

    let value = line.slice(eq + 1).trim();
    // Strip one layer of matching quotes.
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length > 1) ||
      (value.startsWith("'") && value.endsWith("'") && value.length > 1)
    ) {
      value = value.slice(1, -1);
    }

    // Real environment variables take precedence.
    if (process.env[key] === undefined) {
      process.env[key] = value;
      loaded += 1;
    }
  }

  if (loaded > 0 && process.env.NODE_ENV !== 'test') {
    // eslint-disable-next-line no-console
    console.log(`  loaded ${loaded} setting(s) from ${envPath}`);
  }
}
