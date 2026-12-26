import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_SQL } from "./schema";

let handle: DatabaseSync | null = null;

export function resolveDbPath(): string {
  const configured = process.env.POSTMATE_DB_PATH?.trim();
  if (configured) return configured;
  return path.join(process.cwd(), ".data", "postmate.db");
}

/**
 * Lazily opened so `next build` never creates a database file while it is only
 * reading route modules, and so tests can point POSTMATE_DB_PATH at a temp file.
 */
export function getDb(): DatabaseSync {
  if (handle) return handle;
  const file = resolveDbPath();
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA_SQL);
  handle = db;
  return db;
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
