import type { Metadata } from "next";
import { Barlow_Condensed, Inter } from "next/font/google";
import { ToastProvider } from "@/components/toast";
import "./globals.css";

const body = Inter({ variable: "--font-body", subsets: ["latin"] });
const display = Barlow_Condensed({ variable: "--font-display-face", subsets: ["latin"], weight: ["600", "700"] });

export const metadata: Metadata = {
  title: "VELOCIA 26 — Inter School Sports",
  description: "Registration, bibs, results, points and certificates for an interschool sports meet",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      {/* Browser extensions often inject attributes into <body>; don't treat that as a hydration error. */}
      <body className={`${body.variable} ${display.variable} antialiased`} suppressHydrationWarning>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
