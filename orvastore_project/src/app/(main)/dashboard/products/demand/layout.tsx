import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "خريطة الطلب حسب الولايات | ORVA Store",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
