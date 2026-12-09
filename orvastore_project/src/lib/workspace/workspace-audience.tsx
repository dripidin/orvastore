"use client";

import * as React from "react";

import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";

export type { WorkspaceAudience };

const WorkspaceAudienceContext = React.createContext<WorkspaceAudience>("admin");

export function WorkspaceAudienceProvider({
  audience,
  children,
}: {
  audience: WorkspaceAudience;
  children: React.ReactNode;
}) {
  return <WorkspaceAudienceContext.Provider value={audience}>{children}</WorkspaceAudienceContext.Provider>;
}

export function useWorkspaceAudience(): WorkspaceAudience {
  return React.useContext(WorkspaceAudienceContext);
}

export function isMemberWorkspace(audience: WorkspaceAudience = "admin"): boolean {
  return audience === "member";
}
