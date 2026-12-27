import type { Metadata, Viewport } from "next";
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
    default: "Find Your Naseeb — naseeb.one",
    template: "%s · Find Your Naseeb",
  },
  description:
    "A marriage platform where a trusted scholar makes the match, guides the conversation and brings in the families. Not a dating app.",
  alternates: {
    canonical: "https://naseeb.one",
  },
  openGraph: {
    type: "website",
    url: "https://naseeb.one",
    siteName: "Find Your Naseeb",
    title: "Find Your Naseeb — naseeb.one",
    description:
      "Editorial concept and entry shell for Find Your Naseeb (naseeb.one). Draft specification, non-fatwa preview.",
  },
};

export const viewport: Viewport = {
  themeColor: "#0C1C17",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${plusJakartaSans.variable}`}
    >
      <body>
        <DisclaimerBanner />
        <BrandHeader />
        <main id="top">{children}</main>
        <footer className="site-footer">
          <div className="wrap site-footer__inner">
            <span>Find Your Naseeb &middot; naseeb.one</span>
            <span>Draft specification &middot; Non-fatwa concept shell</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
