"use client";

import * as React from "react";

import { usePathname, useRouter } from "next/navigation";

import type { StaffMemberSummary } from "@/app/confirm-desk/_data/types";

import { canonicalizeTeamPath, isTeamPublicPath, normalizeTeamPath, safeTeamNext } from "./team-next-path";

type SessionState = "checking" | "signed-in" | "signed-out";

interface ConfirmDeskSessionValue {
  state: SessionState;
  member: StaffMemberSummary | null;
  setSignedIn: (member: StaffMemberSummary) => void;
  markSignedOut: () => void;
  handleUnauthorized: () => void;
}

const ConfirmDeskSessionContext = React.createContext<ConfirmDeskSessionValue | null>(null);

export function useConfirmDeskSession(): ConfirmDeskSessionValue {
  const value = React.useContext(ConfirmDeskSessionContext);
  if (!value) {
    throw new Error("useConfirmDeskSession must be used within ConfirmDeskSessionProvider");
  }
  return value;
}

async function fetchStaffMember(): Promise<StaffMemberSummary | null> {
  const res = await fetch("/api/team/confirmation/?actor=staff", { cache: "no-store", credentials: "same-origin" });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) {
    throw new Error("session_check_failed");
  }
  const json = (await res.json()) as { member?: StaffMemberSummary | null };
  if (!json.member?.id || !json.member.name || !json.member.username) return null;
  return json.member;
}

export function ConfirmDeskSessionProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [state, setState] = React.useState<SessionState>("checking");
  const [member, setMember] = React.useState<StaffMemberSummary | null>(null);

  const checkSession = React.useCallback(async () => {
    try {
      const nextMember = await fetchStaffMember();
      if (nextMember) {
        setMember(nextMember);
        setState("signed-in");
        return;
      }
      setMember(null);
      setState("signed-out");
    } catch {
      setMember(null);
      setState("signed-out");
    }
  }, []);

  React.useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const setSignedIn = React.useCallback((next: StaffMemberSummary) => {
    setMember(next);
    setState("signed-in");
  }, []);

  const markSignedOut = React.useCallback(() => {
    setMember(null);
    setState("signed-out");
  }, []);

  const handleUnauthorized = React.useCallback(() => {
    markSignedOut();
    const current = canonicalizeTeamPath(pathname);
    if (!isTeamPublicPath(current)) {
      router.replace(`/confirm-desk/login?next=${encodeURIComponent(current)}`);
    }
  }, [markSignedOut, pathname, router]);

  React.useEffect(() => {
    if (state === "checking") return;
    const current = canonicalizeTeamPath(pathname);
    if (state === "signed-in" && normalizeTeamPath(pathname) === "/confirm-desk/delivery") {
      router.replace("/confirm-desk/logistics");
      return;
    }
    if (state === "signed-out" && !isTeamPublicPath(current)) {
      router.replace(`/confirm-desk/login?next=${encodeURIComponent(current)}`);
      return;
    }
    if (state === "signed-in" && current === "/confirm-desk/login") {
      const next = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("next") : null;
      router.replace(safeTeamNext(next));
    }
  }, [pathname, router, state]);

  const value = React.useMemo(
    () => ({ state, member, setSignedIn, markSignedOut, handleUnauthorized }),
    [handleUnauthorized, markSignedOut, member, setSignedIn, state],
  );

  return <ConfirmDeskSessionContext.Provider value={value}>{children}</ConfirmDeskSessionContext.Provider>;
}
