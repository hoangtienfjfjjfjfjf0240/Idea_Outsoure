import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { localGetFolderDetail } from "@/lib/localStore";
import { jsonError } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(_request: Request, context: { params: { id: string } }) {
  noStore();
  try {
    const supabase = supabaseAdmin();
    const { data: folder, error: folderError } = await supabase
      .from("drive_folders")
      .select("*")
      .eq("id", context.params.id)
      .single();

    if (folderError) throw folderError;

    const { data: videos, error } = await supabase
      .from("videos")
      .select("*, scan_results(rule_name, passed, value, reason, created_at), resize_outputs(preset, width, height, output_drive_file_id, output_name, output_url, destination, created_at)")
      .eq("folder_id", context.params.id)
      .order("name");

    if (error) throw error;

    return NextResponse.json({ folder, videos: videos ?? [] });
  } catch (error) {
    const detail = localGetFolderDetail(context.params.id);
    if (detail) {
      return NextResponse.json({
        folder: detail.folder,
        videos: detail.videos,
        localFallback: true,
        warning: error instanceof Error ? error.message : "Supabase unavailable, using local fallback"
      });
    }
    return jsonError(error instanceof Error ? error.message : "Failed to load videos", 500);
  }
}
