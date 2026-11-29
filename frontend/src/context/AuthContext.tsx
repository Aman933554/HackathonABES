"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import {
  apiRequest,
  AuthResponse,
  getStoredToken,
  setStoredToken,
  UserProfile,
} from "@/lib/api";

interface AuthContextType {
  user: UserProfile | null;
  workspaceId: string | null;
  mode: string;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, fullName: string) => Promise<void>;
  demoLogin: () => Promise<void>;
  googleLogin: () => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  workspaceId: null,
  mode: "local",
  loading: true,
  login: async () => {},
  signup: async () => {},
  demoLogin: async () => {},
  googleLogin: async () => {},
  logout: () => {},
  refreshUser: async () => {},
});

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const supabaseClient =
  supabaseUrl && supabaseAnon ? createClient(supabaseUrl, supabaseAnon) : null;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [mode, setMode] = useState<string>("local");
  const [loading, setLoading] = useState(true);

  const applyAuth = (res: AuthResponse) => {
    setStoredToken(res.access_token);
    setUser(res.user);
    setWorkspaceId(res.workspace_id);
    setMode(res.mode);
  };

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      if (supabaseClient) {
        const { data } = await supabaseClient.auth.getSession();
        if (data.session?.access_token) {
          setStoredToken(data.session.access_token);
        } else {
          setUser(null);
          setLoading(false);
          return;
        }
      } else {
        setUser(null);
        setLoading(false);
        return;
      }
    }
    try {
      const me = await apiRequest<AuthResponse>("/api/auth/me");
      applyAuth(me);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await apiRequest<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    applyAuth(res);
  };

  const signup = async (email: string, password: string, full_name: string) => {
    const res = await apiRequest<AuthResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password, full_name }),
    });
    applyAuth(res);
  };

  const demoLogin = async () => {
    const res = await apiRequest<AuthResponse>("/api/auth/demo-login", {
      method: "POST",
    });
    applyAuth(res);
  };

  const googleLogin = async () => {
    if (!supabaseClient) {
      throw new Error(
        "Google OAuth requires NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY. Use Email Login or Demo Mode right now."
      );
    }
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) throw error;
  };

  const logout = () => {
    if (supabaseClient) {
      supabaseClient.auth.signOut().catch(() => {});
    }
    setStoredToken(null);
    setUser(null);
    setWorkspaceId(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        workspaceId,
        mode,
        loading,
        login,
        signup,
        demoLogin,
        googleLogin,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
