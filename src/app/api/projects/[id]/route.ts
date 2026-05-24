import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { localGetProjectDetail } from "@/lib/localStore";
import { jsonError } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(_request: Request, context: { params: { id: string } }) {
  noStore();
  try {
    const supabase = supabaseAdmin();
    const { data: project, error: projectError } = await supabase
      .from("app_projects")
      .select("*")
      .eq("id", context.params.id)
      .single();

    if (projectError) throw projectError;

    const { data: folders, error: foldersError } = await supabase
      .from("drive_folders")
      .select("*, videos(*)")
      .eq("project_id", context.params.id)
      .order("created_at", { ascending: false });

    if (foldersError) throw foldersError;
    return NextResponse.json({ project, folders: folders ?? [] });
  } catch (error) {
    const detail = localGetProjectDetail(context.params.id);
    if (detail) {
      return NextResponse.json({
        project: detail.project,
        folders: detail.folders,
        localFallback: true,
        warning: error instanceof Error ? error.message : "Supabase unavailable, using local fallback"
      });
    }
    return jsonError(error instanceof Error ? error.message : "Failed to load project", 500);
  }
}
