import { createHash } from "crypto";
import fs from "fs/promises";
import path from "path";

const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"]);

export async function listLocalVideos(folderPath: string) {
  const root = path.resolve(folderPath);
  const stat = await fs.stat(root);
  if (!stat.isDirectory()) throw new Error("folderPath must be a directory");

  const files: Array<{
    id: string;
    name: string;
    local_path: string;
    size_bytes: number;
    mime_type: string;
  }> = [];

  async function walk(current: string) {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!entry.isFile() || !VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      const fileStat = await fs.stat(fullPath);
      const relative = path.relative(root, fullPath);
      files.push({
        id: createHash("sha1").update(fullPath).digest("hex"),
        name: relative,
        local_path: fullPath,
        size_bytes: fileStat.size,
        mime_type: "video/*"
      });
    }
  }

  await walk(root);
  return { root, files };
}
