import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Groundwork", description: "Project OS for landscape design-build firms" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
