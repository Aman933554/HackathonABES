"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  apiRequest,
  AuthResponse,
  getStoredToken,
  setStoredToken,
  UserProfile,
} from "@/lib/api";

export interface OtpSentResponse {
  message: string;
  email: string;
  requires_verification: boolean;
}

interface AuthContextType {
  user: UserProfile | null;
  workspaceId: string | null;
  mode: string;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, fullName: string) => Promise<OtpSentResponse>;
  verifyEmailOtp: (email: string, code: string) => Promise<void>;
  resendOtp: (email: string) => Promise<OtpSentResponse>;
  sendLoginOtp: (email: string) => Promise<OtpSentResponse>;
  verifyLoginOtp: (email: string, code: string) => Promise<void>;
  demoLogin: () => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  workspaceId: null,
  mode: "local",
  loading: true,
  login: async () => {},
  signup: async () => ({ message: "", email: "", requires_verification: true }),
  verifyEmailOtp: async () => {},
  resendOtp: async () => ({ message: "", email: "", requires_verification: true }),
  sendLoginOtp: async () => ({ message: "", email: "", requires_verification: true }),
  verifyLoginOtp: async () => {},
  demoLogin: async () => {},
  logout: () => {},
  refreshUser: async () => {},
});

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
      setUser(null);
      setLoading(false);
      return;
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
    return apiRequest<OtpSentResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password, full_name }),
    });
  };

  const verifyEmailOtp = async (email: string, code: string) => {
    const res = await apiRequest<AuthResponse>("/api/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    });
    applyAuth(res);
  };

  const resendOtp = async (email: string) => {
    return apiRequest<OtpSentResponse>("/api/auth/resend-otp", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  };

  const sendLoginOtp = async (email: string) => {
    return apiRequest<OtpSentResponse>("/api/auth/send-login-otp", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  };

  const verifyLoginOtp = async (email: string, code: string) => {
    const res = await apiRequest<AuthResponse>("/api/auth/verify-login-otp", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    });
    applyAuth(res);
  };

  const demoLogin = async () => {
    const res = await apiRequest<AuthResponse>("/api/auth/demo-login", {
      method: "POST",
    });
    applyAuth(res);
  };

  const logout = () => {
    setStoredToken(null);
    setUser(null);
    setWorkspaceId(null);
    setMode("local");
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
        verifyEmailOtp,
        resendOtp,
        sendLoginOtp,
        verifyLoginOtp,
        demoLogin,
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
