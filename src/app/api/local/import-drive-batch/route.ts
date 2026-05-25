import path from "path";
import { NextResponse } from "next/server";
import { downloadDriveFile, extractDriveFolderId, getDriveFolder, listDriveFolders, listVideoFiles } from "@/lib/drive";
import { isoDate, isoWeek } from "@/lib/period";
import { jsonError, readJson } from "@/lib/responses";
import { localAddImportedFolder, localAddImportedVideos, localUpsertProject } from "@/lib/localStore";

type BatchEntry = {
  label?: string;
  link?: string;
};

type Body = {
  batchName?: string;
  folderLinks?: string[];
  items?: BatchEntry[];
  linksText?: string;
  dryRun?: boolean;
};

function safeSegment(value: string) {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").trim() || "Drive";
}

function parseEntries(body: Body) {
  const typedItems = (body.items ?? [])
    .map((item) => ({
      label: item.label?.trim() ?? "",
      link: item.link?.trim() ?? ""
    }))
    .filter((item) => item.link);

  const folderLinks = (body.folderLinks ?? [])
    .map((link) => ({ label: "", link: link.trim() }))
    .filter((item) => item.link);

  const textLinks = body.linksText
    ? body.linksText
        .split(/[\n,;]+/g)
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => {
          const [label, ...rest] = item.split("|");
          return {
            label: rest.length ? label.trim() : "",
            link: (rest.length ? rest.join("|") : label).trim()
          };
        })
        .filter((item) => item.link)
    : [];

  const merged = [...typedItems, ...folderLinks, ...textLinks];
  return Array.from(new Map(merged.map((item) => [item.link, item])).values());
}

async function resolveConceptFolders(driveFolderId: string) {
  const parentFolder = await getDriveFolder(driveFolderId);
  const [directVideos, childFolders] = await Promise.all([
    listVideoFiles(driveFolderId),
    listDriveFolders(driveFolderId)
  ]);

  const childConcepts = [];
  for (const childFolder of childFolders) {
    if (!childFolder.id) continue;
    const files = await listVideoFiles(childFolder.id);
    if (!files.length) continue;
    childConcepts.push({
      folder: childFolder,
      files
    });
  }

  if (childConcepts.length) return {
    parentFolder,
    concepts: childConcepts,
    mode: "child_folders"
  };

  return {
    parentFolder,
    concepts: directVideos.length ? [{ folder: parentFolder, files: directVideos }] : [],
    mode: "direct_videos"
  };
}

export async function POST(request: Request) {
  try {
    const body = await readJson<Body>(request);
    const entries = parseEntries(body);
    if (!entries.length) return jsonError("Cần ít nhất một link Drive folder");

    const batchName = body.batchName?.trim() || `Drive Batch ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`;
    const project = localUpsertProject(batchName, {
      subtitle: "Drive import -> resize/upload",
      nmsPath: batchName
    });

    const importRoot = path.join(process.cwd(), ".local-data", "imports", project.slug);
    const importedFolders: Array<{ id: string; name: string; driveFolderId: string; videoCount: number }> = [];
    const failures: Array<{ link: string; error: string }> = [];
    let importedVideos = 0;

    for (const [index, entry] of entries.entries()) {
      try {
        const driveFolderId = extractDriveFolderId(entry.link);
        const resolved = await resolveConceptFolders(driveFolderId);
        const sourceLabel = entry.label?.trim() || resolved.parentFolder.name || driveFolderId;

        if (!resolved.concepts.length) {
          failures.push({
            link: entry.link,
            error: "Folder Drive không có video trực tiếp hoặc video trong folder con"
          });
          continue;
        }

        for (const [conceptIndex, concept] of resolved.concepts.entries()) {
          if (!concept.folder.id) continue;
          const folderLabel = `${String(index + 1).padStart(2, "0")}-${String(conceptIndex + 1).padStart(2, "0")}-${safeSegment(concept.folder.name || sourceLabel)}`;
          const folderPath = path.join(importRoot, folderLabel);
          const localFolder = body.dryRun
            ? null
            : localAddImportedFolder({
                projectId: project.id,
                driveFolderId: concept.folder.id,
                name: folderLabel,
                path: folderPath,
                localPath: folderPath,
                periodDate: isoDate(),
                periodWeek: isoWeek(),
                sourceType: "drive_import",
                status: "imported"
              });

          const downloadedVideos: Array<{
            driveFileId: string;
            name: string;
            mimeType?: string | null;
            sizeBytes?: number | null;
            localPath: string;
            driveViewLink: string;
            drivePreviewLink: string;
          }> = [];

          for (const [fileIndex, file] of concept.files.entries()) {
            if (!file.id || !file.name) continue;
            const parsed = path.parse(file.name);
            const videoName = `${folderLabel}-${String(fileIndex + 1).padStart(2, "0")}-${safeSegment(parsed.name || file.name)}${parsed.ext || ".mp4"}`;
            const localPath = path.join(folderPath, videoName);
            if (!body.dryRun) await downloadDriveFile(file.id, localPath);
            downloadedVideos.push({
              driveFileId: file.id,
              name: videoName,
              mimeType: file.mimeType ?? "video/mp4",
              sizeBytes: file.size ? Number(file.size) : null,
              localPath,
              driveViewLink: `https://drive.google.com/file/d/${file.id}/view`,
              drivePreviewLink: `https://drive.google.com/file/d/${file.id}/preview`
            });
          }

          if (!body.dryRun && localFolder) {
            localAddImportedVideos({
              folderId: localFolder.id,
              videos: downloadedVideos
            });
          }

          importedVideos += downloadedVideos.length;
          importedFolders.push({
            id: localFolder?.id ?? concept.folder.id,
            name: localFolder?.name ?? folderLabel,
            driveFolderId: concept.folder.id,
            videoCount: downloadedVideos.length
          });
        }
      } catch (error) {
        failures.push({
          link: entry.link,
          error: error instanceof Error ? error.message : "Không thể tải folder Drive"
        });
      }
    }

    if (!importedFolders.length) {
      return jsonError(failures[0]?.error ?? "Không import được folder Drive nào", 500);
    }

    return NextResponse.json({
      project,
      importRoot,
      dryRun: Boolean(body.dryRun),
      importedFolders,
      importedVideos,
      failures
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to import drive batch", 500);
  }
}
