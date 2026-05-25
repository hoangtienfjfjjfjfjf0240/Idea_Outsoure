"use client";

import { useEffect, useMemo, useState } from "react";
import { StatusPill } from "@/components/StatusPill";
import { useAuth } from "@/components/AuthContext";

type Rule = {
  id?: string;
  name: string;
  rule_type: string;
  config_json: Record<string, unknown>;
  enabled: boolean;
};

function fieldValue(rule: Rule, key: string) {
  const value = rule.config_json?.[key];
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "true" : "false";
  return value == null ? "" : String(value);
}

function groupName(rule: Rule) {
  if (rule.rule_type.startsWith("video_")) return "Hình ảnh và bố cục";
  if (rule.rule_type.startsWith("audio_") || rule.config_json?.category === "audio_mix") return "Âm thanh";
  if (rule.config_json?.category === "text_sub") return "Text và sub";
  if (rule.config_json?.category === "final_safezone") return "Final check";
  return "Review thủ công";
}

function ruleNote(rule: Rule) {
  if (rule.rule_type === "video_resolution") return "Tự động kiểm tra độ phân giải tối thiểu 720p, ưu tiên base 1080p.";
  if (rule.rule_type === "video_codec") return "Tự động kiểm tra container MP4 và codec H.264.";
  if (rule.rule_type === "video_fps") return "Tự động kiểm tra FPS trong ngưỡng cho phép quanh 30fps.";
  if (rule.rule_type === "video_bitrate") return "Tự động kiểm tra bitrate trong ngưỡng 6-8 Mbps.";
  if (rule.rule_type === "audio_required") return "Tự động kiểm tra video có stream âm thanh.";
  if (rule.rule_type === "audio_channels") return "Tự động kiểm tra stereo hoặc số kênh tối thiểu.";
  return "Mục này cần người QC xem video và đánh dấu Win, Fail hoặc Cần sửa.";
}

export default function ChecklistPage() {
  const { permissions } = useAuth();
  const canEditChecklist = permissions.canManageChecklist;
  const [rules, setRules] = useState<Rule[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    const res = await fetch("/api/checklist-rules", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Không thể tải checklist");
    setRules(json.rules);
  }

  useEffect(() => {
    load().catch((error) => setMessage(error.message));
  }, []);

  const groupedRules = useMemo(() => {
    const groups: Record<string, Rule[]> = {};
    for (const rule of rules) {
      const group = groupName(rule);
      groups[group] = [...(groups[group] ?? []), rule];
    }
    return groups;
  }, [rules]);

  function updateConfig(index: number, key: string, rawValue: string) {
    setRules((current) => current.map((rule, ruleIndex) => {
      if (ruleIndex !== index) return rule;
      let value: unknown = rawValue;
      if (["min", "max", "min_width", "min_height", "min_short_edge", "base_short_edge", "max_bytes", "min_bps", "max_bps", "min_channels", "target_db", "preferred_width", "preferred_height", "max_wait_seconds"].includes(key)) {
        value = rawValue === "" ? null : Number(rawValue);
      }
      if (key === "warn_only" || key === "required") value = rawValue === "true";
      if (key === "allowed") value = rawValue.split(",").map((item) => item.trim()).filter(Boolean);
      return { ...rule, config_json: { ...rule.config_json, [key]: value } };
    }));
  }

  async function save() {
    if (!canEditChecklist) {
      setMessage("Chỉ Admin mới được sửa checklist.");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch("/api/checklist-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rules })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Không thể lưu checklist");
      setRules(json.rules);
      setMessage("Đã lưu checklist.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể lưu checklist");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="project-header">
        <div>
          <h1>Checklist QC video creative</h1>
          <p>Các rule tự động sẽ được dùng khi bấm Scan checklist. Các mục cần cảm quan vẫn để người QC xác nhận trong màn preview video.</p>
        </div>
        <button className="primary" onClick={save} disabled={loading || !canEditChecklist}>
          {loading ? "Đang lưu..." : "Lưu checklist"}
        </button>
      </div>

      {message ? <p className={`message ${message.toLowerCase().includes("không thể") ? "error" : ""}`}>{message}</p> : null}

      {Object.entries(groupedRules).map(([group, groupRules]) => (
        <section className="section rule-section" key={group}>
          <div className="section-head">
            <div>
              <h2>{group}</h2>
              <p>{groupRules.filter((rule) => rule.enabled).length}/{groupRules.length} rule đang bật.</p>
            </div>
          </div>
          <div className="rule-grid">
            {groupRules.map((rule) => {
              const index = rules.findIndex((item) => item === rule);
              return (
                <article className="rule-card" key={rule.id ?? rule.rule_type}>
                  <div className="rule-card-head">
                    <div>
                      <h3>{rule.name}</h3>
                      <small>{ruleNote(rule)}</small>
                    </div>
                    <label className="toggle-line">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        disabled={!canEditChecklist}
                        onChange={(event) => setRules((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, enabled: event.target.checked } : item))}
                      />
                      <StatusPill value={rule.enabled ? "enabled" : "disabled"} />
                    </label>
                  </div>
                  <details>
                    <summary className="action-label">Cấu hình nâng cao</summary>
                    <div className="rule-config">
                      {Object.keys(rule.config_json ?? {}).map((key) => (
                        <label key={key}>
                          {key}
                          <input value={fieldValue(rule, key)} disabled={!canEditChecklist} onChange={(event) => updateConfig(index, key, event.target.value)} />
                        </label>
                      ))}
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {!rules.length ? (
        <section className="section empty-state">
          <strong>Chưa có checklist</strong>
          <p>Không đọc được rule từ local hoặc Supabase.</p>
        </section>
      ) : null}
    </>
  );
}
