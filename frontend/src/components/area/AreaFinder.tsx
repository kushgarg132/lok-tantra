import Form from "next/form";
import { Input } from "@/components/ui/Input";
import { t } from "@/lib/i18n";
import { FindButton } from "./FindButton";

const row = "grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3";

/** By PIN code or by name (the States are links in Area). Plain forms: they work before the script loads, and the address keeps the question. */
export function AreaFinder({ action, asked, bad }: { action: string; asked: { pin?: string; q?: string }; bad: string | null }) {
  return (
    // key: Back brings the earlier question into the fields.
    <div key={`${asked.pin}|${asked.q}`} className="mt-6 grid items-start gap-x-12 gap-y-4 md:grid-cols-2">
      <div>
        <Form action={action} className={row}>
          <Input name="pin" label={t("area.pin")} defaultValue={asked.pin} inputMode="numeric" autoComplete="postal-code" maxLength={10} required className="tabular-nums"
            aria-invalid={bad ? true : undefined} aria-describedby={bad ? "pin-bad" : undefined} />
          <FindButton />
        </Form>
        {bad && <p id="pin-bad" role="alert" className="m-0 mt-2 font-semibold">{bad}</p>}
      </div>
      <Form action={action} className={row}>
        <Input name="q" label={t("area.name")} defaultValue={asked.q} type="search" autoComplete="off" maxLength={100} required />
        <FindButton variant="secondary" />
      </Form>
    </div>
  );
}
