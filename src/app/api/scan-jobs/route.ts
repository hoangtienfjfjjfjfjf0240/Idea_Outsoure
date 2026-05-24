import { NextResponse } from "next/server";
import { localChecklistRules } from "@/lib/checklist";
import { localApplyVideoScan, localListVideosForScan } from "@/lib/localStore";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { scanVideoFile } from "@/lib/videoScan";

type Body = {
  projectId?: string;
  folderId?: string;
  videoIds?: string[];
};

async function scanLocalVideos(body: Body) {
  const videos = localListVideosForScan(body);
  if (!videos.length) return jsonError("No local videos to scan");

  const rules = localChecklistRules();
  let passed = 0;
  let failed = 0;
  const results = [];

  for (const video of videos) {
    try {
      const scan = await scanVideoFile(video.local_path as string, rules);
      localApplyVideoScan({ videoId: video.id, ...scan });
      if (scan.scan_status === "passed") passed += 1;
      else failed += 1;
      results.push({
        videoId: video.id,
        name: video.name,
        scanStatus: scan.scan_status,
        failures: scan.scan_results
          .filter((item) => !item.passed)
          .map((item) => ({ ruleName: item.rule_name, value: item.value, reason: item.reason }))
      });
    } catch (error) {
      failed += 1;
      localApplyVideoScan({
        videoId: video.id,
        duration_sec: video.duration_sec ?? null,
        width: video.width ?? null,
        height: video.height ?? null,
        fps: video.fps ?? null,
        codec: video.codec ?? null,
        has_audio: video.has_audio ?? null,
        bitrate_bps: video.bitrate_bps ?? null,
        audio_channels: video.audio_channels ?? null,
        scan_status: "failed",
        scan_results: [{
          rule_name: "Scan error",
          passed: false,
          value: null,
          reason: error instanceof Error ? error.message : "ffprobe failed",
          created_at: new Date().toISOString()
        }]
      });
      results.push({
        videoId: video.id,
        name: video.name,
        scanStatus: "failed",
        failures: [{ ruleName: "Scan error", value: null, reason: error instanceof Error ? error.message : "ffprobe failed" }]
      });
    }
  }

  return NextResponse.json({
    scanned: videos.length,
    passed,
    failed,
    results,
    localFallback: true
  });
}

export async function POST(request: Request) {
  let fallbackBody: Body = {};
  try {
    const body = await readJson<Body>(request);
    if (!body.projectId && !body.folderId && !body.videoIds?.length) return jsonError("projectId, folderId or videoIds is required");
    fallbackBody = body;
    if (body.projectId?.startsWith("local-") || body.folderId?.startsWith("local-folder-") || body.videoIds?.some((id) => id.startsWith("local-video-"))) {
      return scanLocalVideos(body);
    }

    const supabase = supabaseAdmin();
    let videoIds = body.videoIds ?? [];

    if (!videoIds.length && body.folderId) {
      const { data, error } = await supabase.from("videos").select("id").eq("folder_id", body.folderId);
      if (error) throw error;
      videoIds = (data ?? []).map((row) => row.id);
    }

    if (!videoIds.length && body.projectId) {
      const { data, error } = await supabase
        .from("drive_folders")
        .select("videos(id)")
        .eq("project_id", body.projectId);
      if (error) throw error;
      videoIds = (data ?? []).flatMap((folder) => (folder.videos ?? []).map((video: { id: string }) => video.id));
    }

    const { data: job, error: jobError } = await supabase
      .from("jobs")
      .insert({ type: "scan", total_items: videoIds.length, params_json: { projectId: body.projectId, folderId: body.folderId } })
      .select("*")
      .single();
    if (jobError) throw jobError;

    if (videoIds.length) {
      const { error: itemsError } = await supabase
        .from("job_items")
        .insert(videoIds.map((videoId) => ({ job_id: job.id, video_id: videoId })));
      if (itemsError) throw itemsError;
    }

    return NextResponse.json({ job });
  } catch (error) {
    if (fallbackBody.projectId?.startsWith("local-") || fallbackBody.folderId?.startsWith("local-folder-") || fallbackBody.videoIds?.some((id) => id.startsWith("local-video-"))) {
      return scanLocalVideos(fallbackBody);
    }
    return jsonError(error instanceof Error ? error.message : "Failed to create scan job", 500);
  }
}
