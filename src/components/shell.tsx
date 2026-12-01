"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useMeet } from "@/components/meet-context";
import { logoUrl, rememberMeet } from "@/lib/logo";
import { supabase } from "@/lib/supabase/client";
import { roleLabel, type Role } from "@/lib/types";
import { cx } from "@/lib/util";

const ENTRY: Role[] = ["admin", "entry"];
const SCORERS: Role[] = [...ENTRY, "running", "shot_put", "long_jump"];

/**
 * `roles` = who sees the page (all logins when left out); `admin` pages are grouped at the bottom.
 * `superadmin` pages are only for the superadmin.
 */
const NAV: { href: string; label: string; admin?: boolean; superadmin?: boolean; roles?: Role[] }[] = [
  { href: "/", label: "Dashboard", roles: ENTRY },
  { href: "/schedule", label: "Schedule" },
  { href: "/callroom", label: "Call Room", roles: [...ENTRY, "call_room"] },
  { href: "/heats", label: "Heats & Scoring", roles: SCORERS },
  { href: "/results", label: "Prize Entry", roles: ENTRY },
  { href: "/certificates", label: "Certificates", roles: ENTRY },
  { href: "/athletes", label: "Athletes", roles: ENTRY },
  { href: "/import", label: "Excel Import", roles: ENTRY },
  { href: "/events", label: "Start Lists" },
  { href: "/relays", label: "Relay Teams", roles: ENTRY },
  { href: "/points", label: "Points Table" },
  { href: "/bibs", label: "Bib Numbers", admin: true, roles: ["admin"] },
  { href: "/setup", label: "Meet Setup", admin: true, roles: ["admin"] },
  { href: "/qr", label: "QR Code", admin: true, roles: ["admin"] },
  { href: "/users", label: "Users", admin: true, roles: ["admin"] },
  { href: "/backup", label: "Backup", admin: true, roles: ["admin"] },
  { href: "/superadmin", label: "All meets", superadmin: true },
];

/** Where a station login lands when it opens a page it doesn't use (e.g. the dashboard). */
const homeFor = (role: Role) => (role === "call_room" ? "/callroom" : ENTRY.includes(role) ? "/" : "/heats");

export function Shell({ children }: { children: ReactNode }) {
  const { profile, settings } = useMeet();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const signOut = async () => {
    await supabase().auth.signOut();
    router.replace(settings?.slug ? `/login?m=${settings.slug}` : "/login");
    router.refresh();
  };

  // The login page shows the name and logo of the meet last used on this device.
  useEffect(() => rememberMeet(settings?.slug), [settings?.slug]);

  // A superadmin with no meet open only has the meets list.
  const noMeet = profile.superadmin && !profile.meet_id;
  const can = (n: (typeof NAV)[number]) =>
    n.superadmin ? profile.superadmin : !noMeet && (!n.roles || n.roles.includes(profile.role));
  const items = NAV.filter(can);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const page = [...NAV].sort((a, b) => b.href.length - a.href.length).find((n) => active(n.href));
  const allowed = !page || can(page);
  const home = noMeet ? "/superadmin" : homeFor(profile.role);

  useEffect(() => {
    if (!allowed) router.replace(home);
  }, [allowed, home, router]);

  return (
    <div className="min-h-screen lg:flex">
      <aside className="z-40 w-full shrink-0 bg-ink text-white print:hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:flex-col lg:overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
          <Link href={home} className="flex min-w-0 items-center gap-3" onClick={() => setOpen(false)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- meet logos come from storage */}
            <img src={logoUrl(settings?.logo_path)} alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-full bg-white object-contain p-0.5" />
            <span className="min-w-0 font-display text-xl font-bold uppercase leading-none tracking-wide">
              <span className="block truncate">{noMeet ? "Velocia" : settings?.meet_name || "Meet"}</span>
              <span className="mt-1 block font-sans text-[10px] font-medium tracking-[0.2em] text-white/50">
                {noMeet ? "Superadmin" : "Meet desk"}
              </span>
            </span>
          </Link>
          <button className="rounded px-2 py-1 text-sm font-semibold uppercase tracking-wide lg:hidden" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "Close" : "Menu"}
          </button>
        </div>
        <nav className={cx("flex-1 py-3", open ? "block" : "hidden lg:block")}>
          {items.map((n, i) => (
            <div key={n.href}>
              {n.admin && !items[i - 1]?.admin && (
                <div className="mt-5 px-5 pb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">Admin</div>
              )}
              {n.superadmin && items.length > 1 && (
                <div className="mt-5 px-5 pb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">Superadmin</div>
              )}
              <Link
                href={n.href}
                onClick={() => setOpen(false)}
                aria-current={active(n.href) ? "page" : undefined}
                className={cx(
                  "block border-l-[3px] px-5 py-2 text-sm transition-colors",
                  active(n.href) ? "border-accent bg-white/[0.06] font-semibold text-white" : "border-transparent text-white/70 hover:text-white",
                )}
              >
                {n.label}
              </Link>
            </div>
          ))}
          {settings && !noMeet && (
            <a
              href={`/live?m=${settings.slug}`}
              target="_blank"
              className="mt-5 block border-l-[3px] border-transparent px-5 py-2 text-sm text-white/70 hover:text-white"
            >
              Public page ↗
            </a>
          )}
        </nav>
        <div className={cx("border-t border-white/10 px-5 py-4 text-xs text-white/60", open ? "block" : "hidden lg:block")}>
          <div className="truncate font-semibold text-white">{profile.full_name || profile.email}</div>
          <div>{profile.superadmin ? "Superadmin" : profile.role === "admin" ? "Administrator" : roleLabel(profile.role)}</div>
          <button onClick={signOut} className="mt-2 font-semibold text-white underline-offset-4 hover:underline">
            Sign out
          </button>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-8 print:p-0">
        {allowed ? (
          children
        ) : (
          <div className="mx-auto mt-16 max-w-md rounded-md border border-line bg-white p-6 text-center">
            <p className="mb-4 text-ink">
              This page is not part of the <b>{roleLabel(profile.role)}</b> login.
            </p>
            <Link href={home} className="rounded-md bg-ink px-4 py-2 font-semibold text-white hover:bg-brand">
              Go to {NAV.find((n) => n.href === home)?.label}
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
