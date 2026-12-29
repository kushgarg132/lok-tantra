import type { Metadata } from "next";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import AuthProvider from "@/components/auth/AuthProvider";
import { AppShell } from "@/components/shell/AppShell";
import { THEME_SCRIPT } from "@/lib/theme";
import { coveragePublic } from "@shared/flags";
import { Funnel_Display, Funnel_Sans, Noto_Sans_Devanagari, Wix_Madefor_Display, Wix_Madefor_Text } from "next/font/google";
import "./globals.css";

// Not preloaded: the browser fetches only the active theme's pair, and the Hindi font only when Hindi is on the page.
const funnelDisplay = Funnel_Display({ subsets: ["latin"], variable: "--font-funnel-display", display: "swap", preload: false });
const funnelSans = Funnel_Sans({ subsets: ["latin"], variable: "--font-funnel-sans", display: "swap", preload: false });
const madeforDisplay = Wix_Madefor_Display({ subsets: ["latin"], variable: "--font-madefor-display", display: "swap", preload: false });
const madeforText = Wix_Madefor_Text({ subsets: ["latin"], variable: "--font-madefor-text", display: "swap", preload: false });
const notoSansDeva = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "600"], variable: "--font-noto-sans-deva", display: "swap", preload: false });
const fontVars = [funnelDisplay, funnelSans, madeforDisplay, madeforText, notoSansDeva].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  title: {
    default: "LokTantra — Indian Democracy Platform",
    template: "%s | LokTantra",
  },
  description:
    "The operating system for understanding Indian democracy. Explore governance, constitution, elections, and civic participation interactively.",
  keywords: [
    "Indian democracy",
    "Constitution of India",
    "governance",
    "elections",
    "Parliament",
    "UPSC",
    "civic education",
  ],
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-astryx-theme="loktantra" className={fontVars} suppressHydrationWarning>
      <body className="min-h-screen flex flex-col">
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <AuthProvider>
          <ThemeProvider>
            <AppShell coveragePublic={coveragePublic()}>{children}</AppShell>
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
