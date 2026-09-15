import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env';
import { readJson, writeFileEnsured } from '../utils/fs';
import type { LocatorSpec } from './locator-spec';

export interface HealRecord {
  key: string;
  description: string;
  original: string;
  healed: LocatorSpec;
  healedExpression: string;
  url: string;
  reason: string;
  test?: string;
  firstHealedAt: string;
  lastUsedAt: string;
  hits: number;
}

/**
 * Persists healed locators so later runs (and other workers) reuse them without
 * another LLM call, and so a human can promote fixes into page objects.
 */
export class HealingStore {
  constructor(readonly file = path.join(env.artifactsDir, 'healing', 'healed-locators.json')) {}

  private load(): Record<string, HealRecord> {
    return readJson<Record<string, HealRecord>>(this.file, {});
  }

  get(key: string): HealRecord | undefined {
    return this.load()[key];
  }

  upsert(rec: Omit<HealRecord, 'firstHealedAt' | 'lastUsedAt' | 'hits'>): HealRecord {
    return this.withLock(() => this.write(rec));
  }

  /** Cross-process lock so parallel workers never lose each other's heals. */
  private withLock<T>(fn: () => T): T {
    const lock = `${this.file}.lock`;
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    const deadline = Date.now() + 10_000;
    for (;;) {
      try {
        fs.closeSync(fs.openSync(lock, 'wx'));
        break;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        // Break locks left behind by a crashed worker.
        const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        if (age > 15_000 || Date.now() > deadline) fs.rmSync(lock, { force: true });
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
    try {
      return fn();
    } finally {
      fs.rmSync(lock, { force: true });
    }
  }

  private write(rec: Omit<HealRecord, 'firstHealedAt' | 'lastUsedAt' | 'hits'>): HealRecord {
    const all = this.load();
    const prev = all[rec.key];
    const now = new Date().toISOString();
    const next: HealRecord = {
      ...rec,
      firstHealedAt: prev?.firstHealedAt ?? now,
      lastUsedAt: now,
      hits: (prev?.hits ?? 0) + 1,
    };
    all[rec.key] = next;
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileEnsured(tmp, JSON.stringify(all, null, 2));
    fs.renameSync(tmp, this.file);
    return next;
  }
}
