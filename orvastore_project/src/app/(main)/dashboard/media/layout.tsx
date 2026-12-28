import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "مكتبة الوسائط | ORVA Store",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
