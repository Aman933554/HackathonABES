"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Activity, CheckCircle2, Cpu, Database, Mic, RefreshCw, Search, Server, Wifi } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";

interface SystemHealthResponse {
  overall_status: string;
  components: {
    database: { status: string; engine: string };
    backend: { status: string; framework: string };
    websocket: { status: string; endpoint: string };
    speech_provider: { status: string; provider: string; mode: string };
    llm_provider: { status: string; provider: string; mode: string };
    vector_search: { status: string; backend: string; indexed_segments: number };
  };
}

export default function SystemHealthPage() {
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<SystemHealthResponse>("/api/system/health");
      setHealth(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !health) return <Skeleton className="h-96" />;

  const items = [
    { key: "Database", icon: Database, ...health.components.database, detail: health.components.database.engine },
    { key: "Backend API", icon: Server, ...health.components.backend, detail: health.components.backend.framework },
    { key: "WebSocket Stream", icon: Wifi, ...health.components.websocket, detail: health.components.websocket.endpoint },
    {
      key: "Speech Provider",
      icon: Mic,
      ...health.components.speech_provider,
      detail: `${health.components.speech_provider.provider} (${health.components.speech_provider.mode})`,
    },
    {
      key: "LLM Provider",
      icon: Cpu,
      ...health.components.llm_provider,
      detail: `${health.components.llm_provider.provider} (${health.components.llm_provider.mode})`,
    },
    {
      key: "Vector Search",
      icon: Search,
      ...health.components.vector_search,
      detail: `${health.components.vector_search.backend} • ${health.components.vector_search.indexed_segments} indexed segments`,
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Activity className="w-6 h-6 text-emerald-400" /> System Health & Provider Status
          </h1>
          <p className="text-sm text-slate-400">
            Live operational availability across all core subsystems. No credentials or sensitive environment details are exposed.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={load}>
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </Button>
      </div>

      <Card className="p-4 flex items-center justify-between border-emerald-500/30">
        <div className="flex items-center gap-2.5 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span className="font-semibold text-white">Overall Platform Status:</span>
        </div>
        <Badge tone={health.overall_status === "healthy" ? "emerald" : "rose"}>
          {health.overall_status.toUpperCase()}
        </Badge>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((item) => {
          const Icon = item.icon;
          const ok = item.status === "operational";
          return (
            <Card key={item.key} className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Icon className="w-4 h-4 text-blue-400" />
                  {item.key}
                </div>
                <Badge tone={ok ? "emerald" : "rose"}>{item.status}</Badge>
              </div>
              <p className="text-xs text-slate-400 font-mono">{item.detail}</p>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
