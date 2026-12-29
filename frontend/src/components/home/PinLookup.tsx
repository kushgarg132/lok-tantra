import Form from "next/form";
import { FindButton } from "@/components/area/FindButton";
import { Input } from "@/components/ui/Input";
import { t } from "@/lib/i18n";

/** Who represents you: the PIN code goes to Your area, the one place that answers it. */
export const PinLookup = () => (
  <section aria-labelledby="home-pin" className="surface-clear rounded-card p-5">
    <h2 id="home-pin" className="m-0 font-display text-2xl font-medium tracking-[-0.01em]">{t("home.pin.title")}</h2>
    <p className="m-0 mt-2 text-ink-muted">{t("home.pin.lead")}</p>
    <Form action="/representatives" className="mt-4 flex gap-2">
      <div className="min-w-0 flex-1">
        <Input name="pin" label={t("home.pin.label")} hideLabel placeholder={t("home.pin.label")} inputMode="numeric" autoComplete="postal-code" maxLength={10} required className="tabular-nums" />
      </div>
      <FindButton />
    </Form>
  </section>
);
