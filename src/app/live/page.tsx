"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import {
  buildStandings,
  ChampionCard,
  groupCategories,
  StandingTable,
  ViewChips,
  type AthleteScore,
  type CategoryPoints,
  type StandingsView,
} from "@/components/standings";
import { nextItem, ScheduleList, type ScheduleItem } from "@/components/schedule";
import { supabase } from "@/lib/supabase/client";
import type { EventKind, PointsRow } from "@/lib/types";
import { fmtDate, POSITION_LABEL } from "@/lib/util";
import { downloadWinnersExcel, downloadWinnersPdf } from "@/lib/winners";

interface PublicResult {
  event_id: number;
  event: string;
  kind: EventKind;
  category: string;
  category_order: number;
  position: number;
  performance: string;
  competitor: string;
  school: string;
}

interface MeetInfo {
  meet_name: string;
  venue: string;
  meet_date: string | null;
  public_results: boolean;
}

interface PublicCategory {
  id: number;
  name: string;
  sort_order: number;
  counts_for_points: boolean;
}

interface PublicScore {
  athlete_id: number;
  category_id: number;
  name: string;
  bib: number | null;
  school: string;
  gold: number;
  silver: number;
  bronze: number;
  points: number;
  wins: string | null;
}

interface EventPerson {
  heat: number | null;
  lane: number | null;
  bib: number | null;
  name: string;
  school: string;
  mark: string;
  status: string;
}

const MEDAL = { 1: "🥇", 2: "🥈", 3: "🥉" } as Record<number, string>;

