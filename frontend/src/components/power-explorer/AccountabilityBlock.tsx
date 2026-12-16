import { t } from "@/lib/i18n";
import { accountabilityGroups, type AccountabilityData } from "./accountability-model";

const figureCls = "font-mono tabular-nums text-sm text-ink";

/**
 * Accountability Data (Story 2.4, UX-DR8). The data is the only input: no prop can change which fields
 * render, their order, size or position for a given Person.
 */
export function AccountabilityBlock({ data }: { data: AccountabilityData }) {
  return (
    <div className="space-y-3">
      {accountabilityGroups(data).map((g) => (
        <section key={g.id} className="py-1">
          <h4 className="text-sm font-semibold text-ink">{g.heading}</h4>
          {g.figure && (
            <p className="text-sm text-ink">
              <span className={figureCls}>{g.figure.figure}</span>
              {g.figure.text && <span className="text-ink-muted">{t("profile.separator")}{g.figure.text}</span>}
            </p>
          )}
          {g.rows.length > 0 && (
            <ul>
              {g.rows.map((r, i) => (
                <li key={i} className="border-b border-line-soft py-2 text-sm text-ink last:border-b-0">
                  {r.figure && <span className={figureCls}>{r.figure}{t("profile.separator")}</span>}
                  {r.text}
                </li>
              ))}
            </ul>
          )}
          {g.missing && <p className="text-sm text-ink-muted">{g.missing}</p>}
          {g.footer && <p className="pt-1 font-mono text-xs text-ink-muted">{g.footer}</p>}
        </section>
      ))}
    </div>
  );
}
