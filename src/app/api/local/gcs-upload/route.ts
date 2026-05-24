import fsSync from "fs";
import fs from "fs/promises";
import path from "path";
import { google } from "googleapis";
import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/responses";
import { createResizeProgress, failResizeProgress, finishResizeProgress, updateResizeProgress } from "@/lib/resizeProgress";
import { readToolResizeSettings } from "@/lib/toolResizeSettings";

export const runtime = "nodejs";

type Body = {
  source?: "output" | "input";
  outputRoot?: string;
  inputFolders?: string[];
  appTag?: string;
  appTags?: string[];
  folderNames?: string[];
  uploadMetaGcs?: boolean;
  uploadGoogleGcs?: boolean;
  progressJobId?: string;
};

async function walkFiles(folder: string): Promise<string[]> {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(folder, entry.name);
    if (entry.isDirectory()) return walkFiles(fullPath);
    if (entry.isFile()) return [fullPath];
    return [];
  }));
  return files.flat();
}

async function immediateSubfolders(root: string) {
  const entries = await fs.readdir(root, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, entry.name));
}

async function uploadToGcs(input: { outputRoot: string; subfolders: string[]; appTag: string; bucket: string; credentialsPath: string }) {
  if (!input.bucket) throw new Error("Chưa cấu hình bucket GCS/NMS");
  if (!input.credentialsPath || !fsSync.existsSync(input.credentialsPath)) {
    throw new Error(`Không thấy file credentials GCS: ${input.credentialsPath || "-"}`);
  }

  const auth = new google.auth.GoogleAuth({
    keyFile: input.credentialsPath,
    scopes: ["https://www.googleapis.com/auth/devstorage.full_control"]
  });
  const storage = google.storage({ version: "v1", auth });
  const prefix = (input.appTag || "uploads").trim();
  const existing = await storage.objects.list({
    bucket: input.bucket,
    prefix: `${prefix}/`,
    maxResults: 1
  });
  if (!existing.data.items?.length) {
    throw new Error(`Không thấy prefix '${prefix}/' trong bucket ${input.bucket}`);
  }

  const links: string[] = [];
  for (const folder of input.subfolders) {
    const files = await walkFiles(folder);
    for (const file of files) {
      const rel = path.relative(input.outputRoot, file).replace(/\\/g, "/");
      await storage.objects.insert({
        bucket: input.bucket,
        name: `${prefix}/${rel}`,
        media: { body: fsSync.createReadStream(file) }
      });
    }
    const topName = path.basename(folder);
    links.push(`https://console.cloud.google.com/storage/browser/${input.bucket}/${prefix}/${topName}?project=_`);
  }
  return links;
}

export async function POST(request: Request) {
  let progressJobId: string | undefined;
  try {
    const body = await readJson<Body>(request);
    progressJobId = body.progressJobId;
    if (progressJobId) createResizeProgress(progressJobId, "Đang chuẩn bị upload GCS/NMS");
    const settings = readToolResizeSettings();
    const source = body.source ?? "output";
    const appTargets = body.appTags?.length
      ? body.appTags
      : body.appTag
        ? [body.appTag]
        : settings.config.selected_apps?.length
          ? settings.config.selected_apps
          : settings.config.move_destination
            ? [settings.config.move_destination]
            : [];
    if (!appTargets.length) return jsonError("Chưa chọn app UNC/NMS");

    const streams: Array<{ label: string; bucket: string; prefixFor: (tag: string) => string }> = [];
    const metaBucket = settings.config.gcs_streams?.Meta || settings.config.gcs_bucket_global || "";
    const googleBucket = settings.config.gcs_streams?.Google || "";
    const shouldUploadMetaGcs = body.uploadMetaGcs ?? (settings.config.use_meta !== false);
    const shouldUploadGoogleGcs = body.uploadGoogleGcs ?? Boolean(settings.config.use_google);
    if (shouldUploadMetaGcs && metaBucket) {
      streams.push({ label: "Meta", bucket: metaBucket, prefixFor: (tag) => tag });
    }
    if (shouldUploadGoogleGcs && googleBucket) {
      const parent = settings.config.gcs_google_parent_folder || "Application Tools T1";
      streams.push({ label: "YouTube", bucket: googleBucket, prefixFor: (tag) => `${parent}/${tag}` });
    }
    if (!streams.length) return jsonError("Chưa bật luồng Meta/Google hoặc chưa cấu hình bucket");

    const uploadRoots: Array<{ outputRoot: string; subfolders: string[] }> = [];
    if (source === "input") {
      const inputFolders = body.inputFolders?.length ? body.inputFolders : settings.config.input_folders ?? [];
      for (const folder of inputFolders) {
        if (!fsSync.existsSync(folder) || !fsSync.statSync(folder).isDirectory()) continue;
        uploadRoots.push({ outputRoot: path.dirname(folder), subfolders: [folder] });
      }
      if (!uploadRoots.length) return jsonError("Không tìm thấy input folder hợp lệ để Direct upload");
    } else {
      const outputRoot = body.outputRoot || settings.config.output_folder || "";
      if (!outputRoot || !fsSync.existsSync(outputRoot)) return jsonError("Output folder không tồn tại để Re-upload");
      const selectedNames = new Set((body.folderNames ?? []).filter(Boolean));
      const subfolders = (await immediateSubfolders(outputRoot))
        .filter((folder) => !selectedNames.size || selectedNames.has(path.basename(folder)));
      if (!subfolders.length) return jsonError("Không tìm thấy thư mục con trong output để Re-upload");
      uploadRoots.push({ outputRoot, subfolders });
    }

    const links: string[] = [];
    const uploadTotal = Math.max(appTargets.length * streams.length * uploadRoots.length, 1);
    let uploadDone = 0;
    for (const appTag of appTargets) {
      for (const stream of streams) {
        for (const root of uploadRoots) {
          updateResizeProgress(progressJobId, {
            percent: 5 + (uploadDone / uploadTotal) * 90,
            label: `Đang upload ${stream.label} GCS/NMS`,
            current: `${appTag} / ${path.basename(root.outputRoot)}`,
            completed: uploadDone,
            total: uploadTotal
          });
          const uploaded = await uploadToGcs({
            ...root,
            appTag: stream.prefixFor(appTag),
            bucket: stream.bucket,
            credentialsPath: settings.config.gcs_credentials_global || ""
          });
          links.push(...uploaded.map((link) => `${stream.label}: ${link}`));
          uploadDone += 1;
          updateResizeProgress(progressJobId, {
            percent: 5 + (uploadDone / uploadTotal) * 90,
            label: `Đang upload ${stream.label} GCS/NMS`,
            current: appTag,
            completed: uploadDone,
            total: uploadTotal
          });
        }
      }
    }
    finishResizeProgress(progressJobId, "Upload GCS/NMS hoàn tất");

    return NextResponse.json({
      source,
      appTags: appTargets,
      streams: streams.map((stream) => ({ label: stream.label, bucket: stream.bucket })),
      uploadedRoots: uploadRoots.map((root) => ({ outputRoot: root.outputRoot, subfolders: root.subfolders })),
      links
    });
  } catch (error) {
    failResizeProgress(progressJobId, error instanceof Error ? error.message : "Không thể upload GCS/NMS");
    return jsonError(error instanceof Error ? error.message : "Không thể upload GCS/NMS", 500);
  }
}
