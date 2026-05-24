import fs from "fs";
import path from "path";

export type ToolResizeConfig = {
  input_folders?: string[];
  output_folder?: string;
  mode?: "8_sizes" | "3_sizes" | "4_sizes_meta" | string;
  frames_output_folder?: string;
  bg_style?: "color" | "blur" | "none" | "scale_fill" | string;
  color_color?: string;
  blur_value?: string;
  move_option?: string;
  move_destination?: string;
  core_user?: string;
  user_email?: string;
  gcs_bucket_global?: string;
  gcs_credentials_global?: string;
  use_gcs?: boolean;
  gcs_streams?: Record<string, string>;
  gcs_google_parent_folder?: string;
  gcs_google_channels_list?: string[];
  selected_apps?: string[];
  use_meta?: boolean;
  use_google?: boolean;
};

export type ToolResizeApp = {
  name: string;
  folder: string;
  pinned: boolean;
  gcs_bucket?: string;
  gcs_credentials?: string;
  hasAsanaPat?: boolean;
};

export type ToolResizeSettings = {
  toolDir: string;
  config: ToolResizeConfig;
  apps: ToolResizeApp[];
  selectedApps: ToolResizeApp[];
  selectedApp?: ToolResizeApp | null;
  hasGcsCredentials: boolean;
};

const desktopToolDir = "C:\\Users\\Admin\\Desktop\\tool_resize";
const workspaceToolDir = path.join(process.cwd(), "tool_resize");
const defaultToolDir = fs.existsSync(desktopToolDir) ? desktopToolDir : workspaceToolDir;

function toolDir() {
  return process.env.TOOL_RESIZE_DIR || defaultToolDir;
}

function readJsonFile<T>(file: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function resolveExistingFile(value: string | undefined, root: string) {
  if (!value) return value;
  const candidates = [value, path.join(root, path.basename(value))];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? value;
}

export function modeToPresets(mode?: string) {
  if (mode === "3_sizes") return ["_916", "_169", "_11"];
  if (mode === "4_sizes_meta") return ["_34", "_916", "_45", "_11"];
  return ["_11", "_23", "_32", "_34", "_43", "_45", "_169", "_916"];
}

export function readToolResizeSettings(): ToolResizeSettings {
  const root = toolDir();
  const fallbackConfig = root !== workspaceToolDir ? readJsonFile<ToolResizeConfig>(path.join(workspaceToolDir, "config.json"), {}) : {};
  const primaryConfig = readJsonFile<ToolResizeConfig>(path.join(root, "config.json"), {});
  const rawConfig: ToolResizeConfig = {
    ...fallbackConfig,
    ...primaryConfig,
    gcs_streams: primaryConfig.gcs_streams ?? fallbackConfig.gcs_streams,
    selected_apps: primaryConfig.selected_apps ?? fallbackConfig.selected_apps
  };
  const streams = rawConfig.gcs_streams ?? {};
  const metaBucket = streams.Meta || streams["NMS Luồng 1"] || rawConfig.gcs_bucket_global || "";
  const googleBucket = streams.Google || streams["NMS Luồng 2"] || "";
  const config: ToolResizeConfig = {
    ...rawConfig,
    gcs_streams: {
      Meta: metaBucket,
      Google: googleBucket
    },
    gcs_bucket_global: metaBucket,
    gcs_google_parent_folder: rawConfig.gcs_google_parent_folder ?? "Application Tools T1",
    gcs_google_channels_list: rawConfig.gcs_google_channels_list ?? ["Application Tools T1", "Application Review"],
    selected_apps: rawConfig.selected_apps ?? (rawConfig.move_destination ? [rawConfig.move_destination] : []),
    use_meta: rawConfig.use_meta ?? true,
    use_google: rawConfig.use_google ?? false,
    gcs_credentials_global: resolveExistingFile(rawConfig.gcs_credentials_global, root)
  };
  const fallbackCustomLinks = root !== workspaceToolDir
    ? readJsonFile<Record<string, { folder?: string; pinned?: boolean; gcs_bucket?: string; gcs_credentials?: string; asana_pat?: string }>>(
      path.join(workspaceToolDir, "custom_links.json"),
      {}
    )
    : {};
  const primaryCustomLinks = readJsonFile<Record<string, { folder?: string; pinned?: boolean; gcs_bucket?: string; gcs_credentials?: string; asana_pat?: string }>>(
    path.join(root, "custom_links.json"),
    {}
  );
  const customLinks = { ...fallbackCustomLinks, ...primaryCustomLinks };
  const apps = Object.entries(customLinks)
    .map(([name, value]) => ({
      name,
      folder: value.folder ?? "",
      pinned: Boolean(value.pinned),
      gcs_bucket: value.gcs_bucket,
      gcs_credentials: resolveExistingFile(value.gcs_credentials, root),
      hasAsanaPat: Boolean(value.asana_pat)
    }))
    .sort((left, right) => Number(right.pinned) - Number(left.pinned) || left.name.localeCompare(right.name));
  const selectedApps = apps.filter((app) => config.selected_apps?.includes(app.name));
  const selectedApp = selectedApps[0] ?? apps.find((app) => app.name === config.move_destination) ?? null;

  return {
    toolDir: root,
    config,
    apps,
    selectedApps,
    selectedApp,
    hasGcsCredentials: Boolean(config.gcs_credentials_global && fs.existsSync(config.gcs_credentials_global))
  };
}
