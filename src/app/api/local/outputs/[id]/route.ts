import fs from "fs";
import { Readable } from "stream";
import { NextResponse } from "next/server";
import { localGetResizeOutput } from "@/lib/localStore";
import { jsonError } from "@/lib/responses";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: { id: string } }) {
  const output = localGetResizeOutput(context.params.id);
  if (!output?.local_path || !fs.existsSync(output.local_path)) {
    return jsonError("Local output not found", 404);
  }

  const stat = fs.statSync(output.local_path);
  const range = request.headers.get("range");
  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Number(match[2]) : stat.size - 1;
    const stream = fs.createReadStream(output.local_path, { start, end });
    return new NextResponse(Readable.toWeb(stream) as BodyInit, {
      status: 206,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Content-Length": String(end - start + 1),
        "Content-Type": "video/mp4"
      }
    });
  }

  const stream = fs.createReadStream(output.local_path);
  return new NextResponse(Readable.toWeb(stream) as BodyInit, {
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Length": String(stat.size),
      "Content-Type": "video/mp4"
    }
  });
}
