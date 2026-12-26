import { AuditSampleAdmin } from "@/components/admin/AuditSampleAdmin";

export const metadata = { title: "Accuracy audit — LokTantra Admin" };

export default function AuditSamplesPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Accuracy audit</h1>
          <p className="text-sm text-slate-400 mt-1">
            Each month up to 30 current office holders per level are drawn at random. Check each claim, as shown on the day of the draw,
            against a second source that does not copy the first. A level&apos;s result shows on /coverage once all of its month is checked.
          </p>
        </div>
        <AuditSampleAdmin />
      </div>
    </main>
  );
}
