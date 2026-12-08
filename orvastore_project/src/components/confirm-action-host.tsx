"use client";

import * as React from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type ConfirmRequest = {
  title: string;
  description: string;
  confirmLabel: string;
  destructive: boolean;
  resolve: (value: boolean) => void;
};

let openConfirm: ((input: Omit<ConfirmRequest, "resolve">) => Promise<boolean>) | null = null;

export function confirmAction(input: {
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
}): Promise<boolean> {
  if (!openConfirm) return Promise.resolve(false);
  return openConfirm({
    title: input.title,
    description: input.description,
    confirmLabel: input.confirmLabel ?? "تأكيد",
    destructive: input.destructive ?? true,
  });
}

export function ConfirmActionHost() {
  const [request, setRequest] = React.useState<ConfirmRequest | null>(null);
  const requestRef = React.useRef<ConfirmRequest | null>(null);

  React.useEffect(() => {
    openConfirm = (input) =>
      new Promise((resolve) => {
        const next = { ...input, resolve };
        requestRef.current = next;
        setRequest(next);
      });
    return () => {
      openConfirm = null;
    };
  }, []);

  const finish = (value: boolean) => {
    const current = requestRef.current;
    requestRef.current = null;
    current?.resolve(value);
    setRequest(null);
  };

  return (
    <AlertDialog
      open={Boolean(request)}
      onOpenChange={(open) => {
        if (!open) finish(false);
      }}
    >
      <AlertDialogContent dir="rtl">
        <AlertDialogHeader>
          <AlertDialogTitle>{request?.title ?? "تأكيد"}</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-pre-line">{request?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>تراجع</AlertDialogCancel>
          <AlertDialogAction variant={request?.destructive ? "destructive" : "default"} onClick={() => finish(true)}>
            {request?.confirmLabel ?? "تأكيد"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
