import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { jsonError } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET() {
  noStore();
  try {
    const { data, error } = await supabaseAdmin()
      .from("jobs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;
    return NextResponse.json({ jobs: data ?? [] });
  } catch (error) {
    return NextResponse.json({
      jobs: [],
      localFallback: true,
      warning: error instanceof Error ? error.message : "Supabase unavailable, local resize jobs run immediately"
    });
  }
}
