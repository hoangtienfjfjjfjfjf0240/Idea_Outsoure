import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { isoDate, isoWeek, slugify } from "@/lib/period";
import { localListProjects, localUpsertProject } from "@/lib/localStore";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type ProjectInput = {
  name?: string;
  driveInputFolderId?: string;
  driveOutputFolderId?: string;
  nmsPath?: string | null;
  subtitle?: string | null;
};

type ProjectVideoSummary = {
  scan_status: string;
  approval_status: string;
};

type ProjectFolderSummary = {
  period_date?: string | null;
  period_week?: string | null;
  videos?: ProjectVideoSummary[];
};

export async function GET() {
  noStore();
  try {
    const supabase = supabaseAdmin();
    const { data: projects, error } = await supabase
      .from("app_projects")
      .select("*, drive_folders(id, source_type, period_date, period_week, videos(id, scan_status, approval_status))")
      .order("name");

    if (error) throw error;
    const today = isoDate();
    const week = isoWeek();
    const rows = (projects ?? []).map((project) => {
      const folders = (project.drive_folders ?? []) as ProjectFolderSummary[];
      const videos: ProjectVideoSummary[] = folders.flatMap((folder) => folder.videos ?? []);
      const todayFolders = folders.filter((folder) => folder.period_date === today);
      const weekFolders = folders.filter((folder) => folder.period_week === week);
      const hasActualVideos = videos.length > 0;
      const total = hasActualVideos ? videos.length : project.baseline_total ?? 0;
      const done = hasActualVideos ? videos.filter((video) => video.scan_status === "passed").length : project.baseline_done ?? 0;
      const failed = hasActualVideos ? videos.filter((video) => video.scan_status === "failed").length : project.baseline_failed ?? 0;
      return {
        id: project.id,
        name: project.name,
        slug: project.slug,
        display_order: project.display_order ?? 100,
        subtitle: project.subtitle,
        theme_color: project.theme_color,
        nms_path: project.nms_path,
        baseline_created_date: project.baseline_created_date,
        status: project.status,
        drive_input_folder_id: project.drive_input_folder_id,
        drive_output_folder_id: project.drive_output_folder_id,
        folder_count: folders.length,
        today_folder_count: todayFolders.length,
        week_folder_count: weekFolders.length,
        video_count: total,
        passed_count: done,
        approved_count: videos.filter((video) => video.approval_status === "approved").length,
        failed_count: failed,
        success_rate: total ? Math.round((done / total) * 100) : 0
      };
    }).sort((left, right) => (left.display_order - right.display_order) || left.name.localeCompare(right.name));

    return NextResponse.json({ projects: rows });
  } catch (error) {
    return NextResponse.json({
      projects: localListProjects(),
      localFallback: true,
      warning: error instanceof Error ? error.message : "Supabase unavailable, using local fallback"
    });
  }
}

export async function POST(request: Request) {
  let fallbackName = "";
  let fallbackInput: ProjectInput = {};
  try {
    const body = await readJson<ProjectInput>(request);
    fallbackInput = body;
    fallbackName = body.name?.trim() ?? "";
    if (!body.name?.trim()) return jsonError("name is required");

    const slug = slugify(body.name);
    const { data, error } = await supabaseAdmin()
      .from("app_projects")
      .upsert({
        name: body.name.trim(),
        slug,
        drive_input_folder_id: body.driveInputFolderId || null,
        drive_output_folder_id: body.driveOutputFolderId || null,
        nms_path: body.nmsPath || body.name.trim(),
        subtitle: body.subtitle || null
      }, { onConflict: "slug" })
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ project: data });
  } catch (error) {
    if (fallbackName) {
      return NextResponse.json({
        project: localUpsertProject(fallbackName, { nmsPath: fallbackInput.nmsPath, subtitle: fallbackInput.subtitle }),
        localFallback: true,
        warning: error instanceof Error ? error.message : "Supabase unavailable, using local fallback"
      });
    }
    return jsonError(error instanceof Error ? error.message : "Failed to save project", 500);
  }
}
