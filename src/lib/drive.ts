import fs from "fs/promises";
import { createWriteStream, existsSync } from "fs";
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

  if (clientId && clientSecret && refreshToken) {
    const auth = new google.auth.OAuth2(clientId, clientSecret);
    auth.setCredentials({ refresh_token: refreshToken });
    return google.drive({ version: "v3", auth });
  }

  const keyFile = driveServiceAccountPath();
  if (!keyFile) throw new Error("Missing Google Drive OAuth variables or service account JSON");

  const auth = new google.auth.GoogleAuth({
    keyFile,
    scopes: ["https://www.googleapis.com/auth/drive"]
  });
  return google.drive({ version: "v3", auth });
}

export function driveAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (clientId && clientSecret && refreshToken) {
    const auth = new google.auth.OAuth2(clientId, clientSecret);
    auth.setCredentials({ refresh_token: refreshToken });
    return auth;
  }

  const keyFile = driveServiceAccountPath();
  if (!keyFile) throw new Error("Missing Google Drive OAuth variables or service account JSON");

  return new google.auth.GoogleAuth({
    keyFile,
    scopes: ["https://www.googleapis.com/auth/drive"]
  });
}

function driveServiceAccountPath() {
  const candidates = [
    process.env.GOOGLE_DRIVE_CREDENTIALS_PATH,
    process.env.GOOGLE_APPLICATION_CREDENTIALS,
    path.join(process.cwd(), "tool_resize", "config222.json")
  ].filter(Boolean) as string[];

  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

async function driveAccessToken() {
  const auth = driveAuthClient();
  const result = await auth.getAccessToken();
  const token = typeof result === "string" ? result : result?.token;
  if (!token) throw new Error("Failed to get Google Drive access token");
  return token;
}

export function isVideoMimeType(mimeType?: string | null) {
  return Boolean(mimeType?.startsWith("video/"));
}

export async function getDriveFolder(folderId: string) {
  const drive = driveClient();
  const res = await drive.files.get({
    fileId: folderId,
    fields: "id,name,mimeType,webViewLink",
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

export async function listDriveFolders(folderId: string) {
  const drive = driveClient();
  const folders: Array<{
    id?: string | null;
    name?: string | null;
    mimeType?: string | null;
    webViewLink?: string | null;
  }> = [];
  let pageToken: string | undefined;

  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType,webViewLink)",
      orderBy: "name_natural",
      pageSize: 1000,
      pageToken,
      includeItemsFromAllDrives: true,
      supportsAllDrives: true
    });

    folders.push(...(res.data.files ?? []));
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);

  return folders;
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
  const token = await driveAccessToken();

  const response = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink,thumbnailLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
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
  const token = await driveAccessToken();

  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`, {
    headers: {
      Authorization: `Bearer ${token}`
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
