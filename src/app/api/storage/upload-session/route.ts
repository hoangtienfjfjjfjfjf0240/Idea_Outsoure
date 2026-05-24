import { NextResponse } from "next/server";
import { isoDate, isoWeek } from "@/lib/period";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type Body = {
  projectId?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
};

function safeFileName(name: string) {
  return name.replace(/[^\w.!$&'()+,;=@ -]/g, "_");
}

export async function POST(request: Request) {
  try {
    const body = await readJson<Body>(request);
    if (!body.projectId) return jsonError("projectId is required");
    if (!body.fileName) return jsonError("fileName is required");
    if (!body.mimeType?.startsWith("video/")) return jsonError("Only video files are supported");
    if (!body.sizeBytes || body.sizeBytes < 1) return jsonError("sizeBytes is required");

    const supabase = supabaseAdmin();
    const bucket = process.env.SUPABASE_INPUT_BUCKET || "creative-inputs";
    const { data: project, error: projectError } = await supabase
      .from("app_projects")
      .select("*")
      .eq("id", body.projectId)
      .single();
    if (projectError) throw projectError;

    const date = isoDate();
    const week = isoWeek();
    const folderKey = `${project.slug || project.id}/${date}`;
    const storagePath = `${folderKey}/${Date.now()}-${safeFileName(body.fileName)}`;

    const { data: folderRow, error: folderError } = await supabase
      .from("drive_folders")
      .upsert({
        project_id: project.id,
        drive_folder_id: `supabase:${folderKey}`,
        name: `${project.name} / ${date}`,
        path: folderKey,
        source_type: "supabase",
        period_date: date,
        period_week: week,
        status: "imported"
      }, { onConflict: "drive_folder_id" })
      .select("*")
      .single();
    if (folderError) throw folderError;

    const { data: signed, error: signedError } = await supabase.storage
      .from(bucket)
      .createSignedUploadUrl(storagePath, { upsert: true } as never);
    if (signedError) throw signedError;

    return NextResponse.json({
      bucket,
      storagePath,
      token: signed.token,
      signedUrl: signed.signedUrl,
      folder: folderRow
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to create Supabase upload session", 500);
  }
}
