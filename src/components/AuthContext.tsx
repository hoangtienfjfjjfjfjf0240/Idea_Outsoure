"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { browserSupabase } from "@/lib/supabaseBrowser";
import { normalizeRole, rolePermissions, type AppRole, type AuthProfile, type RolePermissions } from "@/lib/auth";

const AUTH_DISABLED = process.env.NEXT_PUBLIC_DISABLE_AUTH === "true";

const directProfile: AuthProfile = {
  id: "local-direct",
  email: null,
  fullName: "Chế độ trực tiếp",
  role: "editor"
};

type AuthContextValue = {
  ready: boolean;
  session: Session | null;
  profile: AuthProfile | null;
  role: AppRole;
  permissions: RolePermissions;
  reloadProfile: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (payload: { fullName: string; email: string; password: string }) => Promise<boolean>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function fallbackProfile(session: Session | null): AuthProfile | null {
  if (!session?.user) return null;
  const metadata = session.user.user_metadata ?? {};
  const fullName = String(metadata.full_name ?? metadata.name ?? session.user.email?.split("@")[0] ?? "Người dùng");
  const role = normalizeRole(metadata.role ?? session.user.app_metadata?.role);
  return {
    id: session.user.id,
    email: session.user.email ?? null,
    fullName,
    role
  };
}

async function loadProfile(session: Session | null): Promise<AuthProfile | null> {
  if (AUTH_DISABLED) return directProfile;
  if (!session?.access_token) return null;

  try {
    const response = await fetch("/api/auth/me", {
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${session.access_token}`
      }
    });
    const json = await response.json().catch(() => ({}));
    if (response.ok && json?.user) {
      return {
        id: json.user.id,
        email: json.user.email ?? null,
        fullName: json.user.fullName ?? "Người dùng",
        role: normalizeRole(json.user.role)
      };
    }
  } catch {
    // Fall back to auth metadata below.
  }

  return fallbackProfile(session);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(AUTH_DISABLED);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(AUTH_DISABLED ? directProfile : null);

  const reloadProfile = useCallback(async () => {
    if (AUTH_DISABLED) {
      setSession(null);
      setProfile(directProfile);
      setReady(true);
      return;
    }
    const supabase = browserSupabase();
    const { data } = await supabase.auth.getSession();
    const nextSession = data.session ?? null;
    setSession(nextSession);
    setProfile(await loadProfile(nextSession));
  }, []);

  useEffect(() => {
    if (AUTH_DISABLED) {
      setReady(true);
      setSession(null);
      setProfile(directProfile);
      return;
    }
    const supabase = browserSupabase();
    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const nextSession = data.session ?? null;
      setSession(nextSession);
      setProfile(await loadProfile(nextSession));
      setReady(true);
    }).catch(() => {
      if (!mounted) return;
      setReady(true);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange(async (_, nextSession) => {
      setSession(nextSession);
      setProfile(await loadProfile(nextSession));
      setReady(true);
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (AUTH_DISABLED) return;
    const supabase = browserSupabase();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async ({ fullName, email, password }: { fullName: string; email: string; password: string }) => {
    if (AUTH_DISABLED) return true;
    const supabase = browserSupabase();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          role: "editor"
        }
      }
    });
    if (error) throw error;
    return Boolean(data.session);
  }, []);

  const signOut = useCallback(async () => {
    if (AUTH_DISABLED) return;
    const supabase = browserSupabase();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }, []);

  const role = AUTH_DISABLED ? "editor" : profile?.role ?? normalizeRole(session?.user.user_metadata?.role ?? session?.user.app_metadata?.role);
  const permissions = useMemo(() => rolePermissions(role), [role]);

  const value = useMemo<AuthContextValue>(() => ({
    ready,
    session,
    profile,
    role,
    permissions,
    reloadProfile,
    signIn,
    signUp,
    signOut
  }), [permissions, profile, ready, reloadProfile, role, session, signIn, signOut, signUp]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
