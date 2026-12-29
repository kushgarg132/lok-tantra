"use client";

import { useId, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import type { ReportFiled } from "@/types/reports";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { focusRing, labelCaps, motionColors } from "@/components/ui/focus";
import { ApiError, apiFetch } from "@/lib/api/client";
import { t, type MessageKey } from "@/lib/i18n";
import { draftProblem, failureKey, reportBody, type ReportField } from "./report-model";

const Dialog = dynamic(() => import("@/components/ui/Dialog").then((m) => m.Dialog));

const control = `min-h-11 w-full rounded-card border border-line bg-surface px-3 font-body text-base text-ink ${motionColors} ${focusRing}`;

type State = { kind: "idle" } | { kind: "sending" } | { kind: "failed"; key: MessageKey } | { kind: "done"; token: string };

/**
 * Report an error (Story 13.5, UX-DR31, CV-FR-19): a modal dialog on a Fact block. It traps focus, closes on Escape and
 * returns focus to the trigger. No login, no email; the reader gets a private status link once.
 */
export function ReportError({ fact, fields }: { fact: string; fields: ReportField[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [ref, setRef] = useState(fields[0]?.ref ?? "");
  const [value, setValue] = useState("");
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  if (!fields.length) return null;

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next && state.kind === "done") { // a new report starts blank; an unsent draft is kept
      setValue(""); setLink(""); setNote(""); setState({ kind: "idle" });
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const draft = { ref, value, link, note, website };
    const problem = draftProblem(draft);
    if (problem) return setState({ kind: "failed", key: problem });
    setState({ kind: "sending" });
    try {
      const { token } = await apiFetch<ReportFiled>("/api/reports", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(reportBody(draft)),
      });
      setState({ kind: "done", token });
    } catch (err) {
      setState({ kind: "failed", key: err instanceof ApiError ? failureKey(err.status) : "report.failed.other" });
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={t("report.open", { fact })}
        className={`mt-1 inline-flex min-h-11 cursor-pointer items-center rounded-card px-1 text-sm text-ink-muted underline hover:text-ink ${motionColors} ${focusRing}`}
      >
        {t("report.trigger")}
      </button>
      {open && (
        <Dialog open onOpenChange={onOpenChange} title={t("report.title")} description={`${fact}. ${t("report.privacy")}`}>
          {state.kind === "done" ? (
            <div role="status" className="mt-4 flex flex-col gap-3">
              <p className="m-0">{t("report.thanks")}</p>
              <p className="m-0 text-sm text-ink-muted">{t("report.keepLink")}</p>
              <a href={`/report/${state.token}`} className={`break-all underline ${focusRing}`}>{t("report.follow")}</a>
              <Button variant="secondary" onClick={() => onOpenChange(false)}>{t("ui.close")}</Button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-3">
              {fields.length > 1 ? (
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${id}-field`} className={`${labelCaps} text-ink-muted`}>{t("report.field")}</label>
                  <select id={`${id}-field`} value={ref} onChange={(e) => setRef(e.target.value)} className={control}>
                    {fields.map((f) => <option key={f.ref} value={f.ref}>{f.label}</option>)}
                  </select>
                </div>
              ) : (
                <p className="m-0"><span className={`${labelCaps} text-ink-muted`}>{t("report.field")}:</span> {fields[0].label}</p>
              )}
              <Input label={t("report.value")} value={value} onChange={(e) => setValue(e.target.value)} maxLength={500} autoComplete="off" />
              <Input label={t("report.link")} type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} maxLength={2000} placeholder="https://" />
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-note`} className={`${labelCaps} text-ink-muted`}>{t("report.note")}</label>
                <textarea id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={3} className={`${control} py-2`} />
              </div>
              {/* Honeypot (Story 13.4): off-screen and out of the tab order; a person never fills it, a bot often does. */}
              <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label>Website<input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
              </div>
              {state.kind === "failed" && <p role="alert" className="m-0 text-sm font-semibold text-ink">{t(state.key)}</p>}
              <Button type="submit" disabled={state.kind === "sending"}>{t(state.kind === "sending" ? "report.sending" : "report.send")}</Button>
            </form>
          )}
        </Dialog>
      )}
    </>
  );
}
