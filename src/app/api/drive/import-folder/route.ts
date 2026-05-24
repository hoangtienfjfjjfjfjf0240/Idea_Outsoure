import { NextResponse } from "next/server";
import { extractDriveFolderId, getDriveFolder, listVideoFiles } from "@/lib/drive";
import { isoDate, isoWeek } from "@/lib/period";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type ImportBody = {
  folderUrlOrId?: string;
  projectId?: string;
};

export async function POST(request: Request) {
  try {
    const { folderUrlOrId, projectId } = await readJson<ImportBody>(request);
    if (!folderUrlOrId) return jsonError("folderUrlOrId is required");

    const driveFolderId = extractDriveFolderId(folderUrlOrId);
    const [folder, files] = await Promise.all([
      getDriveFolder(driveFolderId),
      listVideoFiles(driveFolderId)
    ]);

    const supabase = supabaseAdmin();
    const { data: folderRow, error: folderError } = await supabase
      .from("drive_folders")
      .upsert(
        {
          drive_folder_id: driveFolderId,
          project_id: projectId || null,
          name: folder.name ?? driveFolderId,
          path: folder.name ?? driveFolderId,
          source_type: "drive",
          period_date: isoDate(),
          period_week: isoWeek(),
          status: "imported"
        },
        { onConflict: "drive_folder_id" }
      )
      .select("*")
      .single();

    if (folderError) throw folderError;

    const rows = files
      .filter((file) => file.id && file.name)
      .map((file) => ({
        folder_id: folderRow.id,
        drive_file_id: file.id,
        name: file.name,
        mime_type: file.mimeType,
        size_bytes: file.size ? Number(file.size) : null,
        source_type: "drive"
      }));

    if (rows.length > 0) {
      const { error: videosError } = await supabase
        .from("videos")
        .upsert(rows, { onConflict: "folder_id,drive_file_id" });
      if (videosError) throw videosError;
    }

    return NextResponse.json({ folder: folderRow, importedVideos: rows.length });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Import failed", 500);
  }
}
