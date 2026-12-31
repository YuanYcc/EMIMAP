"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FolderOpen } from "lucide-react";
import { watchTrips } from "@/lib/geo/trip-store";

export function LocalTrips({ scope }: { scope: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => watchTrips(scope, setCount), [scope]);
  return (
    <Link href="/map?panel=route#trips" prefetch={false}>
      <FolderOpen size={16} />
      本机行程{count > 0 && <b>{count}</b>}
    </Link>
  );
}
