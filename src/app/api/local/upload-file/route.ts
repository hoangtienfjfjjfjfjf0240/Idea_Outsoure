import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { localAddUploadedVideo } from "@/lib/localStore";
import { jsonError } from "@/lib/responses";

export const runtime = "nodejs";

function safeFileName(name: string) {
  return name.replace(/[^\w.!$&'()+,;=@ -]/g, "_");
}

function isVideoFile(file: File) {
  if (file.type.startsWith("video/")) return true;
  return /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name);
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const projectId = String(form.get("projectId") ?? "");
    const file = form.get("file");
    if (!projectId) return jsonError("projectId is required");
    if (!(file instanceof File)) return jsonError("file is required");
    if (!isVideoFile(file)) return jsonError("Only video files are supported");

    const uploadDir = path.join(process.cwd(), ".local-data", "uploads", projectId, new Date().toISOString().slice(0, 10));
    await fs.mkdir(uploadDir, { recursive: true });
    const filename = `${Date.now()}-${safeFileName(file.name)}`;
    const localPath = path.join(uploadDir, filename);
    const buffer = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(localPath, buffer);

    const saved = localAddUploadedVideo({
      projectId,
      fileName: file.name,
      mimeType: file.type || "video/mp4",
      sizeBytes: file.size,
      localPath
    });

    return NextResponse.json(saved);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to upload local file", 500);
  }
}