/** Who is in a schedule event: heat & lane once drawn, then times / distances. Refreshes every 20 s while open. */
function EventPeople({ item }: { item: ScheduleItem }) {
  const [people, setPeople] = useState<EventPerson[] | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase().rpc("public_event_list", { p_schedule: item.id });
      setPeople((data as EventPerson[] | null) ?? []);
    };
    void load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [item.id]);

  if (!people) return <p className="px-4 pb-3 text-sm text-slate-500">Loading…</p>;
  if (!people.length) return <p className="px-4 pb-3 text-sm text-slate-500">The list for this event is not available yet.</p>;

  const drawn = people.some((p) => p.lane != null);
  const heats = [...new Set(people.map((p) => p.heat))];
  return (
    <div className="space-y-2 border-t border-slate-100 bg-slate-50 px-3 pb-3 pt-2 sm:px-4">
      <p className="text-xs text-slate-500">
        {people.length} {people[0].bib == null && people[0].name.startsWith("Team ") ? "teams" : "athletes"}
        {!drawn && " · heats / order not drawn yet"}
      </p>
      {heats.map((h) => (
        <div key={h ?? "none"}>
          {drawn && heats.length > 1 && (
            <div className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">{h ? `Heat ${h}` : "Not drawn"}</div>
          )}
          <table className="w-full overflow-hidden rounded-lg bg-white text-sm">
            <tbody>
              {people
                .filter((p) => p.heat === h)
                .map((p, i) => (
                  <tr key={i} className={`border-t border-slate-100 first:border-t-0 ${p.status ? "text-slate-400" : ""}`}>
                    {drawn && <td className="w-12 px-2 py-1.5 text-xs text-slate-500">{p.lane == null ? "" : /jump|put|throw/i.test(item.event) ? `#${p.lane}` : `Lane ${p.lane}`}</td>}
                    <td className="w-14 px-2 py-1.5 font-bold">{p.bib ?? ""}</td>
                    <td className="px-2 py-1.5">
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-slate-500">{p.school}</div>
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold">{p.status || p.mark}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** Public, read-only scoreboard (same views as the staff Points Table). Refreshes every 20 seconds. */
export default function LivePage() {
  const [info, setInfo] = useState<MeetInfo | null>(null);
  const [schools, setSchools] = useState<{ id: number; name: string }[]>([]);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [catPoints, setCatPoints] = useState<CategoryPoints[]>([]);
  const [scores, setScores] = useState<AthleteScore[]>([]);
  const [results, setResults] = useState<PublicResult[]>([]);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [view, setView] = useState<StandingsView>("overall");
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [tab, setTab] = useState<"schedule" | "results">("schedule");
  const [hideDone, setHideDone] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => {
    const load = async () => {
      const sb = supabase();
      const [i, p, cp, c, sc, r, sch] = await Promise.all([
        sb.rpc("public_meet_info"),
        sb.rpc("school_points"),
        sb.rpc("school_category_points"),
        sb.rpc("public_categories"),
        sb.rpc("public_individual_scores"),
        sb.rpc("public_results"),
        sb.from("schedule").select("*").order("sort_order").order("id"),
      ]);
      setSchedule((sch.data as ScheduleItem[]) ?? []);
      setInfo(((i.data as MeetInfo[] | null) ?? [])[0] ?? null);
      setSchools(((p.data as PointsRow[] | null) ?? []).map((x) => ({ id: x.school_id, name: x.school })));
      setCatPoints((cp.data as CategoryPoints[]) ?? []);
      setCategories((c.data as PublicCategory[]) ?? []);
      setScores(
        ((sc.data as PublicScore[] | null) ?? []).map((x) => ({
          athleteId: x.athlete_id,
          name: x.name,
          bib: x.bib,
          school: x.school,
          categoryId: x.category_id,
          gold: x.gold,
          silver: x.silver,
          bronze: x.bronze,
          points: x.points,
          wins: x.wins ? x.wins.split(" · ") : [],
        })),
      );
      setResults((r.data as PublicResult[]) ?? []);
      setUpdated(new Date());
    };
    void load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);

  // Girls' and boys' categories of an age group are shown together (e.g. KIDDIES).
  const groups = useMemo(() => groupCategories(categories), [categories]);
  const selected = groups.find((g) => g.key === view) ?? null;
  const standings = useMemo(
    () => buildStandings(schools, categories, catPoints, selected ? selected.categories.map((c) => c.id) : null),
    [schools, categories, catPoints, selected],
  );
  const excluded = categories.filter((c) => !c.counts_for_points);

  // Results grouped category → event, limited to the chosen age group.
  const byCategory = new Map<string, Map<string, PublicResult[]>>();
  for (const r of results) {
    if (selected && !selected.categories.some((c) => c.name === r.category)) continue;
    const cat = byCategory.get(r.category) ?? new Map<string, PublicResult[]>();
    cat.set(r.event, [...(cat.get(r.event) ?? []), r]);
    byCategory.set(r.category, cat);
  }
  const resultCount = (g: { categories: { name: string }[] }) =>
    results.filter((r) => g.categories.some((c) => c.name === r.category)).length;

  // Printable winners list for the chosen age group (or everyone), already in programme order.
  const winnerRows = results
    .filter((r) => !selected || selected.categories.some((c) => c.name === r.category))
    .map((r) => ({ category: r.category, event: r.event, position: r.position, name: r.competitor, school: r.school, performance: r.performance }));

  const resultsSection = (
    <section className="space-y-4">
      {winnerRows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 shadow-sm">
          <span className="text-sm font-semibold text-slate-700">
            🖨 Winners list{selected ? ` — ${selected.name}` : ""} <span className="font-normal text-slate-500">({winnerRows.length})</span>
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => downloadWinnersPdf(winnerRows, info)}
              className="rounded-lg bg-[#123b68] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#0d2c4f]"
            >
              Print / PDF
            </button>
            <button
              onClick={() => downloadWinnersExcel(winnerRows)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Excel
            </button>
          </div>
        </div>
      )}
      {!byCategory.size && (
        <p className="rounded-xl bg-white p-8 text-center text-slate-500">No results{selected ? " in this age group" : ""} yet.</p>
      )}
      {[...byCategory].map(([cat, evs]) => (
        <div key={cat} className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-bold text-[#123b68]">{cat}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[...evs].map(([ev, rows]) => (
              <div key={ev} className="rounded-lg border border-slate-200 p-3">
                <div className="mb-1 text-sm font-semibold">{ev}</div>
                {rows.map((r) => (
                  <div key={r.position} className="flex items-baseline gap-2 py-0.5 text-sm">
                    <span>{MEDAL[r.position] ?? POSITION_LABEL[r.position]}</span>
                    <span className="font-medium">{r.competitor}</span>
                    <span className="truncate text-xs text-slate-500">{r.school}</span>
                    {r.performance && <span className="ml-auto text-xs font-semibold">{r.performance}</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="relative overflow-hidden bg-gradient-to-br from-[#0d2c4f] via-[#123b68] to-[#1769aa] px-4 pb-14 pt-6 text-white">
        {/* soft track-lane stripes in the background */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: "repeating-linear-gradient(-12deg, #fff 0 2px, transparent 2px 46px)" }}
        />
        <div className="relative mx-auto flex max-w-4xl items-center justify-center gap-4 sm:gap-8">
          <Image
            src="/logo-velocia.png"
            alt="Velocia 2026 Inter School Sports"
            width={112}
            height={112}
            priority
            className="h-20 w-20 rounded-full bg-white p-1 shadow-lg ring-4 ring-white/20 sm:h-28 sm:w-28"
          />
          <div className="min-w-0 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-amber-300 sm:text-xs">Archdiocese of Thiruvalla</p>
            <h1 className="mt-1 text-2xl font-extrabold leading-tight sm:text-4xl">{info?.meet_name || "Interschool Sports Meet"}</h1>
            <p className="mt-1 text-sm text-blue-100 sm:text-base">{[info?.venue, fmtDate(info?.meet_date)].filter(Boolean).join(" • ")}</p>
          </div>
          <Image
            src="/logo-agency.png"
            alt="Corporate Educational Agency, Thiruvalla"
            width={112}
            height={112}
            priority
            className="h-20 w-20 rounded-full bg-white p-1 shadow-lg ring-4 ring-white/20 sm:h-28 sm:w-28"
          />
        </div>
        <p className="relative mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-blue-100">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/90 px-2.5 py-0.5 font-bold uppercase tracking-wide text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> Live
          </span>
          {updated && <span>Updated {updated.toLocaleTimeString()}</span>}
          <a href="/verify" className="underline hover:text-white">
            Verify a certificate
          </a>
        </p>
      </header>
      <main className="relative mx-auto -mt-9 max-w-6xl p-4">
        {!!schedule.length && (
          <div className="mb-4 grid grid-cols-3 gap-2 sm:gap-3">
            {[
              { label: "Events done", value: `${schedule.filter((s) => !s.is_break && s.done).length}/${schedule.filter((s) => !s.is_break).length}`, icon: "✅" },
              { label: "Medals won", value: results.length, icon: "🏅" },
              { label: "Schools", value: schools.length || "—", icon: "🏫" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl bg-white px-3 py-3 text-center shadow-md">
                <div className="text-xl font-extrabold text-[#123b68] sm:text-2xl">
                  <span className="mr-1 text-base sm:text-lg" aria-hidden>
                    {s.icon}
                  </span>
                  {s.value}
                </div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 sm:text-xs">{s.label}</div>
              </div>
            ))}
          </div>
        )}
        {!!schedule.length && (
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-white p-1 shadow-sm">
            {(
              [
                ["schedule", "🕒 Schedule"],
                ["results", "🏆 Points & Results"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`rounded-lg py-2.5 text-sm font-bold ${tab === key ? "bg-[#123b68] text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {schedule.length > 0 && tab === "schedule" ? (
          (() => {
            const events = schedule.filter((s) => !s.is_break);
            const done = events.filter((s) => s.done).length;
            const next = nextItem(schedule);
            return (
              <div className="mx-auto max-w-3xl space-y-3">
                {next ? (
                  <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
                    <div className="text-xs font-semibold uppercase text-amber-800">Up next</div>
                    <div className="text-lg font-bold">
                      {next.event} — {next.category} <span className="text-sm font-semibold text-slate-600">({next.round})</span>
                    </div>
                    {next.time_label && <div className="text-sm text-slate-600">Scheduled {next.time_label}</div>}
                  </div>
                ) : (
                  <div className="rounded-xl border-2 border-green-300 bg-green-50 p-3 font-bold text-green-800">All events are completed.</div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
                  <span>
                    <span className="mr-1 inline-block h-3 w-3 rounded-sm bg-green-500 align-middle" /> {done} of {events.length} events done
                  </span>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
                    Hide completed
                  </label>
                </div>
                <p className="text-xs text-slate-500">Tap an event to see who is taking part.</p>
                <ScheduleList
                  items={hideDone ? schedule.filter((s) => !s.done) : schedule}
                  openId={openId}
                  onToggle={(i) => setOpenId(openId === i.id ? null : i.id)}
                  detail={(i) =>
                    info && !info.public_results ? (
                      <p className="px-4 pb-3 text-sm text-slate-500">Start lists are not public yet.</p>
                    ) : (
                      <EventPeople item={i} />
                    )
                  }
                />
              </div>
            );
          })()
        ) : info && !info.public_results ? (
          <p className="rounded-xl bg-white p-8 text-center text-slate-600">Results are not public yet.</p>
        ) : (
          <>
            <ViewChips groups={groups} view={view} onChange={setView} count={resultCount} />

            {view === "individual" ? (
              <>
                <p className="mb-3 text-sm text-slate-600">
                  Best girl and best boy in each age group from individual events (relays not included). Ties go to more golds, then
                  silvers, then bronzes; otherwise joint champions.
                </p>
                <div className="space-y-5">
                  {groups.map((g) => (
                    <section key={g.key}>
                      <h2 className="mb-2 text-lg font-bold text-[#123b68]">{g.name}</h2>
                      <div className="grid gap-4 md:grid-cols-2">
                        {g.categories.map((c) => (
                          <ChampionCard key={c.id} category={c} scores={scores} top={4} />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </>
            ) : (
              <div className="space-y-4">
                {selected && (
                  <div className="grid gap-4 md:grid-cols-2">
                    {selected.categories.map((c) => (
                      <ChampionCard key={c.id} category={c} scores={scores} top={6} />
                    ))}
                  </div>
                )}
                <section className="rounded-xl bg-white p-4 shadow-sm">
                  <h2 className="text-lg font-bold">{selected ? `🏅 ${selected.name} — schools` : "🏆 Championship points"}</h2>
                  <p className="mb-3 text-xs text-slate-500">
                    {selected
                      ? `${selected.categories.map((c) => c.name).join(" + ")} added together.${
                          selected.counts_for_points ? "" : " Not added to the overall total."
                        }`
                      : excluded.length
                        ? `All categories except ${excluded.map((c) => c.name).join(", ")}.`
                        : "All categories added together."}
                  </p>
                  <StandingTable standings={standings} />
                </section>
                {resultsSection}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
