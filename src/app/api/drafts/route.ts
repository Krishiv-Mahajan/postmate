import { NextResponse } from "next/server";
import { listRecentDrafts } from "@/lib/db/repo";

export const dynamic = "force-dynamic";

export async function GET() {
  const drafts = listRecentDrafts(60);
  return NextResponse.json({
    count: drafts.length,
    drafts: drafts.map((d) => ({
      id: d.id,
      interview_id: d.interview_id,
      platform: d.platform,
      language: d.language,
      body: d.body,
      verify_status: d.verify_status,
      status: d.status,
      source_map_json: d.source_map_json,
      cut_list_json: d.cut_list_json,
      created_at: d.created_at,
      scheduled_for: d.scheduled_for,
      interview_status: d.interview_status,
    })),
  });
}
