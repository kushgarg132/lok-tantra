import type { Metadata } from "next";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import AuthProvider from "@/components/auth/AuthProvider";
import { Header } from "@/components/layout/Header";
import { MobileSidebar } from "@/components/layout/MobileSidebar";
import { Footer } from "@/components/layout/Footer";
import { Fraunces, Source_Sans_3, Noto_Serif_Devanagari, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";

const fraunces = Fraunces({ subsets: ["latin"], axes: ["opsz"], variable: "--font-fraunces", display: "swap" });
const sourceSans = Source_Sans_3({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-source-sans", display: "swap" });
const notoSerifDeva = Noto_Serif_Devanagari({ subsets: ["devanagari"], weight: ["400", "600"], variable: "--font-noto-serif-deva", display: "swap" });
const notoSansDeva = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "600"], variable: "--font-noto-sans-deva", display: "swap" });
const fontVars = [fraunces, sourceSans, notoSerifDeva, notoSansDeva].map((f) => f.variable).join(" ");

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
    ],
    apple: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={fontVars} suppressHydrationWarning>
      <body className="min-h-screen flex flex-col">
        <AuthProvider>
          <ThemeProvider>
            <Header />
            <MobileSidebar />
            <main className="flex-1">{children}</main>
            <Footer />
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
