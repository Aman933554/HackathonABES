"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Plug, Shield, User } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";

interface IntegrationStatus {
  provider: "jira" | "azure_devops" | "notion" | "slack";
  is_enabled: boolean;
  credentials_configured: boolean;
  last_synced_at: string | null;
}

const PROVIDER_META: Record<string, { name: string; fields: Array<{ key: string; label: string; placeholder: string }> }> = {
  jira: {
    name: "Jira Cloud",
    fields: [
      { key: "base_url", label: "Jira Base URL", placeholder: "https://your-org.atlassian.net" },
      { key: "email", label: "Account Email", placeholder: "pm@company.com" },
      { key: "api_token", label: "API Token", placeholder: "Enter Jira API token" },
    ],
  },
  azure_devops: {
    name: "Azure DevOps",
    fields: [
      { key: "org_url", label: "Organization URL", placeholder: "https://dev.azure.com/your-org" },
      { key: "pat", label: "Personal Access Token (PAT)", placeholder: "Enter PAT" },
    ],
  },
  notion: {
    name: "Notion Databases",
    fields: [
      { key: "api_key", label: "Internal Integration Token", placeholder: "secret_..." },
      { key: "database_id", label: "Tasks Database ID", placeholder: "32-char database ID" },
    ],
  },
  slack: {
    name: "Slack Incoming Webhook",
    fields: [{ key: "webhook_url", label: "Webhook URL", placeholder: "https://hooks.slack.com/services/..." }],
  },
};

export default function IntegrationsAndSettingsPage() {
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();

  const [integrations, setIntegrations] = useState<IntegrationStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingProv, setEditingProv] = useState<string | null>(null);
  const [formConfig, setFormConfig] = useState<Record<string, string>>({});

  // Profile
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [prefLang, setPrefLang] = useState(user?.preferred_language || "en");
  const [savingProfile, setSavingProfile] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiRequest<IntegrationStatus[]>("/api/integrations");
      setIntegrations(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveIntegration = async (provider: string) => {
    try {
      await apiRequest(`/api/integrations/${provider}`, {
        method: "PUT",
        body: JSON.stringify({ is_enabled: true, config_json: formConfig }),
      });
      toast(`${PROVIDER_META[provider].name} credentials saved!`, "success");
      setEditingProv(null);
      setFormConfig({});
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save integration", "error");
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiRequest("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ full_name: fullName, preferred_language: prefLang }),
      });
      await refreshUser();
      toast("Profile updated", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    } finally {
      setSavingProfile(false);
    }
  };

  if (loading) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Plug className="w-6 h-6 text-blue-400" /> Integrations & Workspace Settings
        </h1>
        <p className="text-sm text-slate-400">
          Connect Jira, Azure DevOps, Notion, or Slack. External tasks are only created after explicit user approval.
        </p>
      </div>

      {/* Integrations */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {integrations.map((item) => {
          const meta = PROVIDER_META[item.provider];
          const isEditing = editingProv === item.provider;
          return (
            <Card key={item.provider} className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">{meta.name}</h2>
                  <p className="text-xs text-slate-400">
                    {item.credentials_configured ? "Credentials configured" : "Setup required before syncing tasks"}
                  </p>
                </div>
                <Badge tone={item.credentials_configured ? "emerald" : "amber"}>
                  {item.credentials_configured ? "Ready" : "Needs Setup"}
                </Badge>
              </div>

              {isEditing ? (
                <div className="space-y-3 pt-2 border-t border-white/10">
                  {meta.fields.map((f) => (
                    <div key={f.key} className="space-y-1">
                      <label className="text-xs text-slate-300">{f.label}</label>
                      <input
                        type={f.key.includes("token") || f.key.includes("key") || f.key === "pat" ? "password" : "text"}
                        value={formConfig[f.key] || ""}
                        onChange={(e) => setFormConfig((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        placeholder={f.placeholder}
                        className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white"
                      />
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => handleSaveIntegration(item.provider)}>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Save Credentials
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingProv(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingProv(item.provider);
                    setFormConfig({});
                  }}
                >
                  {item.credentials_configured ? "Update Configuration" : "Configure Integration"}
                </Button>
              )}
            </Card>
          );
        })}
      </div>

      {/* User Profile */}
      <Card className="p-6 space-y-4">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <User className="w-4 h-4 text-blue-400" /> User Profile & Language Preference
        </h2>
        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div className="space-y-1.5">
            <label className="text-xs text-slate-300">Full Name</label>
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-slate-300">Default Summary Language</label>
            <select
              value={prefLang}
              onChange={(e) => setPrefLang(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-sm text-white"
            >
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </div>
          <Button type="submit" loading={savingProfile}>
            Save Profile
          </Button>
        </form>
      </Card>

      {/* Data Retention & Privacy Policy */}
      <Card className="p-6 space-y-2 border-emerald-500/20">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <Shield className="w-4 h-4 text-emerald-400" /> Recording & Data Retention Policy
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          VINXA AI enforces explicit microphone and browser tab capture consent, workspace-level Row Level Security (RLS),
          and private transcript storage. You can delete any meeting permanently or revoke any share link at any time.
        </p>
      </Card>
    </div>
  );
}
