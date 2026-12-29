import { AdminPage } from "@/components/admin/AdminPage";
import { SuppressionAdmin } from "@/components/admin/SuppressionAdmin";

export const metadata = { title: "Hidden facts — LokTantra Admin" };

export default function Page() {
  return (
    <AdminPage title="Hidden facts" lead="Hide a Fact everywhere: the API at once, cached pages within 10 minutes. Unhide to undo.">
      <SuppressionAdmin />
    </AdminPage>
  );
}
