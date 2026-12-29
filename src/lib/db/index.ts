import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_SQL } from "./schema";

let handle: DatabaseSync | null = null;
let storageMode: "disk" | "ephemeral" = "disk";
let resolvedPath: string | null = null;

export function getStorageMode(): "disk" | "ephemeral" {
  return storageMode;
}

export function resolveDbPath(): string {
  const configured = process.env.POSTMATE_DB_PATH?.trim();
  if (configured) return configured;
  return path.join(process.cwd(), ".data", "postmate.db");
}

/**
 * Lazily opened so `next build` never creates a database file while it is only
 * reading route modules, and so tests can point POSTMATE_DB_PATH at a temp file.
 */
/**
 * Add a column to a database that was created before it existed. Cheap, runs on
 * every open, and keeps a deployed instance from failing on an old schema.
 */
function ensureColumn(db: DatabaseSync, table: string, column: string, ddl: string): void {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>;
    if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  } catch {
    // A read-only host will already have reported itself through /api/health.
  }
}

function openAt(file: string): DatabaseSync {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA_SQL);
  ensureColumn(db, "interviews", "call_to_e164", "call_to_e164 TEXT");
  return db;
}

/**
 * Some hosts (Vercel's serverless filesystem) are read-only outside /tmp. Rather
 * than fail every route, fall back to an ephemeral file and report that honestly
 * through /api/health so the UI can say the data resets.
 */
export function getDb(): DatabaseSync {
  if (handle) return handle;
  const file = resolveDbPath();
  try {
    handle = openAt(file);
    storageMode = "disk";
    resolvedPath = file;
  } catch (err) {
    // Vercel's serverless root is not writable and reports this as ENOENT on
    // mkdir /var/task/.data, so any failure to open the configured path falls
    // back to the one writable directory there is, and says so.
    const fallback = path.join(os.tmpdir(), "postmate.db");
    try {
      handle = openAt(fallback);
    } catch {
      throw err;
    }
    storageMode = "ephemeral";
    resolvedPath = fallback;
  }
  return handle;
}

export function getResolvedDbPath(): string | null {
  return resolvedPath;
}

export function resetDbForTests(): void {
  if (handle) {
    try {
      handle.close();
    } catch {
      // already closed
    }
  }
  handle = null;
}

/**
 * BEGIN IMMEDIATE takes the write lock before we read, so two scheduler ticks
 * (or a tick and a retry) can never claim the same row. This is the whole
 * duplicate-call story at the database level.
 */
export function withImmediateTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
