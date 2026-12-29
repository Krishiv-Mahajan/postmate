import { randomUUID } from "node:crypto";
import { getDb, nowIso, withImmediateTransaction } from "./index";
import { mirrorDraft, mirrorInterview, mirrorNotePage } from "./remote";

export type InterviewStatus =
  | "scheduled"
  | "dialing"
  | "connected"
  | "no_answer"
  | "busy"
  | "failed"
  | "done";

export type JobKind = "call_scheduler" | "parse_poll" | "weekly_recap";

export interface ProfileRow {
  id: string;
  name: string;
  phone_e164: string;
  languages_json: string;
  platforms_json: string;
  style_note: string | null;
  call_time_local: string;
  timezone: string;
  voice_id: string | null;
  created_at: string;
}

export interface InterviewRow {
  id: string;
  profile_id: string;
  scheduled_for: string;
  status: InterviewStatus;
  attempt_id: string | null;
  interaction_id: string | null;
  duration_s: number | null;
  ended_at: string | null;
  call_placed_at: string | null;
  failure_reason: string | null;
  webhook_payload_json: string | null;
  final_variables_json: string | null;
  transcript_json: string | null;
  transcript_language: string | null;
  transcript_source: string | null;
  notes_page_id: string | null;
  notes_digest: string | null;
  call_to_e164: string | null;
  dedupe_key: string;
  created_at: string;
}

