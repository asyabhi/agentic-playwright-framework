import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import './env';

const ProfileSchema = z.object({
  name: z.string(),
  appUrl: z.string().url(),
  apiUrl: z.string().url(),
  /** sqlite:<file> | postgres://... | empty when the DB is not reachable from tests */
  dbUrl: z.string(),
  /** Whether the /api/test/* hooks exist in this environment (user creation, reset). */
  testHooks: z.boolean(),
  startLocalServers: z.boolean(),
  budgets: z.object({ apiP95Ms: z.number(), pageLoadMs: z.number() }),
});
export type Profile = z.infer<typeof ProfileSchema>;

/**
 * Environment profile chosen with TEST_ENV (local | qa | uat).
 * APP_URL, API_URL and DB_URL override the file, so secrets stay in CI variables.
 */
export function loadProfile(name = process.env.TEST_ENV ?? 'local'): Profile {
  const file = path.resolve('config/environments', `${name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Unknown TEST_ENV "${name}" (no ${file})`);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return ProfileSchema.parse({
    ...raw,
    appUrl: process.env.APP_URL ?? raw.appUrl,
    apiUrl: process.env.API_URL ?? raw.apiUrl,
    dbUrl: process.env.DB_URL ?? raw.dbUrl,
  });
}

export const profile = loadProfile();
