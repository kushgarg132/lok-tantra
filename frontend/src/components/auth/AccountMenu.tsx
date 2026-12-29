"use client";

import "@astryxdesign/core/astryx.css";
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@astryxdesign/core/DropdownMenu";
import { LinkProvider } from "@astryxdesign/core/Link";
import NextLink from "next/link";
import { useTheme } from "@/components/providers/ThemeProvider";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { readTheme, THEME_OPTIONS } from "@/lib/theme";
import type { AuthUser } from "@/types/auth";

const ADMIN_LINKS = [
  { href: "/admin", label: "account.console" },
  { href: "/admin/updates", label: "account.reviewQueue" },
] as const;

const initials = ({ name, email }: AuthUser) =>
  (name?.trim() ? name.trim().split(/\s+/).map((n) => n[0]).join("").slice(0, 2) : email[0] ?? "?").toUpperCase();

/** The signed-in person's menu. Load it with dynamic(): Astryx's menu is too heavy for every visitor's first load. */
export default function AccountMenu({ user, onSignOut }: { user: AuthUser; onSignOut: () => Promise<void> }) {
  const { theme, setTheme } = useTheme();
  return (
    <LinkProvider component={NextLink}>
      <DropdownMenu
        alignment="end"
        menuWidth={240}
        menuMaxHeight={420} // all of it shows: at most six rows and the name
        renderTrigger={(props) => (
          <button {...props} type="button" aria-label={`${initials(user)}, ${t("account.menu")}`} className={`flex size-11 cursor-pointer select-none items-center justify-center rounded-full bg-accent text-[15px] font-semibold text-accent-ink ${focusRing}`}>
            {initials(user)}
          </button>
        )}
        header={(
          <div className="px-3 py-2 font-body">
            {user.name && <p className="m-0 truncate font-semibold text-ink">{user.name}</p>}
            <p className="m-0 truncate text-sm text-ink-muted">{user.email}</p>
          </div>
        )}
      >
        {user.role === "ADMIN" && ADMIN_LINKS.map((l) => <DropdownMenuItem key={l.href} href={l.href} label={t(l.label)} />)}
        {user.role === "ADMIN" && <DropdownMenuDivider />}
        <DropdownMenuRadioGroup label={t("theme.label")} value={theme} onChange={(v) => setTheme(readTheme(v))}>
          {THEME_OPTIONS.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} label={t(o.label)} />)}
        </DropdownMenuRadioGroup>
        <DropdownMenuDivider />
        <DropdownMenuItem label={t("account.signOut")} onClick={() => void onSignOut()} />
      </DropdownMenu>
    </LinkProvider>
  );
}
