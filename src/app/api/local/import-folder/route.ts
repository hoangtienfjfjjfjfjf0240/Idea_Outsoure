import { createHash } from "crypto";
import path from "path";
import { NextResponse } from "next/server";
import { listLocalVideos } from "@/lib/localVideos";
import { isoDate, isoWeek } from "@/lib/period";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type Body = {
  projectId?: string;
  folderPath?: string;
};

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const { projectId, folderPath } = await readJson<Body>(request);
    if (!folderPath?.trim()) return jsonError("folderPath is required");

    const { root, files } = await listLocalVideos(folderPath);
    const folderHash = createHash("sha1").update(root).digest("hex");
    const supabase = supabaseAdmin();
    const periodDate = isoDate();
    const periodWeek = isoWeek();

    const { data: folderRow, error: folderError } = await supabase
      .from("drive_folders")
      .upsert({
        project_id: projectId || null,
        drive_folder_id: `local:${folderHash}`,
        name: path.basename(root),
        path: root,
        source_type: "local",
        local_path: root,
        period_date: periodDate,
        period_week: periodWeek,
        status: "imported"
      }, { onConflict: "drive_folder_id" })
      .select("*")
      .single();

    if (folderError) throw folderError;

    if (files.length) {
      const { error: videosError } = await supabase
        .from("videos")
        .upsert(files.map((file) => ({
          folder_id: folderRow.id,
          drive_file_id: `local:${file.id}`,
          name: file.name,
          mime_type: file.mime_type,
          size_bytes: file.size_bytes,
          source_type: "local",
          local_path: file.local_path
        })), { onConflict: "folder_id,drive_file_id" });

      if (videosError) throw videosError;
    }

    return NextResponse.json({ folder: folderRow, importedVideos: files.length });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to import local folder", 500);
  }
}
