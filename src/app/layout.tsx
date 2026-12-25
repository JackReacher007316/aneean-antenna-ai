import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "ANEEAN AI LAB — GLM-5.3 Flash × Kimi K3 Antenna Studio",
  description: "Clubbed GLM-5.3 Flash and Kimi K3 AI antenna studio: upload photos/CST, get farfield directivity & S-parameter figures, MATLAB verification, and push to GitHub.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-[#060a14] text-slate-100 antialiased">{children}</body>
    </html>
  );
}
