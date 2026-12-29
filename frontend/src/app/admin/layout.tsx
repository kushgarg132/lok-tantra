import type { ReactNode } from "react";
import { AdminNav } from "@/components/admin/AdminNav";
import { page } from "@/components/ui/page";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`${page} w-full`}>
      <AdminNav />
      <div className="mt-8">{children}</div>
    </div>
  );
}
