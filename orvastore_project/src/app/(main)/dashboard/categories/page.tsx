import type { Metadata } from "next";

import { CategoriesWorkspace } from "./_components/categories-workspace";

export const metadata: Metadata = {
  title: "التصنيفات | ORVA Store",
  description: "إدارة تصنيفات المتجر وربط المنتجات وتنظيم العرض.",
};

export default function CategoriesDashboardPage() {
  return <CategoriesWorkspace />;
}
