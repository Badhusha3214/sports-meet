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
import { logoUrl } from "@/lib/logo";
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
  id: number;
  slug: string;
  logo_path: string | null;
  organiser: string;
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

  if (!people) return <p className="px-4 pb-3 text-sm text-muted">Loading…</p>;
  if (!people.length) return <p className="px-4 pb-3 text-sm text-muted">The list for this event is not available yet.</p>;

  const drawn = people.some((p) => p.lane != null);
  const heats = [...new Set(people.map((p) => p.heat))];
  return (
    <div className="space-y-2 border-t border-line/70 bg-paper px-3 pb-3 pt-2 sm:px-4">
      <p className="text-xs text-muted">
        {people.length} {people[0].bib == null && people[0].name.startsWith("Team ") ? "teams" : "athletes"}
        {!drawn && " · heats / order not drawn yet"}
      </p>
      {heats.map((h) => (
        <div key={h ?? "none"}>
          {drawn && heats.length > 1 && (
            <div className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">{h ? `Heat ${h}` : "Not drawn"}</div>
          )}
          <table className="w-full overflow-hidden rounded-md bg-white text-sm">
            <tbody>
              {people
                .filter((p) => p.heat === h)
                .map((p, i) => (
                  <tr key={i} className={`border-t border-line/70 first:border-t-0 ${p.status ? "text-muted" : ""}`}>
                    {drawn && <td className="w-12 px-2 py-1.5 text-xs text-muted">{p.lane == null ? "" : /jump|put|throw/i.test(item.event) ? `#${p.lane}` : `Lane ${p.lane}`}</td>}
                    <td className="w-14 px-2 py-1.5 font-bold">{p.bib ?? ""}</td>
                    <td className="px-2 py-1.5">
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-muted">{p.school}</div>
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
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    // /live?m=<meet address>; plain /live is the first meet, so old links and QR codes keep working.
    const slug = new URLSearchParams(window.location.search).get("m")?.trim() || null;
    let meet: MeetInfo | null = null;
    const load = async () => {
      const sb = supabase();
      if (!meet) {
        const { data } = await sb.rpc("public_meet_info", { p_slug: slug });
        meet = ((data as MeetInfo[] | null) ?? [])[0] ?? null;
        if (!meet) return setMissing(true);
        document.title = `${meet.meet_name} · Live`;
      }
      const m = { p_meet: meet.id };
      const [i, p, cp, c, sc, r, sch] = await Promise.all([
        sb.rpc("public_meet_info", { p_slug: meet.slug }),
        sb.rpc("school_points", m),
        sb.rpc("school_category_points", m),
        sb.rpc("public_categories", m),
        sb.rpc("public_individual_scores", m),
        sb.rpc("public_results", m),
        sb.rpc("public_schedule", m),
      ]);
      setSchedule((sch.data as ScheduleItem[]) ?? []);
      setInfo(((i.data as MeetInfo[] | null) ?? [])[0] ?? meet);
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-line py-3">
          <span className="text-sm text-muted">
            <b className="font-semibold text-ink">Winners list{selected ? ` — ${selected.name}` : ""}</b> · {winnerRows.length} placings
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => downloadWinnersPdf(winnerRows, info)}
              className="rounded-md bg-ink px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand"
            >
              Print / PDF
            </button>
            <button
              onClick={() => downloadWinnersExcel(winnerRows)}
              className="rounded-md border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink hover:border-ink/40"
            >
              Excel
            </button>
          </div>
        </div>
      )}
      {!byCategory.size && (
        <p className="rounded-md border border-line bg-white p-8 text-center text-muted">No results{selected ? " in this age group" : ""} yet.</p>
      )}
      {[...byCategory].map(([cat, evs]) => (
        <div key={cat} className="rounded-md border border-line bg-white p-4 sm:p-5">
          <h2 className="mb-3 text-2xl font-bold uppercase text-ink">{cat}</h2>
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
            {[...evs].map(([ev, rows]) => (
              <div key={ev} className="border-t-2 border-ink pt-2">
                <div className="mb-1 text-sm font-semibold uppercase tracking-wide text-ink">{ev}</div>
                {rows.map((r) => (
                  <div key={r.position} className="flex items-baseline gap-2 border-b border-line/70 py-1.5 text-sm last:border-0">
                    <span className="w-5 shrink-0">{MEDAL[r.position] ?? POSITION_LABEL[r.position]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-ink">{r.competitor}</span>
                      <span className="block truncate text-xs text-muted">{r.school}</span>
                    </span>
                    {r.performance && <span className="shrink-0 font-semibold tabular-nums">{r.performance}</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );

  if (missing)
    return (
      <div className="mx-auto mt-24 max-w-md px-4 text-center">
        <h1 className="text-3xl font-bold uppercase">Meet not found</h1>
        <p className="mt-2 text-muted">Check the link or scan the QR code again.</p>
      </div>
    );

  // The original meet keeps its two-logo VELOCIA header until it uploads its own logo.
  const velocia = !!info && !info.logo_path && /velocia/i.test(info.meet_name);

  return (
    <div className="min-h-screen">
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-4 px-4 pb-6 pt-6 sm:pt-8">
          <div className="flex shrink-0 gap-2">
            {info && (
              // eslint-disable-next-line @next/next/no-img-element -- meet logos come from storage
              <img src={logoUrl(info.logo_path)} alt="" className="h-14 w-14 rounded-full bg-white object-contain p-0.5 sm:h-16 sm:w-16" />
            )}
            {velocia && (
              <Image src="/logo-agency.png" alt="Corporate Educational Agency, Thiruvalla" width={72} height={72} priority className="h-14 w-14 rounded-full bg-white p-0.5 sm:h-16 sm:w-16" />
            )}
          </div>
          {/* min width so on phones this drops below the logos instead of being squeezed into a sliver */}
          <div className="min-w-[16rem] flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-white/60">
              {velocia ? "Archdiocese of Thiruvalla · Inter School Sports" : info?.organiser || "Live results"}
            </p>
            <h1 className="text-4xl font-bold uppercase leading-none sm:text-5xl">{info?.meet_name ?? ""}</h1>
            <p className="mt-1 text-sm text-white/70">{[info?.venue, fmtDate(info?.meet_date)].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="flex items-center gap-3 text-xs text-white/60">
            <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-[0.2em] text-accent">
              <span className="h-2 w-2 rounded-full bg-accent" /> Live
            </span>
            {updated && <span>Updated {updated.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}
          </div>
        </div>
        {!!schedule.length && (
          <div className="border-t border-white/10">
            <div className="mx-auto flex max-w-6xl items-end justify-between gap-4 px-4">
              <nav className="flex gap-6" aria-label="Sections">
                {(
                  [
                    ["schedule", "Schedule"],
                    ["results", "Points & Results"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setTab(key)}
                    aria-current={tab === key ? "page" : undefined}
                    className={`border-b-[3px] py-3 text-sm font-semibold uppercase tracking-wide transition-colors ${
                      tab === key ? "border-accent text-white" : "border-transparent text-white/60 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              <dl className="hidden gap-6 py-2 text-right sm:flex">
                {[
                  ["Events done", `${schedule.filter((s) => !s.is_break && s.done).length}/${schedule.filter((s) => !s.is_break).length}`],
                  ["Medals", results.length],
                  ["Schools", schools.length || "—"],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dd className="font-display text-2xl font-bold leading-none">{value}</dd>
                    <dt className="text-[10px] uppercase tracking-[0.2em] text-white/50">{label}</dt>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        {schedule.length > 0 && tab === "schedule" ? (
          (() => {
            const events = schedule.filter((s) => !s.is_break);
            const done = events.filter((s) => s.done).length;
            const next = nextItem(schedule);
            return (
              <div className="mx-auto max-w-3xl space-y-3">
                {next ? (
                  <div className="border-l-4 border-accent bg-white px-4 py-3">
                    <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-accent">Up next{next.time_label && ` · ${next.time_label}`}</div>
                    <div className="mt-1 font-display text-2xl font-bold uppercase leading-tight text-ink">
                      {next.event} <span className="text-muted">· {next.category}</span>
                    </div>
                    <div className="text-sm text-muted">{next.round}</div>
                  </div>
                ) : (
                  <div className="border-l-4 border-emerald-600 bg-white px-4 py-3 font-semibold text-emerald-800">All events are completed.</div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-sm text-muted">
                  <span>
                    {done} of {events.length} events done · tap an event to see who is taking part
                  </span>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" className="accent-ink" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
                    Hide completed
                  </label>
                </div>
                <ScheduleList
                  items={hideDone ? schedule.filter((s) => !s.done) : schedule}
                  openId={openId}
                  onToggle={(i) => setOpenId(openId === i.id ? null : i.id)}
                  detail={(i) =>
                    info && !info.public_results ? (
                      <p className="px-4 pb-3 text-sm text-muted">Start lists are not public yet.</p>
                    ) : (
                      <EventPeople item={i} />
                    )
                  }
                />
              </div>
            );
          })()
        ) : info && !info.public_results ? (
          <p className="rounded-md border border-line bg-white p-8 text-center text-muted">Results are not public yet.</p>
        ) : (
          <>
            <ViewChips groups={groups} view={view} onChange={setView} count={resultCount} />

            {view === "individual" ? (
              <>
                <p className="mb-3 text-sm text-muted">
                  Best girl and best boy in each age group from individual events (relays not included). Ties go to more golds, then
                  silvers, then bronzes; otherwise joint champions.
                </p>
                <div className="space-y-5">
                  {groups.map((g) => (
                    <section key={g.key}>
                      <h2 className="mb-2 text-2xl font-bold uppercase text-ink">{g.name}</h2>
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
                <section className="rounded-md border border-line bg-white p-4 sm:p-5">
                  <h2 className="text-2xl font-bold uppercase text-ink">{selected ? `${selected.name} — schools` : "Championship points"}</h2>
                  <p className="mb-3 text-xs text-muted">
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
      <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 border-t border-line px-4 py-6 text-xs text-muted">
        <span>{velocia ? "Corporate Educational Agency of the Catholic Archdiocese of Thiruvalla" : info?.organiser}</span>
        <a href="/verify" className="font-semibold text-brand underline-offset-4 hover:underline">
          Verify a certificate →
        </a>
      </footer>
    </div>
  );
}
