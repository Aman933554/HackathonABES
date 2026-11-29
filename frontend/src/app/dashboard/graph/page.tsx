"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Background,
  Controls,
  Edge,
  Node,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Network } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Card, Skeleton } from "@/components/ui/primitives";

interface ApiGraph {
  nodes: Array<{ id: string; type: string; label: string; meta: Record<string, unknown> }>;
  edges: Array<{ id: string; source: string; target: string; label: string }>;
}

const TYPE_COLORS: Record<string, string> = {
  project: "#3B82F6",
  meeting: "#8B5CF6",
  person: "#10B981",
  decision: "#F59E0B",
  commitment: "#06B6D4",
  task: "#6366F1",
  risk: "#F43F5E",
};

export default function KnowledgeGraphPage() {
  const { toast } = useToast();
  const [rawGraph, setRawGraph] = useState<ApiGraph | null>(null);
  const [filterType, setFilterType] = useState("all");
  const [selectedNode, setSelectedNode] = useState<ApiGraph["nodes"][0] | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const g = await apiRequest<ApiGraph>("/api/graph");
      setRawGraph(g);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load Knowledge Graph", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!rawGraph) return;
    const filteredNodes =
      filterType === "all"
        ? rawGraph.nodes
        : rawGraph.nodes.filter((n) => n.type === filterType || n.type === "meeting");
    const visibleIds = new Set(filteredNodes.map((n) => n.id));

    // Deterministic layered layout by entity type
    const lanes: Record<string, number> = {
      project: 0,
      person: 1,
      meeting: 2,
      decision: 3,
      commitment: 4,
      task: 5,
      risk: 6,
    };
    const laneCount: Record<number, number> = {};

    const rfNodes: Node[] = filteredNodes.map((n) => {
      const lane = lanes[n.type] ?? 2;
      const idx = laneCount[lane] || 0;
      laneCount[lane] = idx + 1;
      const color = TYPE_COLORS[n.type] || "#3B82F6";

      return {
        id: n.id,
        position: { x: 60 + idx * 240, y: 50 + lane * 130 },
        data: { label: `[${n.type.toUpperCase()}] ${n.label}` },
        style: {
          background: "#0E1322",
          color: "#F8FAFC",
          border: `1.5px solid ${color}`,
          borderRadius: "12px",
          padding: "10px 14px",
          fontSize: "12px",
          width: 210,
          boxShadow: `0 4px 20px ${color}25`,
        },
      };
    });

    const rfEdges: Edge[] = rawGraph.edges
      .filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
      .map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        animated: e.label.includes("contradicts"),
        style: {
          stroke: e.label.includes("contradicts") ? "#F43F5E" : "#475569",
          strokeWidth: e.label.includes("contradicts") ? 2 : 1.2,
        },
        labelStyle: { fill: "#94A3B8", fontSize: 10 },
      }));

    setNodes(rfNodes);
    setEdges(rfEdges);
  }, [rawGraph, filterType, setNodes, setEdges]);

  if (loading) return <Skeleton className="h-[600px]" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Network className="w-6 h-6 text-violet-400" /> Decision Knowledge Graph
          </h1>
          <p className="text-sm text-slate-400">
            Explore relationships across People, Meetings, Projects, Decisions, Commitments, Tasks, and Risks.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {["all", "person", "meeting", "project", "decision", "commitment", "task", "risk"].map((t) => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded-lg text-xs capitalize border transition-colors ${
                filterType === t
                  ? "bg-blue-600/25 border-blue-500 text-white"
                  : "bg-white/[0.03] border-white/10 text-slate-400"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <Card className="lg:col-span-3 p-0 overflow-hidden h-[580px]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(_e, node) => {
              const found = rawGraph?.nodes.find((n) => n.id === node.id) || null;
              setSelectedNode(found);
            }}
            fitView
          >
            <Background color="rgba(255,255,255,0.06)" gap={20} />
            <Controls />
          </ReactFlow>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-white">Entity Inspector</h2>
          {!selectedNode ? (
            <p className="text-xs text-slate-400">
              Click any node in the graph to inspect its metadata, status, and connections.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <Badge tone="blue">{selectedNode.type.toUpperCase()}</Badge>
              <div className="text-sm font-semibold text-white">{selectedNode.label}</div>
              <pre className="p-3 rounded-xl bg-black/40 border border-white/10 text-[11px] text-slate-300 overflow-x-auto">
                {JSON.stringify(selectedNode.meta, null, 2)}
              </pre>
            </div>
          )}

          <div className="pt-4 border-t border-white/[0.08] space-y-2 text-xs">
            <div className="text-slate-400 font-semibold">Legend</div>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(TYPE_COLORS).map(([k, color]) => (
                <div key={k} className="flex items-center gap-2 capitalize text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
                  {k}
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
