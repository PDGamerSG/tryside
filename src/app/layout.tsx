import { EarlyTap } from "@/components/site/early";
import { EARLY } from "@/lib/early";
import type { Metadata, Viewport } from "next";
import { Anybody, Instrument_Sans } from "next/font/google";
import { Toaster } from "sonner";
import { publicOrigin } from "@/server/env";
import "./globals.css";

const anybody = Anybody({ variable: "--font-anybody", subsets: ["latin"], axes: ["wdth"] });
const instrument = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"] });

const origin = publicOrigin();

export const metadata: Metadata = {
  // Shared links need a full address for their picture. Render and Vercel give it; elsewhere set TRYSIDE_PUBLIC_URL before building.
  metadataBase: origin ? new URL(origin) : undefined,
  title: { default: "Tryside: the crash test for clothes", template: "%s | Tryside" },
  description: "See whether a garment still fits when you sit, reach, bend, climb and walk. Every size, on a body with your measurements.",
};

export const viewport: Viewport = { themeColor: "#9fc3de" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${anybody.variable} ${instrument.variable} antialiased`}>
      <body className="font-sans">
        <script dangerouslySetInnerHTML={{ __html: EARLY }} />
        {children}
        <EarlyTap />
        <Toaster position="top-center" toastOptions={{ style: { background: "#101b3b", color: "#fff", border: 0, borderRadius: 3, fontFamily: "inherit" } }} />
      </body>
    </html>
  );
}
