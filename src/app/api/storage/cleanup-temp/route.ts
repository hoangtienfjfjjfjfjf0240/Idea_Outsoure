import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { cleanupExpiredSupabaseTempUploads, supabaseInputBucket, supabaseTempRetentionDays } from "@/lib/supabaseTempStorage";

type Body = {
  retentionDays?: number;
  limit?: number;
};

export async function POST(request: Request) {
  try {
    const body: Body = await readJson<Body>(request).catch(() => ({}));
    const supabase = supabaseAdmin();
    const result = await cleanupExpiredSupabaseTempUploads(supabase, {
      bucket: supabaseInputBucket(),
      retentionDays: body.retentionDays ?? supabaseTempRetentionDays(),
      limit: body.limit
    });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Không thể dọn kho Supabase tạm", 500);
  }
}
