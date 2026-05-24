import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { jsonError } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(_request: Request, context: { params: { id: string } }) {
  noStore();
  try {
    const supabase = supabaseAdmin();
    const { data: job, error: jobError } = await supabase
      .from("jobs")
      .select("*")
      .eq("id", context.params.id)
      .single();

    if (jobError) throw jobError;

    const [{ data: items, error: itemsError }, { data: outputs, error: outputsError }] = await Promise.all([
      supabase.from("job_items").select("*, videos(name, drive_file_id)").eq("job_id", context.params.id).order("created_at"),
      supabase.from("resize_outputs").select("*, videos(name)").eq("job_id", context.params.id).order("created_at")
    ]);

    if (itemsError) throw itemsError;
    if (outputsError) throw outputsError;

    return NextResponse.json({ job, items: items ?? [], outputs: outputs ?? [] });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to load job", 500);
  }
}
