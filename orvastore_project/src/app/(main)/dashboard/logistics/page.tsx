import type { Metadata } from "next";

import { Logistics } from "./_components/logistics";

// Import this stylesheet in any page or component that renders country flag classes.
import "@/styles/flag-icons/flags.css";

export const metadata: Metadata = {
  title: "الشحن والولايات | ORVA Store",
  description: "إدارة وجهات الشحن عبر 69 ولاية واختيار مركز الانطلاق وتتبع بوليصات التوصيل.",
};

export default function Page() {
  return <Logistics />;
}
