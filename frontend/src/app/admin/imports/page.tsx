import { HandEntryForm } from "@/components/admin/HandEntryForm";
import { ImportAdmin } from "@/components/admin/ImportAdmin";

export const metadata = { title: "Manual import — LokTantra Admin" };

export default function ImportsPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Manual import</h1>
          <p className="text-sm text-slate-500 mt-1">
            Load a saved file of a source the updater cannot reach. It goes through the same checks and Review Queue as a scheduled run.
          </p>
        </div>
        <HandEntryForm />
        <ImportAdmin />
      </div>
    </main>
  );
}
