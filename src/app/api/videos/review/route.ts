import { NextResponse } from "next/server";
import { localUpdateVideoReview } from "@/lib/localStore";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type Body = {
  videoId?: string;
  manualStatus?: "pending" | "win" | "fail" | "needs_fix";
  reviewComment?: string;
};

export async function POST(request: Request) {
  let fallbackBody: Body = {};
  try {
    const { videoId, manualStatus, reviewComment } = await readJson<Body>(request);
    fallbackBody = { videoId, manualStatus, reviewComment };
    if (!videoId) return jsonError("videoId is required");
    if (manualStatus && !["pending", "win", "fail", "needs_fix"].includes(manualStatus)) {
      return jsonError("Invalid manualStatus");
    }

    const updates: Record<string, string | null> = {};
    if (manualStatus) {
      updates.manual_status = manualStatus;
      if (manualStatus === "win") {
        updates.scan_status = "passed";
        updates.approval_status = "approved";
      }
      if (manualStatus === "fail") {
        updates.approval_status = "rejected";
      }
      if (manualStatus === "needs_fix") {
        updates.approval_status = "pending";
      }
      if (manualStatus === "pending") {
        updates.approval_status = "pending";
      }
    }
    if (reviewComment !== undefined) updates.review_comment = reviewComment;

    const { data, error } = await supabaseAdmin()
      .from("videos")
      .update(updates)
      .eq("id", videoId)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ video: data });
  } catch (error) {
    if (fallbackBody.videoId) {
      const video = localUpdateVideoReview({
        videoId: fallbackBody.videoId,
        manualStatus: fallbackBody.manualStatus,
        reviewComment: fallbackBody.reviewComment
      });
      if (video) {
        return NextResponse.json({
          video,
          localFallback: true,
          warning: error instanceof Error ? error.message : "Supabase unavailable, using local fallback"
        });
      }
    }
    return jsonError(error instanceof Error ? error.message : "Failed to save review", 500);
  }
}
