"use client";

import Link from "next/link";
import { useMeet, useLive } from "@/components/meet-context";
import { Card, Loading, PageHeader } from "@/components/ui";
import { EMPTY_SNAPSHOT, loadSnapshot, SNAPSHOT_TABLES } from "@/lib/load";
import { supabase } from "@/lib/supabase/client";
import type { PointsRow } from "@/lib/types";
import { fmtDate } from "@/lib/util";

export default function Dashboard() {
  const { settings, events, categories, ready } = useMeet();
  const { data: snap, loading } = useLive(loadSnapshot, EMPTY_SNAPSHOT, SNAPSHOT_TABLES);
  const { data: points } = useLive(
    async () => ((await supabase().rpc("school_points")).data as PointsRow[]) ?? [],
    [] as PointsRow[],
    ["results"],
  );

  if (!ready || loading) return <Loading />;

  const scoredEvents = new Set(snap.results.map((r) => r.event_id)).size;
  const stats = [
    { label: "Athletes", value: snap.athletes.length, href: "/athletes" },
    { label: "Event entries", value: snap.entries.length, href: "/events" },
    { label: "Schools taking part", value: new Set(snap.athletes.map((a) => a.school_id)).size, href: "/athletes" },
    { label: "Relay teams", value: snap.teams.length, href: "/relays" },
    { label: "Events completed", value: `${scoredEvents} / ${events.length}`, href: "/results" },
    { label: "Without bib", value: snap.athletes.filter((a) => !a.bib).length, href: "/bibs" },
  ];

  return (
    <>
      <PageHeader
        title={settings?.meet_name || "Dashboard"}
        description={[settings?.venue, fmtDate(settings?.meet_date)].filter(Boolean).join(" • ") || "Meet overview"}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="rounded-md border border-line bg-white p-4 hover:border-ink/40">
            <div className="text-3xl font-bold text-brand">{s.value}</div>
            <div className="text-sm text-muted">{s.label}</div>
          </Link>
        ))}
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-bold uppercase text-ink">Points table</h2>
            <Link href="/points" className="text-sm text-brand hover:underline">
              Full table →
            </Link>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {points.slice(0, 6).map((p, i) => (
                <tr key={p.school_id} className="border-t border-line/70">
                  <td className="w-8 py-2 font-bold text-muted">{i + 1}</td>
                  <td>{p.school}</td>
                  <td className="text-right text-xs text-muted">
                    G {p.gold} · S {p.silver} · B {p.bronze}
                  </td>
                  <td className="w-14 text-right font-display text-lg font-bold text-ink">{p.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card>
          <h2 className="mb-3 text-xl font-bold uppercase text-ink">Quick actions</h2>
          <div className="grid grid-cols-2 gap-2">
            {[
              ["Enter prizes", "/results"],
              ["Certificates", "/certificates"],
              ["Register athlete", "/athletes?new=1"],
              ["Excel import", "/import"],
              ["Start lists", "/events"],
              ["Relay teams", "/relays"],
            ].map(([label, href]) => (
              <Link
                key={href}
                href={href}
                className="group flex items-center justify-between rounded-md border border-line px-3 py-3 text-sm font-semibold text-ink hover:border-ink/40 hover:bg-paper"
              >
                {label}
                <span className="text-muted transition-transform group-hover:translate-x-0.5">→</span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <Card className="mt-4">
        <h2 className="mb-3 text-lg font-bold">Categories & events</h2>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {categories.map((c) => (
            <div key={c.id} className="rounded-md border border-line p-3 text-sm">
              <div className="font-semibold">{c.name}</div>
              <div className="text-xs text-muted">Born on/after {fmtDate(c.dob_from)}</div>
              <div className="mt-1 text-ink">
                {events
                  .filter((e) => e.category_id === c.id)
                  .map((e) => e.name)
                  .join(", ")}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
