"use client";

import * as React from "react";

import { useRouter, useSearchParams } from "next/navigation";

import { ORVA_TEAM_NAME } from "@/app/confirm-desk/_data/seo";
import type { StaffMemberSummary } from "@/app/confirm-desk/_data/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { OFFICIAL_STORE_LOGO_URL } from "@/lib/settings/settings-store";

import { useConfirmDeskSession } from "./confirm-desk-session";
import { safeTeamNext } from "./team-next-path";

export function TeamLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setSignedIn, state } = useConfirmDeskSession();
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/team/confirmation/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          actor: "staff",
          action: "login",
          username: username.trim(),
          password: password.trim(),
        }),
      });
      const json = (await res.json()) as { success?: boolean; member?: StaffMemberSummary; error?: string };
      if (!res.ok || !json.success || !json.member) {
        setError(json.error ?? "تعذر تسجيل الدخول. تحقق من اسم المستخدم وكلمة المرور.");
        return;
      }
      setPassword("");
      setSignedIn(json.member);
      router.replace(safeTeamNext(searchParams.get("next")));
    } catch {
      setError("تعذر الاتصال بالخادم. حاول بعد قليل.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir="rtl" className="grid min-h-[calc(100dvh-var(--dashboard-header-height,3rem)-3rem)] place-items-center">
      <Card size="sm" className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="mx-auto">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={OFFICIAL_STORE_LOGO_URL}
              alt=""
              width={48}
              height={48}
              className="mx-auto size-12 rounded-full object-contain"
            />
          </div>
          <CardTitle>تسجيل الدخول — فريق ORVA</CardTitle>
          <CardDescription>أدخل اسم المستخدم وكلمة المرور</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>فشل تسجيل الدخول</AlertTitle>
                <AlertDescription dir="auto">{error}</AlertDescription>
              </Alert>
            ) : null}
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="orva-team-username">اسم المستخدم</FieldLabel>
                <Input
                  id="orva-team-username"
                  dir="ltr"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  disabled={busy}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="orva-team-password">كلمة المرور</FieldLabel>
                <Input
                  id="orva-team-password"
                  dir="ltr"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                />
              </Field>
            </FieldGroup>
            <Button
              type="submit"
              className="min-h-11 w-full sm:min-h-9"
              disabled={busy || !username.trim() || !password.trim()}
            >
              {busy ? <Spinner data-icon="inline-start" /> : null}
              {busy ? "جارٍ الدخول..." : "تسجيل الدخول"}
            </Button>
          </form>
        </CardContent>
        <CardFooter className="justify-center text-muted-foreground text-xs">{ORVA_TEAM_NAME}</CardFooter>
      </Card>
    </div>
  );
}
