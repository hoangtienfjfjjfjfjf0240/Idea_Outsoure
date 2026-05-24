import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { localChecklistRules, saveLocalChecklistRules } from "@/lib/checklist";
import { jsonError, readJson } from "@/lib/responses";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type RuleInput = {
  id?: string;
  name: string;
  rule_type: string;
  config_json: Record<string, unknown>;
  enabled: boolean;
};

const activeVisualRuleTypes = new Set(["visual_stutter", "visual_black_flash"]);

function visualOnly<T extends { rule_type: string }>(rules: T[]) {
  const visualRules = rules.filter((rule) => activeVisualRuleTypes.has(rule.rule_type));
  return visualRules.length ? visualRules : localChecklistRules();
}

export async function GET() {
  noStore();
  try {
    const { data, error } = await supabaseAdmin()
      .from("checklist_rules")
      .select("*")
      .order("created_at");
    if (error) throw error;
    return NextResponse.json({ rules: visualOnly(data ?? []) });
  } catch (error) {
    return NextResponse.json({
      rules: localChecklistRules(),
      localFallback: true,
      warning: error instanceof Error ? error.message : "Supabase unavailable, using local checklist"
    });
  }
}

export async function POST(request: Request) {
  let fallbackRules: RuleInput[] = [];
  try {
    const { rules } = await readJson<{ rules?: RuleInput[] }>(request);
    if (!rules?.length) return jsonError("rules is required");
    fallbackRules = visualOnly(rules) as RuleInput[];

    const { data, error } = await supabaseAdmin()
      .from("checklist_rules")
      .upsert(fallbackRules, { onConflict: "id" })
      .select("*");

    if (error) throw error;
    return NextResponse.json({ rules: visualOnly(data ?? []) });
  } catch (error) {
    if (fallbackRules.length) {
      return NextResponse.json({
        rules: saveLocalChecklistRules(fallbackRules),
        localFallback: true,
        warning: error instanceof Error ? error.message : "Supabase unavailable, saved local checklist"
      });
    }
    return jsonError(error instanceof Error ? error.message : "Failed to save checklist rules", 500);
  }
}
