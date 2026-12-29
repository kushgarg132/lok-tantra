"use client";

import { ChevronRight, List } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ConstitutionPartView } from "@/types/views/constitution";
import { Button } from "@/components/ui/Button";
import { focusRing } from "@/components/ui/focus";
import { Input } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { articleHref, matchArticles, readerAt, START } from "@/lib/constitution/reader-model";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Item = ConstitutionPartView["articles"][number];

function ArticleLink({ item, current, onPick }: { item: Item; current: string | null; onPick?: () => void }) {
  return (
    <li>
      <Link prefetch={false} href={articleHref(item.number)} onClick={onPick} aria-current={item.number === current ? "page" : undefined}
        className={cn("grid min-h-11 grid-cols-[3.25rem_minmax(0,1fr)] items-baseline rounded-xl px-2 py-2.5 text-[15px] leading-5 no-underline", focusRing, item.number === current ? "bg-accent text-accent-ink" : "text-ink hover:bg-chip")}>
        <span className="font-semibold tabular-nums">{item.number}</span>
        <span>{item.title}{item.repealed && <span className={item.number === current ? "" : "text-ink-muted"}> {t("constitution.repealedMark")}</span>}</span>
      </Link>
    </li>
  );
}

/** Find an Article, or open a Part. Only open Parts put their links in the page. */
function Parts({ parts, current, onPick }: { parts: ConstitutionPartView[]; current: string | null; onPick?: () => void }) {
  const router = useRouter();
  const home = parts.find((p) => p.articles.some((a) => a.number === current))?.number;
  const [open, setOpen] = useState<string[]>(home ? [home] : []);
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (home) setOpen((o) => (o.includes(home) ? o : [...o, home])); }, [home]);
  // Bring the current Article into the list's own view, without moving the page.
  useEffect(() => {
    const link = box.current?.querySelector<HTMLElement>("[aria-current]"), list = box.current?.closest<HTMLElement>("[data-scroll], .overflow-y-auto");
    if (!link || !list) return;
    const l = link.getBoundingClientRect(), b = list.getBoundingClientRect();
    if (l.top < b.top || l.bottom > b.bottom) list.scrollTop += l.top - b.top - b.height / 3;
  }, [current, open]);

  const found = matchArticles(parts, typed);
  return (
    <div ref={box}>
      <form role="search" action="/constitution" onSubmit={(e) => {
        if (!found[0]) return; // the page itself then says that there is no such Article
        e.preventDefault(); onPick?.(); setTyped(""); router.push(articleHref(found[0].number));
      }}>
        <Input name="article" label={t("constitution.find")} placeholder={t("constitution.findHint")} type="search" autoComplete="off" maxLength={80} value={typed} onChange={(e) => setTyped(e.target.value)} />
      </form>
      <p role="status" className="sr-only">{typed.trim() ? t("constitution.found", { n: found.length }) : ""}</p>
      {typed.trim() ? (
        found.length ? <ul className="m-0 mt-3 list-none p-0">{found.slice(0, 40).map((a) => <ArticleLink key={a.number} item={a} current={current} onPick={() => { setTyped(""); onPick?.(); }} />)}</ul>
          : <p className="m-0 mt-4 px-2">{t("constitution.findNone")}</p>
      ) : (
        <ul className="m-0 mt-3 list-none p-0">
          <li><Link prefetch={false} href="/constitution" onClick={onPick} aria-current={current === START ? "page" : undefined}
            className={cn("flex min-h-11 items-center rounded-xl px-2 font-semibold no-underline", focusRing, current === START ? "bg-accent text-accent-ink" : "text-ink hover:bg-chip")}>{t("constitution.preamble")}</Link></li>
          {parts.map((p) => {
            const on = open.includes(p.number);
            return (
              <li key={p.number}>
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? open.filter((x) => x !== p.number) : [...open, p.number])}
                  className={`grid min-h-11 w-full cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)] items-baseline rounded-xl px-2 py-2.5 text-start leading-5 hover:bg-chip ${focusRing}`}>
                  <ChevronRight aria-hidden className={cn("size-4 translate-y-0.5 text-ink-muted transition-transform motion-reduce:transition-none", on && "rotate-90")} />
                  <span><span className="font-semibold">{t("constitution.part", { part: p.number })}</span> <span className="text-[15px]">{p.name}</span></span>
                </button>
                {on && <ul className="m-0 mb-2 list-none p-0 ps-3">{p.articles.map((a) => <ArticleLink key={a.number} item={a} current={current} onPick={onPick} />)}</ul>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The Parts and their Articles: beside the text from 1024 px, in a sheet below that. */
export function PartsNav({ parts }: { parts: ConstitutionPartView[] }) {
  const search = useSearchParams();
  const [sheet, setSheet] = useState(false);
  const at = readerAt(parts, { article: search.get("article") ?? undefined, show: search.get("show") ?? undefined });
  const current = at.show ? null : at.article;
  return (
    <nav aria-label={t("constitution.parts")}>
      <Button variant="secondary" className="lg:hidden" aria-haspopup="dialog" aria-expanded={sheet} onClick={() => setSheet(true)}><List aria-hidden className="size-4" />{t("constitution.partsButton")}</Button>
      <Sheet open={sheet} onClose={() => setSheet(false)} label={t("constitution.parts")}><Parts parts={parts} current={current} onPick={() => setSheet(false)} /></Sheet>
      <div data-scroll="" className="hidden overscroll-contain lg:sticky lg:top-24 lg:block lg:max-h-[calc(100dvh-7.5rem)] lg:overflow-y-auto lg:p-1"><Parts parts={parts} current={current} /></div>
    </nav>
  );
}
