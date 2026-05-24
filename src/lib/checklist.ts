import fs from "fs";
import path from "path";

export type ChecklistRule = {
  id?: string;
  name: string;
  rule_type: string;
  config_json: Record<string, unknown>;
  enabled: boolean;
};

export const defaultChecklistRules: ChecklistRule[] = [
  {
    id: "visual-stutter-freeze",
    name: "Giật hình / đứng hình",
    rule_type: "visual_stutter",
    enabled: true,
    config_json: { freeze_seconds: 0.35, noise_db: -60 }
  },
  {
    id: "visual-black-flash",
    name: "Chớp đen / black flash",
    rule_type: "visual_black_flash",
    enabled: true,
    config_json: { min_black_seconds: 0.06, picture_threshold: 0.1, pixel_threshold: 0.1 }
  }
];

const activeVisualRuleTypes = new Set(["visual_stutter", "visual_black_flash"]);

function checklistPath() {
  return path.join(process.cwd(), ".local-data", "checklist-rules.json");
}

function readLocalRulesFile() {
  const file = checklistPath();
  if (!fs.existsSync(file)) return null;
  try {
    const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw) as { rules?: ChecklistRule[] };
    return parsed.rules?.length ? parsed.rules : null;
  } catch {
    return null;
  }
}

export function localChecklistRules() {
  const saved = readLocalRulesFile();
  if (!saved) return defaultChecklistRules;
  const visualRules = saved.filter((rule) => activeVisualRuleTypes.has(rule.rule_type));
  return visualRules.length ? visualRules : defaultChecklistRules;
}

export function saveLocalChecklistRules(rules: ChecklistRule[]) {
  const file = checklistPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ rules }, null, 2), "utf8");
  return rules;
}
