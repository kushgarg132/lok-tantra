import { AdminPage } from "@/components/admin/AdminPage";
import AuditLogViewer from "@/components/admin/AuditLog";
import ModerationQueue from "@/components/admin/ModerationQueue";
import { h2 } from "@/components/admin/ui";

export const metadata = { title: "Moderation — LokTantra Admin" };

export default function Page() {
  return (
    <AdminPage title="Moderation" lead="Review flagged content, so that LokTantra stays accurate, neutral and trustworthy.">
      <section aria-labelledby="flags">
        <h2 id="flags" className={`${h2} mb-4`}>Flagged content</h2>
        <ModerationQueue />
      </section>
      <section aria-labelledby="audit-log">
        <h2 id="audit-log" className={`${h2} mb-4`}>Audit log</h2>
        <AuditLogViewer />
      </section>
    </AdminPage>
  );
}
