import Link from "next/link";
import { GROUP_SORT_KEYS } from "@/types/views/group";
import type { TableBlock as Block } from "@/types/answer-card";
import { GroupTable } from "@/components/coverage/GroupTable";
import { focusRing } from "@/components/ui/focus";
import { t, type MessageKey } from "@/lib/i18n";

/** The first rows of a group (Story 12.8); sorting and the rest are on its page. The Sources are on the card itself. */
export function TableBlock({ block: b }: { block: Block }) {
  // A party column without a party in these rows is left out, as on the page.
  const keys = GROUP_SORT_KEYS.filter((k) => k !== "assets" && k !== "attendance" && (k !== "party" || b.rows.some((r) => r.holder?.party)));
  return (
    <div className="border-l-2 border-accent pl-4 font-body text-ink">
      <GroupTable kind={b.kind} rows={b.rows} sortKeys={keys} caption={b.title} compact />
      <p className="m-0 mt-3 text-sm">
        {t(`group.orderNote.${b.order}` as MessageKey)}{" "}
        <Link href={b.href} className={`underline ${focusRing}`}>{b.total > b.rows.length ? t("card.more", { n: b.total - b.rows.length }) : t("group.open")}</Link>
      </p>
    </div>
  );
}
