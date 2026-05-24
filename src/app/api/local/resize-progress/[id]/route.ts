import { NextResponse } from "next/server";
import { jsonError } from "@/lib/responses";
import { getResizeProgress } from "@/lib/resizeProgress";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(_request: Request, context: { params: { id: string } }) {
  const progress = getResizeProgress(context.params.id);
  if (!progress) return jsonError("Không tìm thấy tiến trình resize", 404);
  return NextResponse.json(progress);
}
