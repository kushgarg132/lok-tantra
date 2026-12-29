import { AdminPage } from "@/components/admin/AdminPage";
import { PersonMerge } from "@/components/admin/PersonMerge";
import UpdateReview from "@/components/admin/UpdateReview";

export const metadata = { title: "Data updates — LokTantra Admin" };

export default function Page() {
  return (
    <AdminPage title="Data updates" lead="Source changes the updater held back. Approve, edit, reject or match them; undo applied ones.">
      <UpdateReview />
      <PersonMerge />
    </AdminPage>
  );
}
