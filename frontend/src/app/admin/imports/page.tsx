import { AdminPage } from "@/components/admin/AdminPage";
import { HandEntryForm } from "@/components/admin/HandEntryForm";
import { ImportAdmin } from "@/components/admin/ImportAdmin";

export const metadata = { title: "Manual import — LokTantra Admin" };

export default function Page() {
  return (
    <AdminPage title="Manual import" lead="Load a saved file of a source the updater cannot reach. It goes through the same checks and Review Queue as a scheduled run.">
      <HandEntryForm />
      <ImportAdmin />
    </AdminPage>
  );
}
