import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gaia DR4 Explorer",
  description: "Explore every Gaia DR4 product for a single source: astrometry, photometry, light curves, spectra, orbits and more.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
