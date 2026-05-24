import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type Body = {
  folderId?: string;
  videoIds?: string[];
  presets?: string[];
  mode?: string;
  backgroundColor?: string;
  outputFolderId?: string;
  destination?: "nms" | "drive";
  periodScope?: "day" | "week";
};

type FolderProject = {
  slug?: string | null;
  drive_output_folder_id?: string | null;
};

export async function POST(request: Request) {
  try {
    const body = await readJson<Body>(request);
    if (!body.folderId && !body.videoIds?.length) return jsonError("folderId or videoIds is required");
    if (!body.presets?.length) return jsonError("At least one preset is required");

    const supabase = supabaseAdmin();
    let projectParams: Record<string, unknown> = {};
    if (body.folderId) {
      const { data: folder } = await supabase
        .from("drive_folders")
        .select("period_date, period_week, app_projects(slug, drive_output_folder_id)")
        .eq("id", body.folderId)
        .maybeSingle();
      const folderData = folder as {
        period_date?: string | null;
        period_week?: string | null;
        app_projects?: FolderProject | FolderProject[] | null;
      } | null;
      const project = Array.isArray(folderData?.app_projects) ? folderData?.app_projects[0] : folderData?.app_projects;
      const period = body.periodScope === "week"
        ? folderData?.period_week ?? folderData?.period_date
        : folderData?.period_date ?? folderData?.period_week;
      projectParams = {
        projectSlug: project?.slug,
        period,
        outputFolderId: body.outputFolderId ?? project?.drive_output_folder_id
      };
    }

    let query = supabase
      .from("videos")
      .select("id")
      .eq("approval_status", "approved")
      .or("scan_status.eq.passed,manual_status.eq.win");

    if (body.videoIds?.length) query = query.in("id", body.videoIds);
    if (body.folderId) query = query.eq("folder_id", body.folderId);

    const { data: videos, error: videosError } = await query;
    if (videosError) throw videosError;

    const videoIds = (videos ?? []).map((row) => row.id);
    const { data: job, error: jobError } = await supabase
      .from("jobs")
      .insert({
        type: "resize",
        total_items: videoIds.length,
        params_json: {
          folderId: body.folderId,
          presets: body.presets,
          mode: body.mode ?? "blur",
          backgroundColor: body.backgroundColor ?? "#FEFBE7",
          destination: body.destination ?? "nms",
          outputFolderId: body.outputFolderId ?? projectParams.outputFolderId,
          projectSlug: projectParams.projectSlug,
          period: projectParams.period,
          periodScope: body.periodScope ?? "day"
        }
      })
      .select("*")
      .single();
    if (jobError) throw jobError;

    if (videoIds.length) {
      const { error: itemsError } = await supabase
        .from("job_items")
        .insert(videoIds.map((videoId) => ({ job_id: job.id, video_id: videoId })));
      if (itemsError) throw itemsError;
    }

    return NextResponse.json({ job, includedVideos: videoIds.length });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to create resize job", 500);
  }
}
