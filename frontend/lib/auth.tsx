"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AuthSplash } from "@/components/auth-splash";
import { api, ApiError, tokenStore, userStore, type Role, type User } from "./api";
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

export function goHome(role: Role, user?: User | null, replace?: (href: string) => void) {
  const href = homeFor(role, user);
  if (typeof window !== "undefined" && window.location.pathname === href) return;
  if (replace) replace(href);
  else if (typeof window !== "undefined") window.location.replace(href);
}

function rememberUser(next: User | null) {
  if (next) userStore.set(next);
  else userStore.clear();
}

const HOLD_ID = "auth-hold";

function freezeCurrentView() {
  if (typeof document === "undefined") return;
  document.getElementById(HOLD_ID)?.remove();
  const source = document.getElementById("app-root");
  if (!source) return;
  const hold = document.createElement("div");
  hold.id = HOLD_ID;
  hold.setAttribute("aria-hidden", "true");
  hold.style.cssText =
    "position:fixed;inset:0;z-index:80;overflow:hidden;pointer-events:none;background:var(--color-paper)";
  const clone = source.cloneNode(true) as HTMLElement;
  clone.removeAttribute("id");
  hold.appendChild(clone);
  document.body.appendChild(hold);
  document.documentElement.classList.add("overflow-hidden");
}

function releaseFrozenView() {
  if (typeof document === "undefined") return;
  document.getElementById(HOLD_ID)?.remove();
  document.documentElement.classList.remove("overflow-hidden");
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [gate, setGate] = useState<string | null>(null);
  const [enterFromRight, setEnterFromRight] = useState(false);

  useEffect(() => {
    let active = true;
    if (!tokenStore.get()) {
      rememberUser(null);
      setUser(null);
      setLoading(false);
      return;
    }
    const cached = userStore.get();
    if (cached) {
      setUser(cached);
      setLoading(false);
    }
    api
      .me()
      .then((u) => {
        if (!active) return;
        rememberUser(u);
        setUser(u);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          tokenStore.clear();
          rememberUser(null);
          setUser(null);
        }
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (gate !== "Signing out") return;
    if (pathname !== "/login") return;
    const timer = window.setTimeout(() => setGate(null), 600);
    return () => window.clearTimeout(timer);
  }, [gate, pathname]);

  useEffect(() => {
    if (!enterFromRight) return;
    if (pathname === "/login" || pathname === "/") return;
    const timer = window.setTimeout(() => {
      setEnterFromRight(false);
      releaseFrozenView();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [enterFromRight, pathname]);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const res = await api.login(email, password);
      tokenStore.set(res.token);
      rememberUser(res.user);
      freezeCurrentView();
      setEnterFromRight(true);
      setUser(res.user);
      setLoading(false);
      router.replace(homeFor(res.user.role, res.user));
      return res.user;
    } catch (error) {
      releaseFrozenView();
      setEnterFromRight(false);
      throw error;
    }
  }, [router]);

  const signOut = useCallback(() => {
    setEnterFromRight(false);
    releaseFrozenView();
    setGate("Signing out");
    clearProfilePhotos();
    clearSessionRequests();
    tokenStore.clear();
    rememberUser(null);
    setUser(null);
    setLoading(false);
    if (pathname !== "/login") router.replace("/login");
  }, [pathname, router]);

  const updateUser = useCallback((next: User) => {
    rememberUser(next);
    setUser(next);
  }, []);
  const replaceSession = useCallback((token: string, next: User) => {
    tokenStore.set(token);
    rememberUser(next);
    setUser(next);
  }, []);

  const value = useMemo(
    () => ({ user, loading, signIn, signOut, updateUser, replaceSession }),
    [user, loading, signIn, signOut, updateUser, replaceSession],
  );
  const sliding = enterFromRight && pathname !== "/login" && pathname !== "/";

  return (
    <AuthContext.Provider value={value}>
      <div
        className={sliding ? "auth-enter-right" : undefined}
        onAnimationEnd={(event) => {
          if (event.target !== event.currentTarget) return;
          setEnterFromRight(false);
          releaseFrozenView();
        }}
      >
        {children}
      </div>
      {gate ? <AuthSplash label={gate} /> : loading && !user ? <AuthSplash label="Loading" /> : null}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** Redirects to /login when signed out, or to the user's own home when the role is wrong. */
export function useRequireRole(role: Role): { user: User | null; ready: boolean } {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      if (pathname !== "/login") router.replace("/login");
      return;
    }
    if (user.role !== role) {
      goHome(user.role, user, router.replace);
      return;
    }
    if (needsOnboarding(user) && pathname !== "/profile") {
      router.replace("/profile");
    }
  }, [user, loading, role, pathname, router]);

  return { user, ready: !loading && !!user && user.role === role };
}
