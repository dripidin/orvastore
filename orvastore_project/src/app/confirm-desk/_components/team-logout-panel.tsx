"use client";

import * as React from "react";

import { useRouter } from "next/navigation";

import { ORVA_TEAM_NAME } from "@/app/confirm-desk/_data/seo";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";

import { useConfirmDeskSession } from "./confirm-desk-session";

export function TeamLogoutPanel() {
  const router = useRouter();
  const { markSignedOut } = useConfirmDeskSession();
  const started = React.useRef(false);

  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    const run = async () => {
      try {
        await fetch("/api/team/confirmation/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ actor: "staff", action: "logout" }),
        });
      } catch {
        // Cookie clear is best-effort; still send the member to login.
      } finally {
        markSignedOut();
        router.replace("/confirm-desk/login");
      }
    };
    void run();
  }, [markSignedOut, router]);

  return (
    <div className="grid min-h-[calc(100dvh-var(--dashboard-header-height,3rem)-3rem)] place-items-center">
      <Card size="sm" className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle>Sign out of {ORVA_TEAM_NAME}</CardTitle>
          <CardDescription>Ending your ORVA Team session.</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <div className="flex items-center gap-2 text-muted-foreground text-sm" role="status">
            <Spinner />
            Signing out
          </div>
        </CardContent>
        <CardFooter className="justify-center text-muted-foreground text-xs">{ORVA_TEAM_NAME}</CardFooter>
      </Card>
    </div>
  );
}
