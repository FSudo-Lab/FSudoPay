"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AuthSplash } from "@/components/auth-splash";
import { Button } from "@/components/ui";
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
  if (!user) return false;
  return Boolean(user.must_change_password || user.must_complete_profile);
}

export function setupPath(user: User): string {
  return user.role === "admin" ? "/admin/profile" : "/profile";
}

export function homeFor(role: Role, user?: User | null): string {
  if (user && needsOnboarding(user)) return setupPath(user);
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
const SESSION_NOTICE_KEY = "fsudopay.session-notice";
const ROLE_CHECK_MS = 3000;

type SessionNotice = "role" | "browser";

export const ROLE_CHANGED_MESSAGE = "Your account role changed. Sign in again to continue.";
export const OWN_SALARY_LOCKED = "You can't change your own salary. Ask another HR user to make this change.";
export const BROWSER_SESSION_MESSAGE =
  "This browser can only keep one FSudoPay account signed in. Sign in again to continue.";

export function sessionNoticeMessage(kind: SessionNotice): string {
  return kind === "browser" ? BROWSER_SESSION_MESSAGE : ROLE_CHANGED_MESSAGE;
}

export function consumeSessionNotice(): SessionNotice | null {
  try {
    const kind = sessionStorage.getItem(SESSION_NOTICE_KEY);
    sessionStorage.removeItem(SESSION_NOTICE_KEY);
    return kind === "role" || kind === "browser" ? kind : null;
  } catch {
    return null;
  }
}

function rememberSessionNotice(kind: SessionNotice) {
  try {
    sessionStorage.setItem(SESSION_NOTICE_KEY, kind);
  } catch {
    /* session storage unavailable: the dialog still explains the sign-out */
  }
}

function sessionNoticeFor(current: User, fresh: User): SessionNotice | null {
  if (current.id !== fresh.id) return "browser";
  if (current.role !== fresh.role) return "role";
  return null;
}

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
  const [sessionNotice, setSessionNotice] = useState<SessionNotice | null>(null);
  const roleLock = useRef(false);
  const roleSignedOut = useRef(false);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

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
      .me(true)
      .then((u) => {
        if (!active) return;
        const notice = cached ? sessionNoticeFor(cached, u) : null;
        if (notice) {
          if (!roleLock.current) {
            roleLock.current = true;
            setSessionNotice(notice);
          }
          return;
        }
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

  useEffect(() => {
    if (loading || !user || sessionNotice) return;
    let stop = false;

    async function checkRole() {
      if (stop || roleLock.current || !tokenStore.get()) return;
      const current = userRef.current;
      if (!current) return;
      try {
        const fresh = await api.me(true);
        if (stop || roleLock.current || !userRef.current) return;
        const notice = sessionNoticeFor(userRef.current, fresh);
        if (!notice) return;
        roleLock.current = true;
        setSessionNotice(notice);
      } catch {
        /* a slow check waits for the next pass; sign-out stays on a real role change */
      }
    }

    const timer = window.setInterval(() => void checkRole(), ROLE_CHECK_MS);
    function onFocus() {
      void checkRole();
    }
    function onVisible() {
      if (document.visibilityState === "visible") void checkRole();
    }
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loading, user, sessionNotice]);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const res = await api.login(email, password);
      roleLock.current = false;
      roleSignedOut.current = false;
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

  useEffect(() => {
    if (!sessionNotice || roleSignedOut.current) return;
    roleSignedOut.current = true;
    rememberSessionNotice(sessionNotice);
    signOut();
  }, [sessionNotice, signOut]);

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
      {sessionNotice ? (
        <div className="fixed inset-0 z-[110] grid place-items-center bg-navy/70 px-6 backdrop-blur-sm">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="session-notice-title"
            aria-describedby="session-notice-body"
            className="w-full max-w-sm rounded-3xl border border-line bg-white px-8 py-10 text-center shadow-xl"
          >
            <h2 id="session-notice-title" className="text-lg font-semibold text-heading">
              {sessionNotice === "browser" ? "One account on this browser" : "Sign in again"}
            </h2>
            <p id="session-notice-body" className="mt-2 text-sm text-muted">
              {sessionNoticeMessage(sessionNotice)}
            </p>
            <Button
              className="mt-6"
              onClick={() => {
                const kind = sessionNotice;
                setSessionNotice(null);
                if (roleSignedOut.current) return;
                roleSignedOut.current = true;
                rememberSessionNotice(kind);
                signOut();
              }}
            >
              Sign in again
            </Button>
          </div>
        </div>
      ) : null}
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
    if (needsOnboarding(user) && pathname !== setupPath(user)) {
      router.replace(setupPath(user));
    }
  }, [user, loading, role, pathname, router]);

  return { user, ready: !loading && !!user && user.role === role };
}
