import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { cleanupExpiredSupabaseTempUploads, supabaseTempRetentionDays } from "@/lib/supabaseTempStorage";

type Body = {
  folderId?: string;
  bucket?: string;
  storagePath?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
};

export async function POST(request: Request) {
  try {
    const { folderId, bucket, storagePath, fileName, mimeType, sizeBytes } = await readJson<Body>(request);
    if (!folderId) return jsonError("folderId is required");
    if (!bucket || !storagePath || !fileName) return jsonError("Uploaded Supabase storage metadata is required");

    const supabase = supabaseAdmin();
    const retentionDays = supabaseTempRetentionDays();
    const { data: signed } = await supabase.storage.from(bucket).createSignedUrl(storagePath, 60 * 60 * 24 * retentionDays);
    const { data, error } = await supabase
      .from("videos")
      .upsert({
        folder_id: folderId,
        drive_file_id: storagePath,
        name: fileName,
        mime_type: mimeType ?? "video/*",
        size_bytes: sizeBytes ?? null,
        source_type: "supabase",
        drive_view_link: signed?.signedUrl ?? null,
        drive_preview_link: signed?.signedUrl ?? null,
        thumbnail_url: null,
        scan_status: "not_scanned",
        approval_status: "pending",
        manual_status: "pending"
      }, { onConflict: "folder_id,drive_file_id" })
      .select("*")
      .single();

    if (error) throw error;
    const cleanup = await cleanupExpiredSupabaseTempUploads(supabase, { bucket, retentionDays });
    return NextResponse.json({ video: data, tempRetentionDays: retentionDays, cleanup });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to save uploaded video", 500);
  }
}
