import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Literata } from "next/font/google";
import { DESCRIPTION, SITE_URL, TITLE } from "@/lib/site";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });
const serif = Literata({ subsets: ["latin"], variable: "--font-literata", display: "swap", axes: ["opsz"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "JobVault",
  alternates: { canonical: "/" },
  openGraph: { type: "website", url: "/", siteName: "JobVault", title: TITLE, description: DESCRIPTION, locale: "en_IN" },
  /* Optional: the code Google Search Console gives to prove that the site is yours. */
  verification: { google: process.env.GOOGLE_SITE_VERIFICATION },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: "#2c2825",
  colorScheme: "light dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${serif.variable}`}>
      <head>
        {/* Before the first paint, so a saved choice does not flash the other theme. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
