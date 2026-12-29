import type { AlertEvaluation, AlertEvent } from "@/types/observability";
import { timeAgo } from "./time";
import { badge, badgeWarn, panel, scroll } from "./ui";

const Severity = ({ s }: { s: string }) => <span className={s === "info" ? badge : badgeWarn}>{s}</span>;
const cell = "border-t border-line-soft px-3 py-2 text-left align-top";

export default function AlertList({ active, history }: { active: AlertEvaluation[]; history: AlertEvent[] }) {
  return (
    <div className="grid grid-cols-1 gap-6">
      <section aria-labelledby="alerts-now">
        <h3 id="alerts-now" className="m-0 mb-2 text-base font-semibold">Active now</h3>
        {!active.length ? <p className="m-0 text-ink-muted">No active alerts.</p> : (
          <ul className="m-0 list-none grid grid-cols-1 gap-2 p-0">
            {active.map((a) => (
              <li key={a.rule.id} className={panel}>
                <p className="m-0 flex flex-wrap items-center gap-2 font-semibold"><Severity s={a.rule.severity} />{a.rule.name}</p>
                {a.message && <p className="m-0 mt-1 text-sm text-ink-muted">{a.message}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {history.length > 0 && (
        <section aria-labelledby="alerts-before">
          <h3 id="alerts-before" className="m-0 mb-2 text-base font-semibold">Recent history</h3>
          <div className={`${panel} ${scroll}`}>
            <table className="w-full border-collapse text-sm">
              <thead className="text-ink-muted"><tr>{["Rule", "Severity", "Message", "When"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr></thead>
              <tbody>
                {history.slice(0, 20).map((h) => (
                  <tr key={h.id}><td className={cell}>{h.rule}</td><td className={cell}><Severity s={h.severity} /></td><td className={cell}>{h.message}</td><td className={`${cell} whitespace-nowrap`}>{timeAgo(h.createdAt)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
