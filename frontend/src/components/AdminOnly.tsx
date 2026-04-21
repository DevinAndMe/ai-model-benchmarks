import type { ReactNode } from "react";
import { isAdminMode } from "@/lib/adminMode";

export function AdminOnly({ children }: { children: ReactNode }) {
  if (!isAdminMode()) return null;
  return <>{children}</>;
}
