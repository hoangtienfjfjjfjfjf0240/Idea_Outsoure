import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { readToolResizeSettings } from "@/lib/toolResizeSettings";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET() {
  noStore();
  const settings = readToolResizeSettings();
  return NextResponse.json({
    toolDir: settings.toolDir,
    config: {
      input_folders: settings.config.input_folders ?? [],
      output_folder: settings.config.output_folder ?? "",
      frames_output_folder: settings.config.frames_output_folder ?? "",
      mode: settings.config.mode ?? "8_sizes",
      bg_style: settings.config.bg_style ?? "color",
      color_color: settings.config.color_color ?? "#FEFBE7",
      blur_value: settings.config.blur_value ?? "30",
      move_option: settings.config.move_option ?? "copy",
      move_destination: settings.config.move_destination ?? "",
      user_email: settings.config.user_email ?? "",
      gcs_bucket_global: settings.config.gcs_bucket_global ?? "",
      gcs_credentials_global: settings.config.gcs_credentials_global ?? "",
      use_gcs: Boolean(settings.config.use_gcs),
      gcs_streams: settings.config.gcs_streams ?? {},
      gcs_google_parent_folder: settings.config.gcs_google_parent_folder ?? "",
      gcs_google_channels_list: settings.config.gcs_google_channels_list ?? [],
      selected_apps: settings.config.selected_apps ?? [],
      use_meta: Boolean(settings.config.use_meta),
      use_google: Boolean(settings.config.use_google)
    },
    apps: settings.apps,
    selectedApps: settings.selectedApps,
    selectedApp: settings.selectedApp,
    hasGcsCredentials: settings.hasGcsCredentials
  });
}
