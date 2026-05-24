const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

const envPath = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.replace(/^\uFEFF/, "").match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
}

const projects = [
  { name: "Heart Rate 2", slug: "heart-rate-2", subtitle: "Hao gen", theme_color: "#6f5cff", display_order: 10, nms_path: "Heart Rate 2", baseline_total: 7, baseline_done: 6, baseline_failed: 1, baseline_created_date: "2026-05-14" },
  { name: "AI-Chat", slug: "ai-chat", theme_color: "#2e90fa", display_order: 20, nms_path: "AI-Chat", baseline_total: 19, baseline_done: 18, baseline_failed: 1, baseline_created_date: "2026-05-14" },
  { name: "Authen 1", slug: "authen-1", theme_color: "#14a46c", display_order: 30, nms_path: "Authen 1", baseline_total: 5, baseline_done: 5, baseline_failed: 0, baseline_created_date: "2026-05-07" },
  { name: "Heart Rate", slug: "heart-rate", theme_color: "#f59e0b", display_order: 40, nms_path: "Heart Rate", baseline_total: 114, baseline_done: 99, baseline_failed: 15, baseline_created_date: "2026-05-07" },
  { name: "QR Code", slug: "qr-code", theme_color: "#6f5cff", display_order: 50, nms_path: "QR Code", baseline_total: 36, baseline_done: 34, baseline_failed: 2, baseline_created_date: "2026-05-07" },
  { name: "Calories", slug: "calories", theme_color: "#2e90fa", display_order: 60, nms_path: "Calories", baseline_total: 2, baseline_done: 2, baseline_failed: 0, baseline_created_date: "2026-05-06" },
  { name: "Tuan Nguyen Vu Trong", slug: "tuan-nguyen-vu-trong", theme_color: "#14a46c", display_order: 70, nms_path: "Tuan Nguyen Vu Trong", baseline_total: 7, baseline_done: 7, baseline_failed: 0, baseline_created_date: "2026-05-04" },
  { name: "Calorie", slug: "calorie", theme_color: "#f59e0b", display_order: 80, nms_path: "Calorie", baseline_total: 5, baseline_done: 5, baseline_failed: 0, baseline_created_date: "2026-04-29" },
  { name: "Clean", slug: "clean", theme_color: "#6f5cff", display_order: 90, nms_path: "Clean", baseline_total: 77, baseline_done: 77, baseline_failed: 0, baseline_created_date: "2026-04-29" }
];

async function main() {
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { error } = await supabase.from("app_projects").upsert(projects, { onConflict: "slug" });
  if (error) {
    console.error(error.message);
    process.exit(1);
  }
  console.log(`Seeded ${projects.length} iCreative projects.`);
}

main();
