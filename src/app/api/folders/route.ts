import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { localListFolders } from "@/lib/localStore";
import { jsonError } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET() {
  noStore();
  try {
    const supabase = supabaseAdmin();
    const { data: folders, error } = await supabase
      .from("drive_folders")
      .select("*, app_projects(id, name, slug), videos(id, scan_status, approval_status)")
      .order("created_at", { ascending: false });

    if (error) throw error;

    const rows = (folders ?? []).map((folder) => {
      const videos = folder.videos ?? [];
      return {
        id: folder.id,
        drive_folder_id: folder.drive_folder_id,
        name: folder.name,
        path: folder.path,
        source_type: folder.source_type,
        local_path: folder.local_path,
        period_date: folder.period_date,
        period_week: folder.period_week,
        project: folder.app_projects,
        status: folder.status,
        created_at: folder.created_at,
        video_count: videos.length,
        scanned_count: videos.filter((video: { scan_status: string }) => video.scan_status !== "not_scanned").length,
        approved_count: videos.filter((video: { approval_status: string }) => video.approval_status === "approved").length,
        failed_count: videos.filter((video: { scan_status: string }) => video.scan_status === "failed").length
      };
    });

    return NextResponse.json({ folders: rows });
  } catch (error) {
    return NextResponse.json({
      folders: localListFolders(),
      localFallback: true,
      warning: error instanceof Error ? error.message : "Supabase unavailable, using local fallback"
    });
  }
}
