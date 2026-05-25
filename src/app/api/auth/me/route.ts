import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { normalizeRole } from "@/lib/auth";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization") ?? request.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";

  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = supabaseAdmin();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const metadata = data.user.user_metadata ?? {};
  const fullName = String(metadata.full_name ?? metadata.name ?? data.user.email?.split("@")[0] ?? "Người dùng");
  const role = normalizeRole(metadata.role ?? data.user.app_metadata?.role);

  return NextResponse.json({
    user: {
      id: data.user.id,
      email: data.user.email ?? null,
      fullName,
      role,
      metadata
    }
  });
}
