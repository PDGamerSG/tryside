import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { Toaster } from "sonner";
import { publicOrigin } from "@/server/env";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });

const origin = publicOrigin();

export const metadata: Metadata = {
  // Shared links need a full address for their picture. Render and Vercel give it; elsewhere set TRYSIDE_PUBLIC_URL before building.
  metadataBase: origin ? new URL(origin) : undefined,
  title: { default: "Tryside: the crash test for clothes", template: "%s | Tryside" },
  description: "See whether a garment still fits when you sit, reach, bend, climb and walk. Every size, on a body with your measurements.",
};

export const viewport: Viewport = { themeColor: "#ffcf12" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} antialiased`}>
      <body className="font-sans">
        {children}
        <Toaster position="top-center" toastOptions={{ style: { background: "#000", color: "#fff", border: 0, fontFamily: "inherit" } }} />
      </body>
    </html>
  );
}
