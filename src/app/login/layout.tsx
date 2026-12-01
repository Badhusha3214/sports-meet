import type { Metadata } from "next";

// The plain officials login is Heatline's; a school's own link (/login?m=…) retitles itself after loading.
export const metadata: Metadata = { title: "Sign in · Heatline" };

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
