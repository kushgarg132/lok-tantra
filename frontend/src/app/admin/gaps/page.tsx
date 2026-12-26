import { GapReport } from "@/components/admin/GapReport";

export const metadata = { title: "Unanswered questions — LokTantra Admin" };

export default function GapsPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Unanswered questions</h1>
          <p className="text-sm text-slate-400 mt-1">What Ask could not answer. Question texts are deleted after 90 days; the counts stay.</p>
        </div>
        <GapReport />
      </div>
    </main>
  );
}
