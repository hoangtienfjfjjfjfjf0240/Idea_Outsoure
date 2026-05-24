import fs from "fs";
import { Readable } from "stream";
import { NextResponse } from "next/server";
import { localGetVideo } from "@/lib/localStore";
import { jsonError } from "@/lib/responses";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: { id: string } }) {
  const video = localGetVideo(context.params.id);
  if (!video?.local_path || !fs.existsSync(video.local_path)) {
    return jsonError("Local video not found", 404);
  }

  const stat = fs.statSync(video.local_path);
  const range = request.headers.get("range");
  const contentType = video.mime_type || "video/mp4";

  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Number(match[2]) : stat.size - 1;
    const stream = fs.createReadStream(video.local_path, { start, end });
    return new NextResponse(Readable.toWeb(stream) as BodyInit, {
      status: 206,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Content-Length": String(end - start + 1),
        "Content-Type": contentType
      }
    });
  }

  const stream = fs.createReadStream(video.local_path);
  return new NextResponse(Readable.toWeb(stream) as BodyInit, {
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Length": String(stat.size),
      "Content-Type": contentType
    }
  });
}
