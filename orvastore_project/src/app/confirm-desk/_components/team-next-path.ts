const LOGIN_PATH = "/confirm-desk/login";
const LOGOUT_PATH = "/confirm-desk/logout";

export function normalizeTeamPath(path: string): string {
  if (path.length > 1 && path.endsWith("/")) return path.slice(0, -1);
  return path || "/confirm-desk";
}

export function canonicalizeTeamPath(path: string): string {
  const current = normalizeTeamPath(path);
  if (current === "/confirm-desk/delivery") return "/confirm-desk/logistics";
  return current;
}

export function isTeamPublicPath(path: string): boolean {
  const current = normalizeTeamPath(path);
  return current === LOGIN_PATH || current === LOGOUT_PATH;
}

export function safeTeamNext(raw: string | null | undefined): string {
  if (!raw) return "/confirm-desk";
  let value = raw.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    return "/confirm-desk";
  }
  if (!value.startsWith("/confirm-desk")) return "/confirm-desk";
  if (value.startsWith("//") || value.includes("://") || value.includes("\\")) return "/confirm-desk";
  const pathOnly = value.split("?")[0] ?? value;
  if (isTeamPublicPath(pathOnly)) return "/confirm-desk";
  return canonicalizeTeamPath(pathOnly);
}
