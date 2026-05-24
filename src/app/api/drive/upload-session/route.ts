import { NextResponse } from "next/server";
import { createDriveUploadSession, findOrCreateDriveFolder } from "@/lib/drive";
import { isoDate, isoWeek } from "@/lib/period";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type Body = {
  projectId?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
};

export async function POST(request: Request) {
  try {
    const body = await readJson<Body>(request);
    if (!body.projectId) return jsonError("projectId is required");
    if (!body.fileName) return jsonError("fileName is required");
    if (!body.mimeType?.startsWith("video/")) return jsonError("Only video files are supported");
    if (!body.sizeBytes || body.sizeBytes < 1) return jsonError("sizeBytes is required");

    const supabase = supabaseAdmin();
    const { data: project, error: projectError } = await supabase
      .from("app_projects")
      .select("*")
      .eq("id", body.projectId)
      .single();
    if (projectError) throw projectError;

    const rootFolderId =
      project.drive_input_folder_id ||
      process.env.GOOGLE_DRIVE_INPUT_ROOT_FOLDER_ID ||
      process.env.GOOGLE_DRIVE_OUTPUT_FOLDER_ID;
    if (!rootFolderId) throw new Error("Missing project Drive input folder or GOOGLE_DRIVE_INPUT_ROOT_FOLDER_ID");

    const date = isoDate();
    const week = isoWeek();
    const projectDriveFolder = await findOrCreateDriveFolder(rootFolderId, project.slug || project.name);
    if (!projectDriveFolder.id) throw new Error("Failed to create project Drive folder");
    const dateDriveFolder = await findOrCreateDriveFolder(projectDriveFolder.id, date);
    if (!dateDriveFolder.id) throw new Error("Failed to create daily Drive folder");

    const { data: folderRow, error: folderError } = await supabase
      .from("drive_folders")
      .upsert({
        project_id: project.id,
        drive_folder_id: dateDriveFolder.id,
        name: `${project.name} / ${date}`,
        path: `${project.name}/${date}`,
        source_type: "drive",
        period_date: date,
        period_week: week,
        status: "imported"
      }, { onConflict: "drive_folder_id" })
      .select("*")
      .single();
    if (folderError) throw folderError;

    const uploadUrl = await createDriveUploadSession({
      folderId: dateDriveFolder.id,
      fileName: body.fileName,
      mimeType: body.mimeType,
      sizeBytes: body.sizeBytes
    });

    return NextResponse.json({ uploadUrl, folder: folderRow, driveFolderId: dateDriveFolder.id });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to create upload session", 500);
  }
}
