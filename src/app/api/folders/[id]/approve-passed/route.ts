import { NextResponse } from "next/server";
import { localApprovePassedInFolder } from "@/lib/localStore";
import { jsonError } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export async function POST(_request: Request, context: { params: { id: string } }) {
  try {
    const { data, error } = await supabaseAdmin()
      .from("videos")
      .update({ approval_status: "approved" })
      .eq("folder_id", context.params.id)
      .eq("scan_status", "passed")
      .select("id");

    if (error) throw error;
    return NextResponse.json({ updated: data?.length ?? 0 });
  } catch (error) {
    if (context.params.id.startsWith("local-folder-")) {
      return NextResponse.json({
        updated: localApprovePassedInFolder(context.params.id),
        localFallback: true,
        warning: error instanceof Error ? error.message : "Supabase unavailable, using local fallback"
      });
    }
    return jsonError(error instanceof Error ? error.message : "Failed to approve passed videos", 500);
  }
}
