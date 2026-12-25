"use client";

import * as React from "react";

import { AlertCircle, Bell, CheckCircle2, Eye, EyeOff, Key, Loader2, Save, Send, Trash2, Zap } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface TelegramGatewayPanelProps {
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  botToken: string;
  onBotTokenChange: (value: string) => void;
  chatId: string;
  onChatIdChange: (value: string) => void;
  hasSavedBotToken: boolean;
  botTokenMask?: string;
  isConfigured: boolean;
  status?: string;
  saving: boolean;
  testing: boolean;
  sendingTestAlert: boolean;
  verifiedReadyToSave: boolean;
  alertPreview: string | null;
  feedback: { type: "success" | "error" | "info"; message: string } | null;
  onSave: () => void;
  onTest: () => void;
  onSendTestAlert: () => void;
  onClear: () => void;
  isDirty?: boolean;
}

export function TelegramGatewayPanel({
  enabled,
  onEnabledChange,
  botToken,
  onBotTokenChange,
  chatId,
  onChatIdChange,
  hasSavedBotToken,
  botTokenMask,
  isConfigured,
  saving,
  testing,
  sendingTestAlert,
  verifiedReadyToSave,
  alertPreview,
  feedback,
  onSave,
  onTest,
  onSendTestAlert,
  onClear,
  isDirty = false,
}: TelegramGatewayPanelProps) {
  const [showToken, setShowToken] = React.useState(false);

  return (
    <Card dir="rtl" unsaved={isDirty}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 font-bold text-base">
            <Bell className="size-4 text-primary" aria-hidden="true" />
            <span>بوابة إشعارات تيليجرام اللحظية — بوت ORVA Store</span>
          </CardTitle>
          <Badge
            variant="outline"
            className={
              isConfigured
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "text-muted-foreground"
            }
          >
            {isConfigured ? "متصل ونشط (ORVA Store)" : "غير مهيأ"}
          </Badge>
        </div>
        <CardDescription className="text-xs">
          استقبل إشعارات الطلبيات الجديدة فوراً عبر بوت ORVA Store، واختبر الإرسال الفعلي مع معاينة الرسالة قبل تثبيت
          الحفظ.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        {feedback && (
          <Alert variant={feedback.type === "error" ? "destructive" : "default"} className="py-2.5">
            {feedback.type === "error" ? <AlertCircle className="size-4" /> : <CheckCircle2 className="size-4" />}
            <AlertTitle className="font-bold text-xs">
              {feedback.type === "error" ? "تنبيه" : "نتيجة الفحص والإرسال"}
            </AlertTitle>
            <AlertDescription className="mt-0.5 text-xs">{feedback.message}</AlertDescription>
          </Alert>
        )}

        <div className="flex items-center justify-between rounded-xl border bg-muted/20 p-3">
          <div className="space-y-0.5">
            <Label htmlFor="tg-toggle" className="cursor-pointer font-bold text-xs">
              تفعيل إشعارات تيليجرام الفورية (ORVA Alerts)
            </Label>
            <div className="text-[11px] text-muted-foreground">
              إرسال التنبيهات الفورية لقناة أو حساب الإدارة عند تسجيل طلبات جديدة.
            </div>
          </div>
          <Switch id="tg-toggle" checked={enabled} onCheckedChange={onEnabledChange} />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="tg-bot-token" className="font-semibold text-xs">
                رمز بوت ORVA (Telegram Bot Token):
              </Label>
              {(isConfigured || hasSavedBotToken) && (
                <Badge variant="outline" className="border-emerald-300 text-[10px] text-emerald-600">
                  محفوظ ومحمي ({botTokenMask ?? "••••"})
                </Badge>
              )}
            </div>
            <div className="relative">
              <Input
                id="tg-bot-token"
                type={showToken ? "text" : "password"}
                autoComplete="off"
                placeholder={
                  isConfigured || hasSavedBotToken
                    ? `${botTokenMask ?? "••••••••••••••••••••"} (محفوظ على الخادم — اتركه فارغاً للإبقاء عليه)`
                    : "أدخل رمز Telegram Bot Token من @BotFather"
                }
                value={botToken}
                onChange={(e) => onBotTokenChange(e.target.value)}
                className="pr-16 font-mono text-xs"
                dir="ltr"
              />
              <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? "إخفاء رمز بوت تيليجرام" : "إظهار رمز بوت تيليجرام"}
                >
                  {showToken ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </Button>
                <Key className="pointer-events-none size-3.5 text-muted-foreground" />
              </div>
            </div>
            <div className="text-[11px] text-muted-foreground">
              يمكنك اختبار رمز جديد ومعاينة الإشعار قبل الضغط على زر الحفظ لتشفيره على الخادم.
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="tg-chat-id" className="font-semibold text-xs">
              معرّف القناة أو المحادثة (Telegram Chat ID):
            </Label>
            <Input
              id="tg-chat-id"
              type="text"
              placeholder="مثال: -1003965560132 أو 123456789"
              value={chatId}
              onChange={(e) => onChatIdChange(e.target.value)}
              className="font-mono text-xs"
              dir="ltr"
            />
            <div className="text-[11px] text-muted-foreground">
              معرف القناة الإدارية أو المحادثة الخاصة باستقبال طلبيات ORVA Store.
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-sky-50/40 p-3 dark:border-sky-900/50 dark:bg-sky-950/20">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSendTestAlert}
              disabled={sendingTestAlert || (!botToken.trim() && !isConfigured && !hasSavedBotToken) || !chatId.trim()}
              className="h-8 gap-1.5 border-sky-400 bg-background text-sky-700 text-xs hover:bg-sky-100/70 dark:text-sky-300 dark:hover:bg-sky-950/50"
            >
              {sendingTestAlert ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              <span>إرسال إشعار تجريبي (Send Test Alert)</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onTest}
              disabled={testing}
              className="h-8 gap-1.5 bg-background text-xs"
            >
              {testing ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
              <span>فحص اتصال البوت (getMe)</span>
            </Button>
          </div>
          <Button type="button" size="sm" onClick={onSave} disabled={saving} className="h-8 gap-1.5 text-xs">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>{verifiedReadyToSave ? "حفظ إعدادات تيليجرام بعد الفحص" : "حفظ إعدادات تيليجرام"}</span>
          </Button>
        </div>

        <div className="space-y-2 rounded-xl border bg-card p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-foreground">
              {alertPreview
                ? "المعاينة الحية للإشعار التجريبي المُرسل:"
                : "نموذج ومعاينة إشعار الطلب الجديد (ORVA Store):"}
            </div>
            <Badge
              variant="outline"
              className={
                verifiedReadyToSave
                  ? "border-emerald-400 bg-emerald-50 text-[10px] text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "text-[10px]"
              }
            >
              {verifiedReadyToSave ? "تم الفحص — جاهز للحفظ" : "تنسيق ORVA الرسمي"}
            </Badge>
          </div>
          {alertPreview ? (
            <pre className="whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100 leading-relaxed dark:bg-muted dark:text-foreground">
              {alertPreview}
            </pre>
          ) : (
            <div className="rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100 leading-relaxed dark:bg-muted dark:text-foreground">
              طلب جديد — ORVA Store: باك كومبريسار و المفاتيح 4 في 1 (4,950 د.ج)
              <br />
              ━━━━━━━━━━━━━━━━━━
              <br />
              رقم الطلب: ORVA-4950 · الاسم: أمين بن علي · الهاتف: 0550123456
              <br />
              الولاية: 16 - الجزائر العاصمة — باب الزوار · توصيل للمكتب (Stop Desk)
              <br />
              المجموع الكلي (COD): 5,450 د.ج
            </div>
          )}
        </div>
      </CardContent>

      <CardFooter className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t bg-card/95 px-4 py-2.5 backdrop-blur">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button size="sm" onClick={onSave} disabled={saving} className="h-8 gap-1.5 text-xs">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>{verifiedReadyToSave ? "حفظ إعدادات تيليجرام بعد الفحص" : "حفظ إعدادات تيليجرام"}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onSendTestAlert}
            disabled={sendingTestAlert || (!botToken.trim() && !isConfigured && !hasSavedBotToken) || !chatId.trim()}
            className="h-8 gap-1.5 text-xs"
          >
            {sendingTestAlert ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            <span>إرسال إشعار تجريبي</span>
          </Button>
        </div>
        {isConfigured && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            disabled={saving}
            className="h-8 gap-1.5 text-destructive text-xs hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
            <span>مسح التوكن</span>
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
