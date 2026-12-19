import type { Metadata } from "next";
import { Library } from "@/components/library/library";

export const metadata: Metadata = { title: "项目资料库" };

export default function LibraryPage() {
  return <Library />;
}
