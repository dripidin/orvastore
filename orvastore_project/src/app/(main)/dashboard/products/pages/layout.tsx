import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "صفحات المتجر وخريطة الموقع | ORVA Store",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
