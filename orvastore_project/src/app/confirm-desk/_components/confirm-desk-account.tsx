"use client";

import Link from "next/link";

import { LogOut } from "lucide-react";

import { Badge } from "@/components/reui/badge";
import { Frame, FrameDescription, FrameFooter, FrameHeader, FramePanel, FrameTitle } from "@/components/reui/frame";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

import { ConfirmDeskPageSkeleton } from "./confirm-desk-page-skeleton";
import { useConfirmDeskSession } from "./confirm-desk-session";
import { memberInitials } from "./member-initials";

export function ConfirmDeskAccount() {
  const { member, state } = useConfirmDeskSession();

  if (state !== "signed-in" || !member) {
    return <ConfirmDeskPageSkeleton />;
  }

  return (
    <div className="flex flex-col gap-6" dir="rtl">
      <div className="flex flex-col gap-0.5">
        <h1 className="font-semibold tracking-tight">الحساب</h1>
      </div>

      <Frame spacing="default">
        <FramePanel>
          <FrameHeader>
            <div className="flex min-w-0 items-center gap-3">
              <Avatar size="lg">
                <AvatarFallback>{memberInitials(member.name)}</AvatarFallback>
              </Avatar>
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <FrameTitle className="truncate">{member.name}</FrameTitle>
                  <Badge variant="primary-light">عضو فريق التأكيد</Badge>
                </div>
                <FrameDescription>
                  <span dir="ltr">@{member.username}</span>
                </FrameDescription>
              </div>
            </div>
          </FrameHeader>
          <FrameFooter className="flex-row flex-wrap items-center">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="min-h-11 sm:min-h-9"
                nativeButton={false}
                render={<Link prefetch={false} href="/confirm-desk" />}
              >
                نظرة عامة
              </Button>
              <Button
                className="min-h-11 sm:min-h-9"
                nativeButton={false}
                render={<Link prefetch={false} href="/confirm-desk/logout" />}
              >
                <LogOut data-icon="inline-start" />
                تسجيل الخروج
              </Button>
            </div>
          </FrameFooter>
        </FramePanel>
      </Frame>
    </div>
  );
}
