import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import StaticApiShim from "@/components/StaticApiShim";

export const metadata: Metadata = {
  title: "RAM ANTENNA — RF Design Studio",
  description:
    "Design antennas, explore radiation patterns, analyze measured S-parameters and connect your MATLAB and CST workspace. Presented by AP-S.",
  applicationName: "Ram Antenna",
};

export const viewport: Viewport = {
  themeColor: "#0c0d0f",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <StaticApiShim />
        {children}
      </body>
    </html>
  );
}
