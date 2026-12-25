import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import StaticApiShim from "@/components/StaticApiShim";

export const metadata: Metadata = {
  title: "ANEEAN AI LAB — GLM-5.3 Flash × Kimi K3 Antenna Studio",
  description:
    "Clubbed GLM-5.3 Flash and Kimi K3 AI antenna studio: upload photos/CST, get farfield directivity & S-parameter figures, MATLAB verification, and push to GitHub.",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "ANEEAN AI LAB — GLM-5.3 Flash × Kimi K3 Antenna Studio",
    description:
      "Upload antenna photos/CST files and get farfield directivity, S-parameters, Smith charts and MATLAB-verified reports.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#060a14",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-[#060a14] text-slate-100 antialiased"><StaticApiShim />{children}</body>
    </html>
  );
}
