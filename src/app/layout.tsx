import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import { BrandHeader } from "@/components/BrandHeader";
import { DisclaimerBanner } from "@/components/DisclaimerBanner";
import "@/styles/tokens.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-fraunces",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://naseeb.one"),
  title: {
    default: "Find Your Naseeb",
    template: "%s · Find Your Naseeb",
  },
  description:
    "A marriage platform where a trusted scholar makes the match, guides the conversation and brings in the families. Not a dating app.",
  alternates: {
    canonical: "https://naseeb.one",
  },
  icons: {
    icon: [
      { url: "/brand/favicon.svg", type: "image/svg+xml" },
      { url: "/brand/png/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/brand/png/app-icon-180.png",
  },
  openGraph: {
    type: "website",
    url: "https://naseeb.one",
    siteName: "Find Your Naseeb",
    title: "Find Your Naseeb",
    description:
      "Editorial concept and entry shell for Find Your Naseeb. Draft specification, non-fatwa preview.",
  },
};

export const viewport: Viewport = {
  themeColor: "#3E685B",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${fraunces.variable} ${plusJakartaSans.variable}`}
    >
      <body>
        <DisclaimerBanner />
        <BrandHeader />
        <main id="top">{children}</main>
        <footer className="site-footer">
          <div className="wrap site-footer__inner">
            <span className="site-footer__brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/mark-on-light.svg" alt="" width={20} height={20} aria-hidden="true" />
              Find Your Naseeb
            </span>
            <nav className="site-footer__links" aria-label="Footer navigation">
              <Link href="/">Overview</Link>
              <Link href="/auth">Sign in</Link>
              <Link href="/seeker">Seeker</Link>
              <Link href="/wali">Wali</Link>
              <Link href="/scholar">Scholar</Link>
              <Link href="/admin">Admin</Link>
              <Link href="/closure">Closure</Link>
            </nav>
            <span>Draft specification &middot; Non-fatwa concept</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
