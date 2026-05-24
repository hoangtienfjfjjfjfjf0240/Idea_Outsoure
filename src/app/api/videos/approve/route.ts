import { NextResponse } from "next/server";
import { localSetVideoApproval } from "@/lib/localStore";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export async function POST(request: Request) {
  let fallbackVideoIds: string[] = [];
  try {
    const { videoIds } = await readJson<{ videoIds?: string[] }>(request);
    if (!videoIds?.length) return jsonError("videoIds is required");
    fallbackVideoIds = videoIds;
    const { error } = await supabaseAdmin().from("videos").update({ approval_status: "approved" }).in("id", videoIds);
    if (error) throw error;
    return NextResponse.json({ updated: videoIds.length });
  } catch (error) {
    if (fallbackVideoIds.some((id) => id.startsWith("local-video-"))) {
      return NextResponse.json({
        updated: localSetVideoApproval(fallbackVideoIds, "approved"),
        localFallback: true,
        warning: error instanceof Error ? error.message : "Supabase unavailable, using local fallback"
      });
    }
    return jsonError(error instanceof Error ? error.message : "Failed to approve videos", 500);
  }
}
