"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Brain, Mail, ArrowLeft } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { Button } from "@/components/ui/primitives";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ message: string; dev_reset_token?: string | null } | null>(null);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string; dev_reset_token?: string | null }>(
        "/api/auth/forgot-password",
        { method: "POST", body: JSON.stringify({ email: email.trim() }) }
      );
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080B14] bg-vinxa-radial flex items-center justify-center p-4">
      <div className="glass-card w-full max-w-md p-8 space-y-6">
        <div className="text-center space-y-2">
          <Brain className="w-8 h-8 text-blue-400 mx-auto" />
          <h1 className="text-2xl font-bold text-white">Reset your password</h1>
          <p className="text-sm text-slate-400">Enter your email to generate a password reset token.</p>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">{error}</div>}

        {result ? (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-3 text-sm">
            <p className="text-emerald-300">{result.message}</p>
            {result.dev_reset_token && (
              <div className="text-xs text-slate-300 space-y-1">
                <p>Development Reset Token:</p>
                <code className="block p-2 rounded bg-black/40 font-mono break-all text-blue-300">
                  {result.dev_reset_token}
                </code>
                <Link
                  href={`/reset-password?token=${encodeURIComponent(result.dev_reset_token)}`}
                  className="inline-block text-blue-400 underline pt-1"
                >
                  Continue to Reset Password →
                </Link>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <Button type="submit" loading={loading} className="w-full">
              Send Reset Instructions
            </Button>
          </form>
        )}

        <Link href="/login" className="flex items-center justify-center gap-1.5 text-xs text-slate-400 hover:text-white">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
        </Link>
      </div>
    </div>
  );
}
