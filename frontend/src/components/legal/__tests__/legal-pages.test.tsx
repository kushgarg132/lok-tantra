import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import TermsPage from "@/app/terms/page";
import PrivacyPage from "@/app/privacy/page";
import TakedownPage from "@/app/takedown/page";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { grievanceEmail } from "../grievance";
import { t } from "@/lib/i18n";

// Story 13.7: the legal pages (AC 1, 2) and the footer that links them from every page.
const html = (C: () => React.ReactElement) => renderToStaticMarkup(<C />);
// renderToStaticMarkup escapes quotes and apostrophes; compare against the same escaping.
const esc = (s: string) => renderToStaticMarkup(<>{s}</>);

afterEach(() => { vi.unstubAllEnvs(); });

describe("grievanceEmail", () => {
  it("reads one address from NEXT_PUBLIC_GRIEVANCE_EMAIL, else null", () => {
    expect(grievanceEmail()).toBeNull();
    for (const bad of ["", "  ", "nobody", "a@b", "a b@c.in", "a@b.in, c@d.in", "<a@b.in>"]) {
      vi.stubEnv("NEXT_PUBLIC_GRIEVANCE_EMAIL", bad);
      expect(grievanceEmail(), bad).toBeNull();
    }
    vi.stubEnv("NEXT_PUBLIC_GRIEVANCE_EMAIL", "  grievance@example.org ");
    expect(grievanceEmail()).toBe("grievance@example.org");
  });
});

describe("legal pages", () => {
  it.each([
    ["terms", TermsPage, "legal.terms.title"],
    ["privacy", PrivacyPage, "legal.privacy.title"],
    ["takedown", TakedownPage, "legal.takedown.title"],
  ] as const)("%s renders its title and sections, with no address hard-coded", (_n, Page, title) => {
    const out = html(Page);
    expect(out).toContain(`<h1`);
    expect(out).toContain(esc(t(title)));
    expect(out.match(/<h2 /g)?.length).toBeGreaterThan(1);
    expect(out).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(out).not.toContain("mailto:");
  });

  it("privacy covers the DPDP notice, removal requests and the grievance contact (pending: points to /takedown)", () => {
    const out = html(PrivacyPage);
    for (const k of ["legal.privacy.removal.h", "legal.privacy.rights.p1", "legal.privacy.persons.p2", "legal.grievance.heading", "legal.grievance.pending"] as const) {
      expect(out, k).toContain(esc(t(k)));
    }
    expect(out).toContain("Digital Personal Data Protection Act, 2023");
    expect(out).toContain('href="/takedown"');
  });

  it("takedown states the 10-minute cache clear and the 72-hour acknowledgement", () => {
    const out = html(TakedownPage);
    expect(out).toContain("within 10 minutes");
    expect(out).toContain("within 72 hours");
    expect(out).toContain(esc(t("legal.grievance.pendingNoChannel")));
  });

  it("with NEXT_PUBLIC_GRIEVANCE_EMAIL set, privacy and takedown link the address", () => {
    vi.stubEnv("NEXT_PUBLIC_GRIEVANCE_EMAIL", "grievance@example.org");
    for (const Page of [PrivacyPage, TakedownPage]) {
      const out = html(Page);
      expect(out).toContain('<a href="mailto:grievance@example.org"');
      expect(out).toContain("Write to <a");
      expect(out).not.toContain(esc(t("legal.grievance.pending")));
    }
  });
});

it("footer links Terms, Privacy and Takedown", () => {
  const out = renderToStaticMarkup(<SiteFooter />);
  expect(out).toContain("<footer");
  expect(out).toContain(`aria-label="${t("footer.label")}"`);
  for (const href of ["/terms", "/privacy", "/takedown"]) expect(out).toContain(`href="${href}"`);
});
