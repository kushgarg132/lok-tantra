import { AdminPage } from "@/components/admin/AdminPage";
import ObservabilityDashboard from "@/components/admin/ObservabilityDashboard";

export const metadata = { title: "Monitoring — LokTantra Admin" };

export default function Page() {
  return (
    <AdminPage title="Monitoring" lead="Source health, queue depths, alerts, logs, and how fresh the data is.">
      <ObservabilityDashboard />
    </AdminPage>
  );
}
