import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { db, DB_PATH, IS_SERVERLESS } from './db.ts';

const BACKUP_DIR_DEFAULT = path.join(path.dirname(DB_PATH), 'backups');
const MAX_DAILY_BACKUPS = 7;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

let backupTimer: ReturnType<typeof setInterval> | null = null;
let lastBackupInfo: { file: string; at: string; sizeBytes: number } | null = null;

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getBackupDir(customDir?: string): string {
  return customDir ? path.resolve(customDir) : BACKUP_DIR_DEFAULT;
}

function pruneOldBackups(dir: string, keepCount = MAX_DAILY_BACKUPS): number {
  const entries = fs
    .readdirSync(dir)
    .filter((name) => /^aidomart-\d{4}-\d{2}-\d{2}\.db$/.test(name))
    .sort(); // chronological because YYYY-MM-DD

  let removed = 0;
  while (entries.length > keepCount) {
    const oldest = entries.shift();
    if (!oldest) break;
    try {
      fs.unlinkSync(path.join(dir, oldest));
      removed += 1;
    } catch {
      // ignore unlink errors
    }
  }
  return removed;
}

export async function runDailyBackup(options?: {
  backupDir?: string;
  force?: boolean;
  keepCount?: number;
}): Promise<{ created: boolean; filePath: string | null; sizeBytes: number; removed: number }> {
  if (IS_SERVERLESS && !options?.backupDir) {
    return { created: false, filePath: null, sizeBytes: 0, removed: 0 };
  }

  const dir = getBackupDir(options?.backupDir);
  fs.mkdirSync(dir, { recursive: true });

  const todayName = `aidomart-${formatUtcDate(new Date())}.db`;
  const targetPath = path.join(dir, todayName);

  if (!options?.force && fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);
    lastBackupInfo = { file: todayName, at: stat.mtime.toISOString(), sizeBytes: stat.size };
    return { created: false, filePath: targetPath, sizeBytes: stat.size, removed: 0 };
  }

  const tempPath = `${targetPath}.tmp`;
  try {
    await db.backup(tempPath);
    fs.renameSync(tempPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  const stat = fs.statSync(targetPath);
  const removed = pruneOldBackups(dir, options?.keepCount ?? MAX_DAILY_BACKUPS);
  lastBackupInfo = { file: todayName, at: new Date().toISOString(), sizeBytes: stat.size };
  return { created: true, filePath: targetPath, sizeBytes: stat.size, removed };
}

export function verifyBackupIntegrity(backupFilePath: string): {
  ok: boolean;
  integrity: string;
  tableCount: number;
} {
  const reader = new Database(backupFilePath, { readonly: true, fileMustExist: true });
  try {
    const row = reader.prepare(`PRAGMA integrity_check`).get() as { integrity_check: string } | undefined;
    const integrity = row?.integrity_check || 'unknown';
    const tables = reader
      .prepare(`SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'`)
      .get() as { cnt: number };
    return {
      ok: integrity === 'ok' && tables.cnt > 0,
      integrity,
      tableCount: Number(tables.cnt || 0),
    };
  } finally {
    reader.close();
  }
}

export function startDailyBackupScheduler(): void {
  if (IS_SERVERLESS || backupTimer) return;

  // Run first check shortly after boot (non-blocking)
  setTimeout(() => {
    void runDailyBackup().catch((err) => {
      console.error('Daily database backup failed:', err);
    });
  }, 15_000).unref?.();

  backupTimer = setInterval(() => {
    void runDailyBackup().catch((err) => {
      console.error('Daily database backup failed:', err);
    });
  }, ONE_DAY_MS);
  if (typeof backupTimer.unref === 'function') {
    backupTimer.unref();
  }
}

export function stopDailyBackupScheduler(): void {
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
}

export function getBackupStatus() {
  return {
    enabled: !IS_SERVERLESS,
    mode: IS_SERVERLESS ? 'managed-cloud-required' : 'local-daily-snapshot',
    retentionDays: MAX_DAILY_BACKUPS,
    lastBackup: lastBackupInfo,
  };
}
