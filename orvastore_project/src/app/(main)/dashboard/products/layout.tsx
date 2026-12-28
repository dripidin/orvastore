import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "إدارة المنتجات والمخزون | ORVA Store",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
