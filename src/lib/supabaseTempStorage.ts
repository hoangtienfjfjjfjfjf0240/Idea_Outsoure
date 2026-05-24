import fs from "fs/promises";
import path from "path";
import type { SupabaseClient } from "@supabase/supabase-js";

export const DEFAULT_TEMP_RETENTION_DAYS = 7;

export function supabaseInputBucket() {
  return process.env.SUPABASE_INPUT_BUCKET || "creative-inputs";
}

export function supabaseTempRetentionDays() {
  const value = Number(process.env.SUPABASE_INPUT_RETENTION_DAYS);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : DEFAULT_TEMP_RETENTION_DAYS;
}

export function retentionCutoffDate(days = supabaseTempRetentionDays()) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export async function downloadSupabaseTempFile(
  supabase: SupabaseClient,
  storagePath: string,
  destination: string,
  bucket = supabaseInputBucket()
) {
  const { data, error } = await supabase.storage.from(bucket).download(storagePath);
  if (error) throw error;
  const arrayBuffer = await data.arrayBuffer();
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, Buffer.from(arrayBuffer));
}

export async function cleanupExpiredSupabaseTempUploads(
  supabase: SupabaseClient,
  options: { retentionDays?: number; bucket?: string; limit?: number } = {}
) {
  const retentionDays = options.retentionDays ?? supabaseTempRetentionDays();
  const bucket = options.bucket ?? supabaseInputBucket();
  const cutoff = retentionCutoffDate(retentionDays);
  const limit = options.limit ?? 500;

  const { data: expiredVideos, error } = await supabase
    .from("videos")
    .select("id, drive_file_id")
    .eq("source_type", "supabase")
    .lt("created_at", cutoff)
    .limit(limit);

  if (error) throw error;
  const rows = expiredVideos ?? [];
  const storagePaths = rows.map((row) => row.drive_file_id).filter((item): item is string => Boolean(item));

  if (storagePaths.length) {
    const { error: removeError } = await supabase.storage.from(bucket).remove(storagePaths);
    if (removeError) throw removeError;
  }

  if (rows.length) {
    const { error: updateError } = await supabase
      .from("videos")
      .update({
        source_type: "supabase_expired",
        drive_view_link: null,
        drive_preview_link: null
      })
      .in("id", rows.map((row) => row.id));
    if (updateError) throw updateError;
  }

  return {
    expiredVideos: rows.length,
    deletedFiles: storagePaths.length,
    retentionDays,
    cutoff
  };
}
