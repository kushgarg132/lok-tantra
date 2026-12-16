import { SuppressionAdmin } from "@/components/admin/SuppressionAdmin";

export const metadata = { title: "Hidden facts — LokTantra Admin" };

export default function SuppressionsPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Hidden facts</h1>
          <p className="text-sm text-slate-500 mt-1">
            Hide a Fact everywhere: the API at once, cached pages within 10 minutes. Unhide to undo.
          </p>
        </div>
        <SuppressionAdmin />
      </div>
    </main>
  );
}
