"use client";

import * as React from "react";

import { Building2, Home, Loader2, Send, Truck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { StaffOrderQueueItem } from "@/lib/team/confirmation-team";

export interface StaffCourierOption {
  id: string;
  name: string;
  nameAr: string;
  isActive: boolean;
  isDefault: boolean;
  supportsStopDesk: boolean;
}

interface ConfirmDeskPushDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: StaffOrderQueueItem | null;
  couriers: StaffCourierOption[];
  submitting: boolean;
  onConfirmPush: (payload: {
    orderId: string;
    courierId: string;
    deliveryType: "DOMICILE" | "STOP_DESK";
    address: string;
    note: string;
  }) => Promise<void>;
}

export function ConfirmDeskPushDialog({
  open,
  onOpenChange,
  order,
  couriers,
  submitting,
  onConfirmPush,
}: ConfirmDeskPushDialogProps) {
  const defaultCourier = React.useMemo(
    () => couriers.find((c) => c.isDefault)?.id ?? couriers[0]?.id ?? "redex",
    [couriers],
  );

  const [courierId, setCourierId] = React.useState(defaultCourier);
  const [deliveryType, setDeliveryType] = React.useState<"DOMICILE" | "STOP_DESK">("DOMICILE");
  const [address, setAddress] = React.useState("");
  const [note, setNote] = React.useState("");

  React.useEffect(() => {
    if (!order || !open) return;
    setCourierId(order.courierId ?? defaultCourier);
    setDeliveryType(order.deliveryType === "STOP_DESK" ? "STOP_DESK" : "DOMICILE");
    setAddress(order.deliveryAddress || order.commune || "");
    setNote("");
  }, [order, open, defaultCourier]);

  if (!order) return null;

  const selectedCourier = couriers.find((c) => c.id === courierId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConfirmPush({
      orderId: order.id,
      courierId,
      deliveryType,
      address: address.trim(),
      note: note.trim(),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:w-fit sm:max-w-[min(100%,28rem)]" dir="rtl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 pe-6 font-bold text-base">
            <Truck className="size-4 text-primary" />
            <span>إرسال الطلب إلى شركة التوصيل</span>
            <span dir="ltr" className="rounded bg-muted px-2 py-0.5 font-mono text-muted-foreground text-xs">
              {order.orderNumber}
            </span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            توليد بوليصة الشحن وتحديث حالة الطلبية إلى «مرسل للشحن» مباشرة في النظام.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-2 rounded-lg border bg-muted/30 p-3 text-xs sm:grid-cols-2">
            <div className="min-w-0">
              <span className="text-muted-foreground">الزبون: </span>
              <span className="font-semibold text-foreground">{order.customerName}</span>
            </div>
            <div className="min-w-0">
              <span className="text-muted-foreground">الوجهة: </span>
              <span className="font-semibold text-foreground">
                {order.wilaya} — {order.commune}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-muted-foreground">المنتج: </span>
              <span className="font-semibold text-foreground">
                {order.productName} ({order.quantity}×)
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-muted-foreground">الإجمالي المستحق: </span>
              <span className="font-bold text-primary">{order.totalPayable.toLocaleString("en-US")} دج</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="push-courier" className="font-semibold text-xs">
              شركة التوصيل
            </Label>
            <Select
              value={courierId}
              onValueChange={(val) => {
                if (val) setCourierId(val);
              }}
            >
              <SelectTrigger id="push-courier" className="h-9 w-full text-xs">
                <SelectValue placeholder="اختر شركة التوصيل" />
              </SelectTrigger>
              <SelectContent>
                {couriers.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">
                    {c.nameAr} ({c.name}){c.isDefault ? " — الافتراضية" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="font-semibold text-xs">نمط التوصيل</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant={deliveryType === "DOMICILE" ? "default" : "outline"}
                size="sm"
                className="justify-center gap-1.5 text-xs"
                onClick={() => setDeliveryType("DOMICILE")}
              >
                <Home className="size-3.5" />
                للمنزل (Domicile)
              </Button>
              <Button
                type="button"
                variant={deliveryType === "STOP_DESK" ? "default" : "outline"}
                size="sm"
                disabled={selectedCourier ? !selectedCourier.supportsStopDesk : false}
                className="justify-center gap-1.5 text-xs"
                onClick={() => setDeliveryType("STOP_DESK")}
              >
                <Building2 className="size-3.5" />
                للمكتب (Stop Desk)
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="push-address" className="font-semibold text-xs">
              العنوان التفصيلي أو اسم المكتب
            </Label>
            <Input
              id="push-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="الحي / الشارع / نقطة الاستلام..."
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="push-note" className="font-semibold text-xs">
              ملاحظة لمندوب التوصيل (اختياري)
            </Label>
            <Textarea
              id="push-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثال: الاتصال بالزبون قبل التوصيل بساعة..."
              className="resize-none text-xs"
            />
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={submitting}>
              إلغاء
            </Button>
            <Button type="submit" size="sm" disabled={submitting} className="gap-1.5 font-bold">
              {submitting ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              إرسال وتوليد التتبع
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