export interface JobRow {
  id: string;
  kind: JobKind;
  run_at: string;
  payload_json: string;
  attempts: number;
  claimed_at: string | null;
  done_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface NotePageRow {
  id: string;
  profile_id: string;
  uploaded_at: string;
  file_name: string | null;
  parse_job_id: string | null;
  parse_status: string;
  language_used: string | null;
  content_type: string | null;
  blocks_json: string;
  extracted_text: string | null;
  digest: string | null;
  ask_about_json: string;
  warnings_json: string;
  idempotency_key: string | null;
}

export interface DraftRow {
  id: string;
  interview_id: string;
  platform: "linkedin" | "x";
  language: string;
  mode: string;
  body: string;
  source_map_json: string;
  diff_json: string;
  cut_list_json: string;
  verify_status: "unverified" | "ok" | "failed" | "blocked";
  prism_json: string | null;
  rank_score: number | null;
  status: "draft" | "approved" | "shared" | "discarded";
  created_at: string;
}

const DEFAULT_PROFILE_ID = "default";

export function getDefaultProfileId(): string {
  return process.env.POSTMATE_PROFILE_ID?.trim() || DEFAULT_PROFILE_ID;
}

export function ensureProfile(input?: Partial<Pick<ProfileRow, "name" | "phone_e164" | "call_time_local" | "timezone" | "languages_json" | "platforms_json" | "style_note" | "voice_id">>): ProfileRow {
  const db = getDb();
  const id = getDefaultProfileId();
  const existing = db.prepare("SELECT * FROM profiles WHERE id = ?").get(id) as ProfileRow | undefined;
  if (existing) {
    if (input && Object.keys(input).length > 0) {
      const merged = { ...existing, ...input } as ProfileRow;
      db.prepare(
        `UPDATE profiles SET name=?, phone_e164=?, languages_json=?, platforms_json=?, style_note=?, call_time_local=?, timezone=?, voice_id=? WHERE id=?`
      ).run(
        merged.name,
        merged.phone_e164,
        merged.languages_json,
        merged.platforms_json,
        merged.style_note,
        merged.call_time_local,
        merged.timezone,
        merged.voice_id,
        id
      );
      return merged;
    }
    return existing;
  }
  const row: ProfileRow = {
    id,
    name: input?.name ?? "Krishiv",
    phone_e164: input?.phone_e164 ?? process.env.POSTMATE_USER_PHONE?.trim() ?? "+917009113925",
    languages_json: input?.languages_json ?? '["hi-IN","en-IN"]',
    platforms_json: input?.platforms_json ?? '["linkedin","x"]',
    style_note: input?.style_note ?? null,
    call_time_local: input?.call_time_local ?? "21:00",
    timezone: input?.timezone ?? "Asia/Kolkata",
    voice_id: input?.voice_id ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO profiles (id,name,phone_e164,languages_json,platforms_json,style_note,call_time_local,timezone,voice_id,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(
    row.id,
    row.name,
    row.phone_e164,
    row.languages_json,
    row.platforms_json,
    row.style_note,
    row.call_time_local,
    row.timezone,
    row.voice_id,
    row.created_at
  );
  return row;
}

export function makeDedupeKey(profileId: string, scheduledFor: string): string {
  return `${profileId}|${scheduledFor}`;
}

/**
 * One interview per (profile, scheduled slot). Calling twice for the same slot
 * returns the existing row instead of creating a second call.
 */
export function createInterview(params: {
  profileId: string;
  scheduledFor: string;
  notesPageId?: string | null;
  notesDigest?: string | null;
  /** The number to ring. Omitted means the profile's own number. */
  callTo?: string | null;
}): { interview: InterviewRow; created: boolean } {
  const db = getDb();
  const dedupeKey = makeDedupeKey(params.profileId, params.scheduledFor);
  const existing = db.prepare("SELECT * FROM interviews WHERE dedupe_key = ?").get(dedupeKey) as InterviewRow | undefined;
  if (existing) return { interview: existing, created: false };

  const row: InterviewRow = {
    id: randomUUID(),
    profile_id: params.profileId,
    scheduled_for: params.scheduledFor,
    status: "scheduled",
    attempt_id: null,
    interaction_id: null,
    duration_s: null,
    ended_at: null,
    call_placed_at: null,
    failure_reason: null,
    webhook_payload_json: null,
    final_variables_json: null,
    transcript_json: null,
    transcript_language: null,
    transcript_source: null,
    notes_page_id: params.notesPageId ?? null,
    notes_digest: params.notesDigest ?? null,
    call_to_e164: params.callTo ?? null,
    dedupe_key: dedupeKey,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO interviews (id,profile_id,scheduled_for,status,notes_page_id,notes_digest,dedupe_key,created_at)
     VALUES (?,?,?,?,?,?,?,?)`
  ).run(row.id, row.profile_id, row.scheduled_for, row.status, row.notes_page_id, row.notes_digest, row.dedupe_key, row.created_at);
  mirrorInterview(row.id);
  return { interview: row, created: true };
}

export function getInterview(id: string): InterviewRow | null {
  const row = getDb().prepare("SELECT * FROM interviews WHERE id = ?").get(id) as InterviewRow | undefined;
  return row ?? null;
}

export function listInterviews(profileId: string, limit = 50): InterviewRow[] {
  return getDb()
    .prepare("SELECT * FROM interviews WHERE profile_id = ? ORDER BY scheduled_for DESC LIMIT ?")
    .all(profileId, limit) as unknown as InterviewRow[];
}

export function listActiveInterviews(profileId: string): InterviewRow[] {
  return getDb()
    .prepare(
      "SELECT * FROM interviews WHERE profile_id = ? AND status IN ('scheduled','dialing') ORDER BY scheduled_for ASC"
    )
    .all(profileId) as unknown as InterviewRow[];
}

export function createJob(params: { kind: JobKind; runAt: string; payload?: Record<string, unknown> }): JobRow {
  const row: JobRow = {
    id: randomUUID(),
    kind: params.kind,
    run_at: params.runAt,
    payload_json: JSON.stringify(params.payload ?? {}),
    attempts: 0,
    claimed_at: null,
    done_at: null,
    last_error: null,
    created_at: nowIso(),
  };
  getDb()
    .prepare("INSERT INTO jobs (id,kind,run_at,payload_json,attempts,claimed_at,done_at,last_error,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(row.id, row.kind, row.run_at, row.payload_json, row.attempts, row.claimed_at, row.done_at, row.last_error, row.created_at);
  return row;
}

/**
 * Claims up to `limit` due jobs atomically. Each claim is its own immediate
 * transaction with a guarded UPDATE, so two concurrent ticks cannot both win
 * the same row even if they read the same candidate list.
 */
export function claimDueJobs(now: string = nowIso(), limit = 5): JobRow[] {
  const claimed: JobRow[] = [];
  for (let i = 0; i < limit; i += 1) {
    const row = withImmediateTransaction((db) => {
      const candidate = db
        .prepare("SELECT id FROM jobs WHERE done_at IS NULL AND claimed_at IS NULL AND run_at <= ? ORDER BY run_at ASC LIMIT 1")
        .get(now) as { id: string } | undefined;
      if (!candidate) return null;
      const result = db
        .prepare("UPDATE jobs SET claimed_at = ?, attempts = attempts + 1 WHERE id = ? AND claimed_at IS NULL AND done_at IS NULL")
        .run(now, candidate.id);
      if (Number(result.changes) !== 1) return null;
      return db.prepare("SELECT * FROM jobs WHERE id = ?").get(candidate.id) as unknown as JobRow;
    });
    if (!row) break;
    claimed.push(row);
  }
  return claimed;
}

export function finishJob(id: string): void {
  getDb().prepare("UPDATE jobs SET done_at = ?, last_error = NULL WHERE id = ?").run(nowIso(), id);
}

export function releaseJob(id: string, error: string, maxAttempts = 3): void {
  const db = getDb();
  const row = db.prepare("SELECT attempts FROM jobs WHERE id = ?").get(id) as { attempts: number } | undefined;
  if (!row) return;
  if (row.attempts >= maxAttempts) {
    db.prepare("UPDATE jobs SET done_at = ?, last_error = ? WHERE id = ?").run(nowIso(), error.slice(0, 500), id);
    return;
  }
  db.prepare("UPDATE jobs SET claimed_at = NULL, last_error = ? WHERE id = ?").run(error.slice(0, 500), id);
}

/**
 * The second line of duplicate-call defence, independent of the job queue:
 * a call can only be dialled from status 'scheduled', and that transition is a
 * single conditional UPDATE.
 */
export function beginDial(interviewId: string): boolean {
  const result = getDb()
    .prepare("UPDATE interviews SET status = 'dialing', call_placed_at = ? WHERE id = ? AND status = 'scheduled'")
    .run(nowIso(), interviewId);
  return Number(result.changes) === 1;
}

export function recordDial(interviewId: string, attemptId: string): void {
  getDb()
    .prepare("UPDATE interviews SET attempt_id = ?, status = 'dialing', failure_reason = NULL WHERE id = ?")
    .run(attemptId, interviewId);
}

export function recordDialFailure(interviewId: string, reason: string): void {
  getDb()
    .prepare("UPDATE interviews SET status = 'failed', failure_reason = ?, ended_at = ? WHERE id = ? AND status = 'dialing'")
    .run(reason.slice(0, 500), nowIso(), interviewId);
}

export function recordWebhookDelivery(params: {
  interviewId: string | null;
  attemptId: string | null;
  status: string | null;
  verification: string;
  rawSha256: string;
}): boolean {
  const id = `${params.attemptId ?? "unknown"}|${params.status ?? "unknown"}|${params.rawSha256.slice(0, 16)}`;
  const result = getDb()
    .prepare("INSERT OR IGNORE INTO webhook_deliveries (id,interview_id,attempt_id,status,received_at,verification,raw_sha256) VALUES (?,?,?,?,?,?,?)")
    .run(id, params.interviewId, params.attemptId, params.status, nowIso(), params.verification, params.rawSha256);
  return Number(result.changes) === 1;
}

export function applyCallOutcome(params: {
  interviewId: string;
  status: InterviewStatus;
  durationS: number | null;
  interactionId: string | null;
  failureReason: string | null;
  webhookPayloadJson: string;
  finalVariablesJson: string | null;
}): void {
  getDb()
    .prepare(
      `UPDATE interviews SET status = ?, duration_s = ?, interaction_id = COALESCE(?, interaction_id),
       failure_reason = ?, ended_at = ?, webhook_payload_json = ?, final_variables_json = ? WHERE id = ?`
    )
    .run(
      params.status,
      params.durationS,
      params.interactionId,
      params.failureReason,
      nowIso(),
      params.webhookPayloadJson,
      params.finalVariablesJson,
      params.interviewId
    );
  mirrorInterview(params.interviewId);
}

export function applyTranscript(params: {
  interviewId: string;
  transcriptJson: string;
  language: string | null;
  source: string;
}): void {
  getDb()
    .prepare("UPDATE interviews SET transcript_json = ?, transcript_language = ?, transcript_source = ? WHERE id = ?")
    .run(params.transcriptJson, params.language, params.source, params.interviewId);
  mirrorInterview(params.interviewId);
}

export function createNotePage(params: {
  profileId: string;
  fileName: string | null;
  language: string;
  contentType: string;
  idempotencyKey: string;
}): NotePageRow {
  const row: NotePageRow = {
    id: randomUUID(),
    profile_id: params.profileId,
    uploaded_at: nowIso(),
    file_name: params.fileName,
    parse_job_id: null,
    parse_status: "pending",
    language_used: params.language,
    content_type: params.contentType,
    blocks_json: "[]",
    extracted_text: null,
    digest: null,
    ask_about_json: "[]",
    warnings_json: "[]",
    idempotency_key: params.idempotencyKey,
  };
  getDb()
    .prepare(
      `INSERT INTO note_pages (id,profile_id,uploaded_at,file_name,parse_status,language_used,content_type,blocks_json,ask_about_json,warnings_json,idempotency_key)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      row.id,
      row.profile_id,
      row.uploaded_at,
      row.file_name,
      row.parse_status,
      row.language_used,
      row.content_type,
      row.blocks_json,
      row.ask_about_json,
      row.warnings_json,
      row.idempotency_key
    );
  mirrorNotePage(row.id);
  return row;
}

export function getNotePage(id: string): NotePageRow | null {
  const row = getDb().prepare("SELECT * FROM note_pages WHERE id = ?").get(id) as NotePageRow | undefined;
  return row ?? null;
}

export function updateNotePage(
  id: string,
  patch: Partial<Pick<NotePageRow, "parse_job_id" | "parse_status" | "blocks_json" | "extracted_text" | "digest" | "ask_about_json" | "warnings_json">>
): void {
  const current = getNotePage(id);
  if (!current) return;
  const next = { ...current, ...patch };
  getDb()
    .prepare(
      `UPDATE note_pages SET parse_job_id=?, parse_status=?, blocks_json=?, extracted_text=?, digest=?, ask_about_json=?, warnings_json=? WHERE id=?`
    )
    .run(
      next.parse_job_id,
      next.parse_status,
      next.blocks_json,
      next.extracted_text,
      next.digest,
      next.ask_about_json,
      next.warnings_json,
      id
    );
  mirrorNotePage(id);
}

export function insertApiCall(params: {
  product: string;
  requestId?: string | null;
  ok: boolean;
  ms: number;
  costPaise?: number;
  note?: string | null;
}): void {
  getDb()
    .prepare("INSERT INTO api_calls (id,product,request_id,ok,ms,cost_paise,note,created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(
      randomUUID(),
      params.product,
      params.requestId ?? null,
      params.ok ? 1 : 0,
      Math.round(params.ms),
      Math.round(params.costPaise ?? 0),
      params.note ?? null,
      nowIso()
    );
}

export function totalSpendPaise(): number {
  const row = getDb().prepare("SELECT COALESCE(SUM(cost_paise),0) AS total FROM api_calls").get() as { total: number };
  return Number(row.total ?? 0);
}

export function insertDraft(params: {
  interviewId: string;
  platform: "linkedin" | "x";
  body: string;
  language?: string;
  mode?: string;
  sourceMapJson?: string;
  diffJson?: string;
  cutListJson?: string;
  verifyStatus?: DraftRow["verify_status"];
  prismJson?: string | null;
  rankScore?: number | null;
}): DraftRow {
  const row: DraftRow = {
    id: randomUUID(),
    interview_id: params.interviewId,
    platform: params.platform,
    language: params.language ?? "en",
    mode: params.mode ?? "native",
    body: params.body,
    source_map_json: params.sourceMapJson ?? "[]",
    diff_json: params.diffJson ?? "{}",
    cut_list_json: params.cutListJson ?? "[]",
    verify_status: params.verifyStatus ?? "unverified",
    prism_json: params.prismJson ?? null,
    rank_score: params.rankScore ?? null,
    status: "draft",
    created_at: nowIso(),
  };
  getDb()
    .prepare(
      `INSERT INTO drafts (id,interview_id,platform,language,mode,body,source_map_json,diff_json,cut_list_json,verify_status,prism_json,rank_score,status,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      row.id,
      row.interview_id,
      row.platform,
      row.language,
      row.mode,
      row.body,
      row.source_map_json,
      row.diff_json,
      row.cut_list_json,
      row.verify_status,
      row.prism_json,
      row.rank_score,
      row.status,
      row.created_at
    );
  mirrorDraft(row.id);
  return row;
}

export function listDrafts(interviewId: string): DraftRow[] {
  return getDb()
    .prepare("SELECT * FROM drafts WHERE interview_id = ? ORDER BY created_at DESC")
    .all(interviewId) as unknown as DraftRow[];
}

/** Puts a dial attempt back to 'scheduled' when nothing was actually placed. */
export function revertDial(interviewId: string, reason: string): void {
  getDb()
    .prepare("UPDATE interviews SET status = 'scheduled', call_placed_at = NULL, failure_reason = ? WHERE id = ? AND status = 'dialing'")
    .run(reason.slice(0, 500), interviewId);
}

/** Regenerating drafts replaces the previous unapproved set instead of stacking copies. */
export function clearDraftsForInterview(interviewId: string): number {
  const result = getDb()
    .prepare("DELETE FROM drafts WHERE interview_id = ? AND status = 'draft'")
    .run(interviewId);
  return Number(result.changes);
}

export interface RecentDraft extends DraftRow {
  scheduled_for: string;
  interview_status: string;
}

/** The post inbox is across interviews, not per selection: drafts are the unit of work. */
export function listRecentDrafts(limit = 60): RecentDraft[] {
  return getDb()
    .prepare(
      `SELECT d.*, i.scheduled_for AS scheduled_for, i.status AS interview_status
       FROM drafts d JOIN interviews i ON i.id = d.interview_id
       ORDER BY d.created_at DESC LIMIT ?`
    )
    .all(limit) as unknown as RecentDraft[];
}
