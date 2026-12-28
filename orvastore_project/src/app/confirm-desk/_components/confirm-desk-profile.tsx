"use client";

import Link from "next/link";

import { LogOut } from "lucide-react";

import type { StaffMemberSummary } from "@/app/confirm-desk/_data/types";
import { Badge } from "@/components/reui/badge";
import { Frame, FrameDescription, FrameFooter, FrameHeader, FramePanel, FrameTitle } from "@/components/reui/frame";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

import { memberInitials } from "./member-initials";

export function ConfirmDeskProfile({
  member,
  showSessionActions = true,
}: {
  member: StaffMemberSummary;
  showSessionActions?: boolean;
}) {
  return (
    <Frame spacing="default" dir="rtl">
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
        {showSessionActions ? (
          <FrameFooter className="flex-row flex-wrap items-center">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={<Link prefetch={false} href="/confirm-desk/account" />}
              >
                الحساب
              </Button>
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={<Link prefetch={false} href="/confirm-desk/logout" />}
              >
                <LogOut data-icon="inline-start" />
                تسجيل الخروج
              </Button>
            </div>
          </FrameFooter>
        ) : null}
      </FramePanel>
    </Frame>
  );
}
