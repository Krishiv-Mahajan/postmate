/**
 * PostMate schema (SQLite). One box, one file, no paid database.
 *
 * Chosen deliberately: the call is placed by a server process at a scheduled
 * time and lands on a webhook later, so the schedule and the transcript cannot
 * live in browser localStorage. SQLite gives real transactions, which is what
 * makes the "claim a due call exactly once" guarantee possible without a lock
 * service. Swapping this for Postgres is one file (`src/lib/db/index.ts`).
 */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  languages_json TEXT NOT NULL DEFAULT '["hi-IN","en-IN"]',
  platforms_json TEXT NOT NULL DEFAULT '["linkedin","x"]',
  style_note TEXT,
  call_time_local TEXT NOT NULL DEFAULT '21:00',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  voice_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS note_pages (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  file_name TEXT,
  parse_job_id TEXT,
  parse_status TEXT NOT NULL DEFAULT 'pending',
  language_used TEXT,
  content_type TEXT,
  blocks_json TEXT NOT NULL DEFAULT '[]',
  extracted_text TEXT,
  digest TEXT,
  ask_about_json TEXT NOT NULL DEFAULT '[]',
  warnings_json TEXT NOT NULL DEFAULT '[]',
  idempotency_key TEXT
);
CREATE INDEX IF NOT EXISTS idx_note_pages_profile ON note_pages(profile_id, uploaded_at DESC);

CREATE TABLE IF NOT EXISTS interviews (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  scheduled_for TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  attempt_id TEXT,
  interaction_id TEXT,
  duration_s INTEGER,
  ended_at TEXT,
  call_placed_at TEXT,
  failure_reason TEXT,
  webhook_payload_json TEXT,
  final_variables_json TEXT,
  transcript_json TEXT,
  transcript_language TEXT,
  transcript_source TEXT,
  notes_page_id TEXT,
  notes_digest TEXT,
  call_to_e164 TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_interviews_due ON interviews(profile_id, status, scheduled_for);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  run_at TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  attempts INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT,
  done_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_due ON jobs(done_at, run_at);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  interview_id TEXT,
  attempt_id TEXT,
  status TEXT,
  received_at TEXT NOT NULL,
  verification TEXT NOT NULL,
  raw_sha256 TEXT
);

CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  interview_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  mode TEXT NOT NULL DEFAULT 'native',
  body TEXT NOT NULL,
  source_map_json TEXT NOT NULL DEFAULT '[]',
  diff_json TEXT NOT NULL DEFAULT '{}',
  cut_list_json TEXT NOT NULL DEFAULT '[]',
  verify_status TEXT NOT NULL DEFAULT 'unverified',
  prism_json TEXT,
  rank_score REAL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drafts_interview ON drafts(interview_id, created_at DESC);

CREATE TABLE IF NOT EXISTS api_calls (
  id TEXT PRIMARY KEY,
  product TEXT NOT NULL,
  request_id TEXT,
  ok INTEGER NOT NULL,
  ms INTEGER NOT NULL,
  cost_paise INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  week TEXT,
  body TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'local',
  created_at TEXT NOT NULL
);
`;
