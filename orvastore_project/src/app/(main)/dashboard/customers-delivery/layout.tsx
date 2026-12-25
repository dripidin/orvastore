import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "الزبائن والتوصيل | ORVA Store",
  description: "متابعة استلام الزبائن ومزامنة شحنات التوصيل — ORVA Store",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
