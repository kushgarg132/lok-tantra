import { PersonMerge } from "@/components/admin/PersonMerge";
import UpdateReview from "@/components/admin/UpdateReview";

export const metadata = { title: "Data updates — LokTantra Admin" };

export default function UpdatesPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Data updates</h1>
          <p className="text-sm text-slate-500 mt-1">
            Source changes the updater held back. Approve, edit, reject or match them; undo applied ones.
          </p>
        </div>
        <UpdateReview />
        <PersonMerge />
      </div>
    </main>
  );
}
