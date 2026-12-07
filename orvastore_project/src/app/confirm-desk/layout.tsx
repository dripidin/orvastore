import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "منصة مؤكد الطلبيات | ORVA",
  description: "لوحة عمل مؤكدي الطلبيات — إدارة المكالمات، التتبع الحي والتواصل المباشر مع الإدارة.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function ConfirmDeskLayout({ children }: { children: React.ReactNode }) {
  return (
    <div dir="rtl" lang="ar" className="min-h-screen bg-muted/25 text-foreground antialiased">
      {children}
    </div>
  );
}
