import fs from "fs/promises";
import { createWriteStream } from "fs";
import { google } from "googleapis";
import path from "path";
import { Readable } from "stream";

export function extractDriveFolderId(input: string) {
  const trimmed = input.trim();
  const foldersMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (foldersMatch?.[1]) return foldersMatch[1];

  const idParam = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParam?.[1]) return idParam[1];

  return trimmed;
}

export function driveClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Missing Google Drive OAuth environment variables");
  }

  const auth = new google.auth.OAuth2(clientId, clientSecret);
  auth.setCredentials({ refresh_token: refreshToken });
  return google.drive({ version: "v3", auth });
}

export function driveAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Missing Google Drive OAuth environment variables");
  }

  const auth = new google.auth.OAuth2(clientId, clientSecret);
  auth.setCredentials({ refresh_token: refreshToken });
  return auth;
}

export function isVideoMimeType(mimeType?: string | null) {
  return Boolean(mimeType?.startsWith("video/"));
}

export async function getDriveFolder(folderId: string) {
  const drive = driveClient();
  const res = await drive.files.get({
    fileId: folderId,
    fields: "id,name,mimeType",
    supportsAllDrives: true
  });
  return res.data;
}

export async function listVideoFiles(folderId: string) {
  const drive = driveClient();
  const files: Array<{
    id?: string | null;
    name?: string | null;
    mimeType?: string | null;
    size?: string | null;
  }> = [];
  let pageToken: string | undefined;

  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType,size)",
      pageSize: 1000,
      pageToken,
      includeItemsFromAllDrives: true,
      supportsAllDrives: true
    });

    files.push(...(res.data.files ?? []).filter((file) => isVideoMimeType(file.mimeType)));
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);

  return files;
}

export async function findOrCreateDriveFolder(parentId: string, name: string) {
  const drive = driveClient();
  const escaped = name.replace(/'/g, "\\'");
  const existing = await drive.files.list({
    q: `'${parentId}' in parents and name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: "files(id,name)",
    pageSize: 1,
    includeItemsFromAllDrives: true,
    supportsAllDrives: true
  });

  const found = existing.data.files?.[0];
  if (found?.id) return found;

  const created = await drive.files.create({
    requestBody: {
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: [parentId]
    },
    fields: "id,name",
    supportsAllDrives: true
  });
  return created.data;
}

export async function createDriveUploadSession(input: {
  folderId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}) {
  const auth = driveAuthClient();
  const token = await auth.getAccessToken();
  if (!token.token) throw new Error("Failed to get Google Drive access token");

  const response = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink,thumbnailLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token.token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": input.mimeType,
        "X-Upload-Content-Length": String(input.sizeBytes)
      },
      body: JSON.stringify({
        name: input.fileName,
        mimeType: input.mimeType,
        parents: [input.folderId]
      })
    }
  );

  if (!response.ok) {
    throw new Error(`Failed to create Drive upload session: ${await response.text()}`);
  }

  const uploadUrl = response.headers.get("location");
  if (!uploadUrl) throw new Error("Google Drive did not return an upload URL");
  return uploadUrl;
}

export async function downloadDriveFile(fileId: string, destination: string) {
  const auth = driveAuthClient();
  const token = await auth.getAccessToken();
  if (!token.token) throw new Error("Failed to get Google Drive access token");

  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`, {
    headers: {
      Authorization: `Bearer ${token.token}`
    }
  });

  if (!response.ok || !response.body) {
    throw new Error(`Failed to download Drive file: ${await response.text()}`);
  }

  await fs.mkdir(path.dirname(destination), { recursive: true });
  await new Promise<void>((resolve, reject) => {
    const stream = createWriteStream(destination);
    const readable = Readable.fromWeb(response.body as any);
    const cleanup = (error?: Error) => {
      stream.destroy();
      readable.destroy();
      if (error) reject(error);
      else resolve();
    };
    stream.on("finish", () => cleanup());
    stream.on("error", (error) => cleanup(error));
    readable.on("error", (error) => cleanup(error));
    readable.pipe(stream);
  });
}
