import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type Body = {
  folderId?: string;
  file?: {
    id?: string;
    name?: string;
    mimeType?: string;
    size?: string | number;
    webViewLink?: string;
    thumbnailLink?: string;
  };
};

export async function POST(request: Request) {
  try {
    const { folderId, file } = await readJson<Body>(request);
    if (!folderId) return jsonError("folderId is required");
    if (!file?.id || !file.name) return jsonError("Uploaded Drive file metadata is required");

    const { data, error } = await supabaseAdmin()
      .from("videos")
      .upsert({
        folder_id: folderId,
        drive_file_id: file.id,
        name: file.name,
        mime_type: file.mimeType ?? "video/*",
        size_bytes: file.size ? Number(file.size) : null,
        source_type: "drive",
        drive_view_link: file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view`,
        drive_preview_link: `https://drive.google.com/file/d/${file.id}/preview`,
        thumbnail_url: file.thumbnailLink ?? null,
        scan_status: "not_scanned",
        approval_status: "pending",
        manual_status: "pending"
      }, { onConflict: "folder_id,drive_file_id" })
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ video: data });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to save uploaded video", 500);
  }
}
