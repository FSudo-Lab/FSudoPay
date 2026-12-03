"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, tokenStore, type Role, type User } from "./api";
import { clearProfilePhotos } from "./profile-photo";
import { clearSessionRequests } from "./session-requests";

interface AuthState {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<User>;
  signOut: () => void;
  updateUser: (user: User) => void;
  replaceSession: (token: string, user: User) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function needsOnboarding(user: User | null | undefined): boolean {
  if (!user || user.role !== "employee") return false;
  return Boolean(user.must_change_password || user.must_complete_profile);
}

export function homeFor(role: Role, user?: User | null): string {
  if (user && needsOnboarding(user)) return "/profile";
  return role === "admin" ? "/admin/dashboard" : "/dashboard";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!tokenStore.get()) {
      setLoading(false);
      return;
    }
    api
      .me()
      .then((u) => active && setUser(u))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) tokenStore.clear();
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    tokenStore.set(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const signOut = useCallback(() => {
    clearProfilePhotos();
    clearSessionRequests();
    tokenStore.clear();
    setUser(null);
  }, []);

  const updateUser = useCallback((next: User) => setUser(next), []);
  const replaceSession = useCallback((token: string, next: User) => {
    tokenStore.set(token);
    setUser(next);
  }, []);

  const value = useMemo(
    () => ({ user, loading, signIn, signOut, updateUser, replaceSession }),
    [user, loading, signIn, signOut, updateUser, replaceSession],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** Redirects to /login when signed out, or to the user's own home when the role is wrong. */
export function useRequireRole(role: Role): { user: User | null; ready: boolean } {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (user.role !== role) router.replace(homeFor(user.role, user));
    else if (needsOnboarding(user) && pathname !== "/profile") router.replace("/profile");
  }, [user, loading, role, router, pathname]);

  return { user, ready: !loading && !!user && user.role === role };
}
