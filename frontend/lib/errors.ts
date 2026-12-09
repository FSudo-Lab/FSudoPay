import { ApiError } from "@/lib/api";

const OFFLINE = "You're offline. Check your connection and try again.";
const SLOW = "The internet connection is slow. Please try again.";
const UNREACHABLE = "Can't reach the server. Check your connection and try again.";
const SESSION = "Your session has expired. Please sign in again.";
const FORBIDDEN = "You don't have access to this.";
const NOT_FOUND = "We couldn't find what you're looking for.";
const SERVER = "Something went wrong on our end. Please try again.";
const CHECK = "Please check the values you entered.";
const GENERIC = "Something went wrong. Please try again.";

const STATUS_TEXT =
  /^(internal server error|bad gateway|service unavailable|gateway timeout|unprocessable entity|conflict|not found|forbidden|unauthorized|bad request|error|network|failed to fetch)$/i;

const TECHNICAL =
  /traceback|stack trace|\bat\s+\S+\s+\(|syntaxerror|typeerror|referenceerror|sql|postgres|supabase|exception|undefined|\[object |<!doctype|<html/i;

type NetworkInformation = { effectiveType?: string };

function connectionHint(): "offline" | "slow" | null {
  if (typeof navigator === "undefined") return null;
  if (navigator.onLine === false) return "offline";
  const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  const kind = connection?.effectiveType;
  if (kind === "slow-2g" || kind === "2g") return "slow";
  return null;
}

function isTransport(error: unknown): boolean {
  if (error instanceof ApiError && error.status === 0) return true;
  if (error instanceof TypeError) return true;
  if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) return true;
  return false;
}

function plainReason(message: string): string {
  const text = message.replace(/\s+/g, " ").trim();
  if (!text || text.length > 280 || TECHNICAL.test(text) || STATUS_TEXT.test(text)) return CHECK;
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Turn an API or network failure into one sentence a person can act on. */
export function errorMessage(error: unknown, fallback = GENERIC): string {
  if (isTransport(error)) {
    const hint = connectionHint();
    if (hint === "offline") return OFFLINE;
    if (hint === "slow") return SLOW;
    return UNREACHABLE;
  }
  if (!(error instanceof ApiError)) return thrownMessage(error, fallback);
  if (error.status === 401) {
    if (plainReason(error.message) !== CHECK && !/token|session|expired|missing/i.test(error.message)) {
      return plainReason(error.message);
    }
    return SESSION;
  }
  if (error.status === 403) return FORBIDDEN;
  if (error.status === 404) return NOT_FOUND;
  if (error.status === 409 || error.status === 422 || error.status === 400 || error.status === 429) {
    return plainReason(error.message);
  }
  if (error.status >= 500) return SERVER;
  const reason = plainReason(error.message);
  return reason === CHECK ? fallback : reason;
}

function thrownMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    const reason = plainReason(error.message);
    return reason === CHECK ? fallback : reason;
  }
  return fallback;
}

/** Message for a page or list whose load failed. Empty results use their own copy. */
export function loadErrorMessage(error: unknown, what: string): string {
  return errorMessage(error, `Couldn't load ${what}. Please try again.`);
}
