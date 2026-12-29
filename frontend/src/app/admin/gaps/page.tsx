import { AdminPage } from "@/components/admin/AdminPage";
import { GapReport } from "@/components/admin/GapReport";

export const metadata = { title: "Unanswered questions — LokTantra Admin" };

export default function Page() {
  return (
    <AdminPage title="Unanswered questions" lead="What Ask could not answer. Question texts are deleted after 90 days; the counts stay.">
      <GapReport />
    </AdminPage>
  );
}
