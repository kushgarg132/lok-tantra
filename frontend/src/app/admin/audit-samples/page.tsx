import { AdminPage } from "@/components/admin/AdminPage";
import { AuditSampleAdmin } from "@/components/admin/AuditSampleAdmin";

export const metadata = { title: "Accuracy audit — LokTantra Admin" };

export default function Page() {
  return (
    <AdminPage title="Accuracy audit" lead="Each month up to 30 current office holders per level are drawn at random. Check each claim, as shown on the day of the draw, against a second source that does not copy the first. A level's result shows on /coverage once all of its month is checked.">
      <AuditSampleAdmin />
    </AdminPage>
  );
}
