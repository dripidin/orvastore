"use client";

import * as React from "react";

import { Loader2, MessageCircle, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/toast";
import type { WhatsAppTemplateKey } from "@/lib/conversion/whatsapp-config";

interface OrderWhatsAppButtonProps {
  orderId: string;
  mode?: "admin" | "member";
  compact?: boolean;
  className?: string;
}

const TEMPLATE_LABELS: Array<{ key: WhatsAppTemplateKey; label: string }> = [
  { key: "confirm", label: "رسالة تأكيد الطلب" },
  { key: "followup", label: "متابعة (عدم الرد)" },
  { key: "tracking", label: "مشاركة التتبع والشحن" },
];

export function OrderWhatsAppButton({
  orderId,
  mode = "admin",
  compact = false,
  className = "",
}: OrderWhatsAppButtonProps) {
  const [busy, setBusy] = React.useState(false);

  const dispatchWhatsApp = async (templateKey: WhatsAppTemplateKey, channel: "wa_me" | "cloud_api") => {
    setBusy(true);
    try {
      const res = await fetch("/api/orders/whatsapp", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, templateKey, channel }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        waUrl?: string;
        error?: string;
      };

      if (!res.ok || !data.success) {
        toast.add({ title: data.error ?? "تعذر إرسال رسالة واتساب.", type: "error" });
        return;
      }

      if (channel === "wa_me" && data.waUrl) {
        window.open(data.waUrl, "_blank", "noopener,noreferrer");
        toast.add({ title: "تم فتح محادثة واتساب جاهزة بالرسالة.", type: "success" });
      } else {
        toast.add({ title: "تم إرسال رسالة WhatsApp Cloud API للعميل بنجاح.", type: "success" });
      }
    } catch {
      toast.add({ title: "حدث خطأ أثناء الاتصال بخدمة واتساب.", type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            aria-label="إرسال رسالة واتساب للزبون"
            title="إرسال رسالة واتساب للزبون"
            className={`gap-1 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300 ${compact ? "h-7 px-2 text-[11px]" : ""} ${className}`}
          />
        }
      >
        {busy ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <MessageCircle className="size-3.5" aria-hidden="true" />
        )}
        {!compact && <span>واتساب</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" dir="rtl">
        {mode === "admin" && (
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-[11px]">فتح فوري عبر wa.me (مجاني)</DropdownMenuLabel>
            {TEMPLATE_LABELS.map((item) => (
              <DropdownMenuItem key={`wa-${item.key}`} onClick={() => void dispatchWhatsApp(item.key, "wa_me")}>
                <MessageCircle className="size-3.5 text-emerald-600" aria-hidden="true" />
                <span>{item.label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        )}

        {mode === "admin" && <DropdownMenuSeparator />}

        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-[11px]">إرسال آلي (WhatsApp Cloud API)</DropdownMenuLabel>
          {TEMPLATE_LABELS.map((item) => (
            <DropdownMenuItem key={`cloud-${item.key}`} onClick={() => void dispatchWhatsApp(item.key, "cloud_api")}>
              <Send className="size-3.5 text-blue-600" aria-hidden="true" />
              <span>Cloud: {item.label}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
