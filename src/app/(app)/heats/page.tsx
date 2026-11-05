"use client";

import { useMemo, useState } from "react";
import { useLive, useMeet } from "@/components/meet-context";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, Empty, ExportButtons, Loading, Note, PageHeader, Table, Td } from "@/components/ui";
import { downloadExcel, type Cell } from "@/lib/excel";
import { EMPTY_SNAPSHOT, loadSnapshot, SNAPSHOT_TABLES } from "@/lib/load";
import {
  centreLanes,
  formatTime,
  heatSizes,
  parseDistance,
  parseTime,
  ranked,
  shuffle,
  STATUSES,
  type Mark,
  type MarkStatus,
  type Round,
} from "@/lib/marks";
import { downloadTablePdf } from "@/lib/pdf";
import { loadCheckins, type Checkin } from "@/lib/checkins";
import { supabase } from "@/lib/supabase/client";
import { canScoreEvent, roleLabel } from "@/lib/types";
import { cx, fetchAll } from "@/lib/util";

interface Competitor {
  key: string;
  athleteId: number | null;
  teamId: number | null;
  bib: string;
  name: string;
  school: string;
}

/** Small fixed-width inputs (the shared inputCls is full width). */
const boxCls =
  "shrink-0 rounded-md border border-slate-300 bg-white py-1.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100";

/** Field events: attempts A–F; the best one counts. */
const ATTEMPT_LABELS = ["A", "B", "C", "D", "E", "F"];
const ATTEMPTS = ATTEMPT_LABELS.length;
const loadMarks = () => fetchAll<Mark>((f, t) => supabase().from("marks").select("*").order("id").range(f, t));
const keyOf = (m: { athlete_id: number | null; relay_team_id: number | null }) =>
  m.athlete_id ? `a${m.athlete_id}` : `t${m.relay_team_id}`;
const check = (r: { error: unknown }) => {
  if (r.error) throw r.error;
};
const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && e.currentTarget.blur();

/** Heats & scoring from the ground: random draw into heats/lanes, times and distances, final, then the top 3 to Prize Entry. */
export default function HeatsPage() {
  const { categories: allCategories, events: allEvents, schoolById, categoryById, settings, profile, canEnter, ready } = useMeet();
  const toast = useToast();
  const { data: snap, loading } = useLive(loadSnapshot, EMPTY_SNAPSHOT, SNAPSHOT_TABLES);
  const { data: marks, loading: marksLoading, refresh } = useLive(loadMarks, [] as Mark[], ["marks"]);
  const { data: checkins } = useLive(loadCheckins, [] as Checkin[], ["checkins"]);
  // Station logins (Running, Shot Put, Long Jump) only see the events they score.
  const events = allEvents.filter((e) => canScoreEvent(profile.role, e));
  const categories = allCategories.filter((c) => events.some((e) => e.category_id === c.id));
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [eventId, setEventId] = useState<number | null>(null);
  const [roundPick, setRoundPick] = useState<Round>("heat");
  const [lanes, setLanes] = useState("8");
  const [qualify, setQualify] = useState("8");
  const [busy, setBusy] = useState(false);

  const catId = categoryId ?? categories[0]?.id ?? null;
  const catEvents = events.filter((e) => e.category_id === catId);
  const event = events.find((e) => e.id === eventId && e.category_id === catId) ?? catEvents[0] ?? null;
  const isField = event?.kind === "field";
  const lowerIsBetter = !isField;
  const round: Round = isField ? "final" : roundPick;

  // Everyone entered in the event: athletes, or teams for a relay.
  const competitors: Competitor[] = useMemo(() => {
    if (!event) return [];
    if (event.kind === "relay")
      return snap.teams
        .filter((t) => t.event_id === event.id)
        .map((t) => ({
          key: `t${t.id}`,
          athleteId: null,
          teamId: t.id,
          bib: `Team ${t.team_label}`,
          name: schoolById.get(t.school_id)?.name ?? "",
          school: "",
        }));
    const athletes = new Map(snap.athletes.map((a) => [a.id, a]));
    return snap.entries
      .filter((e) => e.event_id === event.id)
      .map((e) => athletes.get(e.athlete_id))
      .filter((a): a is NonNullable<typeof a> => !!a)
      .map((a) => ({
        key: `a${a.id}`,
        athleteId: a.id,
        teamId: null,
        bib: a.bib ? String(a.bib) : "—",
        name: a.name,
        school: schoolById.get(a.school_id)?.name ?? "",
      }));
  }, [event, snap, schoolById]);
  const compByKey = useMemo(() => new Map(competitors.map((c) => [c.key, c])), [competitors]);

  const eventMarks = marks.filter((m) => m.event_id === event?.id);
  const heatRound = eventMarks.filter((m) => m.round === "heat");
  const roundMarks = eventMarks.filter((m) => m.round === round);
  const groups = [...new Set(roundMarks.map((m) => m.heat))]
    .sort((a, b) => a - b)
    .map((h) => ({ heat: h, rows: roundMarks.filter((m) => m.heat === h).sort((a, b) => (a.lane ?? 99) - (b.lane ?? 99)) }));
  const overall = ranked(roundMarks, lowerIsBetter);
  const overallRank = new Map(overall.map((r) => [r.mark.id, r.rank]));
  const missing = competitors.filter((c) => !roundMarks.some((m) => keyOf(m) === c.key));
  const called = new Map(checkins.filter((c) => c.event_id === event?.id).map((c) => [keyOf(c), c.status]));
  const laneCount = Math.max(1, Number(lanes) || 8);
  const qualifyCount = Math.max(1, Number(qualify) || 8);

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.ok(ok);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      void refresh();
    }
  };
  const sb = () => supabase();

  /** Random draw: shuffle, fill heats of even size, lanes in draw order. Field events: one random order. */
  const drawRows = (list: Competitor[]) => {
    const order = shuffle(list);
    const sizes = isField ? [order.length] : heatSizes(order.length, laneCount);
    let i = 0;
    return sizes.flatMap((size, h) =>
      order.slice(i, (i += size)).map((c, lane) => ({ heat: h + 1, lane: lane + 1, athlete_id: c.athleteId, relay_team_id: c.teamId })),
    );
  };

  const replaceRound = async (r: Round, rows: { heat: number; lane: number; athlete_id: number | null; relay_team_id: number | null }[]) => {
    check(await sb().from("marks").delete().eq("event_id", event!.id).eq("round", r));
    check(await sb().from("marks").insert(rows.map((x) => ({ ...x, event_id: event!.id, round: r }))));
  };

  const draw = () => {
    if (roundMarks.some((m) => m.mark || m.status) && !confirm("Marks are already entered for this round. Re-draw and clear them?")) return;
    void run(() => replaceRound(round, drawRows(competitors)), "Random draw done.");
  };

  // Final from heats: best N times overall, the fastest in the centre lanes.
  const finalFromHeats = () => {
    const best = ranked(heatRound, true).filter((r) => r.rank <= qualifyCount);
    if (!best.length) return toast.error("Enter heat times first.");
    if (roundMarks.length && !confirm("Replace the current final line-up?")) return;
    const seeded = centreLanes(laneCount);
    const rows =
      best.length <= laneCount
        ? best.map((r, i) => ({ heat: 1, lane: seeded[i], athlete_id: r.mark.athlete_id, relay_team_id: r.mark.relay_team_id }))
        : drawRows(best.map((r) => compByKey.get(keyOf(r.mark))).filter((c): c is Competitor => !!c));
    void run(async () => {
      await replaceRound("final", rows);
      check(await sb().from("marks").update({ qualified: false }).eq("event_id", event!.id).eq("round", "heat"));
      check(await sb().from("marks").update({ qualified: true }).in("id", best.map((r) => r.mark.id)));
      setRoundPick("final");
    }, `Final line-up made: ${best.length} from the heats.`);
  };

  const addLate = () =>
    run(async () => {
      const last = groups[groups.length - 1];
      let lane = Math.max(0, ...(last?.rows.map((m) => m.lane ?? 0) ?? [0]));
      check(
        await sb()
          .from("marks")
          .insert(missing.map((c) => ({ event_id: event!.id, round, heat: last?.heat ?? 1, lane: ++lane, athlete_id: c.athleteId, relay_team_id: c.teamId }))),
      );
    }, `${missing.length} added to the last ${isField ? "group" : "heat"}.`);

  const clearRound = () => {
    if (!confirm(`Delete this ${round === "heat" ? "heats" : "final"} line-up and its marks?`)) return;
    void run(async () => check(await sb().from("marks").delete().eq("event_id", event!.id).eq("round", round)), "Cleared.");
  };

  const update = (m: Mark, patch: Partial<Mark>) => run(async () => check(await sb().from("marks").update(patch).eq("id", m.id)));

  const saveTime = (m: Mark, input: string) => {
    if (input.trim() === m.mark) return;
    if (!input.trim()) return void update(m, { mark: "", value: null });
    const v = parseTime(input);
    if (v == null) return toast.error("Enter a time like 12.45 or 1:05.32");
    void update(m, { mark: formatTime(v), value: v });
  };

  const saveAttempt = (m: Mark, idx: number, input: string) => {
    const raw = input.trim().toUpperCase();
    const d = parseDistance(raw);
    if (raw && d == null && raw !== "X" && raw !== "-") return toast.error("Enter a distance like 4.25, X for a foul or - for a pass.");
    const attempts = Array.from({ length: ATTEMPTS }, (_, i) => m.attempts[i] ?? "");
    attempts[idx] = d != null ? d.toFixed(2) : raw;
    if (attempts[idx] === (m.attempts[idx] ?? "")) return;
    const best = Math.max(-1, ...attempts.map((a) => parseDistance(a) ?? -1));
    void update(m, { attempts, value: best >= 0 ? best : null, mark: best >= 0 ? best.toFixed(2) : "" });
  };

  const setNumber = (m: Mark, field: "heat" | "lane", input: string) => {
    const v = Number(input);
    if (!input.trim() || v === m[field]) return;
    if (!Number.isInteger(v) || v < 1) return toast.error(`${field === "heat" ? "Heat" : "Lane"} must be a number from 1.`);
    void update(m, field === "heat" ? { heat: v } : { lane: v });
  };

  // Top 3 of the final → results (Prize Entry, certificates and points update straight away).
  const publish = () =>
    run(async () => {
      const top = overall.filter((r) => r.rank <= 3);
      if (!top.length) throw new Error("Enter the final marks first.");
      if (new Set(top.map((r) => r.rank)).size !== top.length)
        throw new Error("There is a tie for a medal — break the tie (e.g. photo finish) or place them in Prize Entry.");
      const existing = snap.results.filter((r) => r.event_id === event!.id);
      const matches = (r: (typeof existing)[number], t: (typeof top)[number]) => r.position === t.rank && keyOf(r) === keyOf(t.mark);
      const stale = existing.filter((r) => !top.some((t) => matches(r, t)));
      if (stale.length) check(await sb().from("results").delete().in("id", stale.map((r) => r.id)));
      for (const t of top) {
        const r = existing.find((x) => matches(x, t));
        check(
          r
            ? await sb().from("results").update({ performance: t.mark.mark }).eq("id", r.id)
            : await sb().from("results").insert({
                event_id: event!.id,
                position: t.rank,
                athlete_id: t.mark.athlete_id,
                relay_team_id: t.mark.relay_team_id,
                performance: t.mark.mark,
              }),
        );
      }
    }, "Top 3 saved to Prize Entry — certificates and points are updated.");

  // Start sheets / result sheets, one section per heat. Empty slots stay blank so officials can write in them.
  const sheetHead = isField
    ? ["SL No", "Bib Number", "Name", ...ATTEMPT_LABELS, "Best", "Status"]
    : ["SL No", "Bib Number", "Name", "Time", "Status"];
  const sheetRows = (rows: Mark[]): Cell[][] =>
    rows.map((m, i) => {
      const c = compByKey.get(keyOf(m));
      const slNo = m.lane ?? i + 1;
      const bib = c && c.bib !== "—" ? c.bib : "";
      return isField
        ? [slNo, bib, c?.name ?? "", ...ATTEMPT_LABELS.map((_, a) => m.attempts[a] ?? ""), m.mark, m.status]
        : [slNo, bib, c?.name ?? "", m.mark, m.status];
    });
  const groupTitle = (h: number) => (isField ? "Order" : round === "heat" ? `Heat ${h}` : groups.length > 1 ? `Final — race ${h}` : "Final");
  const sheetName = [event?.name, categoryById.get(event?.category_id ?? -1)?.name, isField ? "" : round === "heat" ? "Heats" : "Final"]
    .filter(Boolean)
    .join(" ");

  if (!ready || loading || marksLoading) return <Loading />;

  return (
    <>
      <PageHeader
        title="Heats & Scoring"
        description="Draw heats at random, enter times or distances from the ground, make the final, then send the top 3 to Prize Entry."
      />
      {!canEnter && (
        <Note tone="blue">
          Signed in as <b>{roleLabel(profile.role)}</b> — showing only your events.
        </Note>
      )}
      {!categories.length && <Empty>No events for this login.</Empty>}

      <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {categories.map((c) => (
          <button
            key={c.id}
            onClick={() => {
              setCategoryId(c.id);
              setEventId(null);
            }}
            className={cx(
              "shrink-0 rounded-full border px-4 py-2 text-sm font-semibold",
              c.id === catId ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white hover:border-blue-400",
            )}
          >
            {c.name}
          </button>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {catEvents.map((e) => {
          const em = marks.filter((m) => m.event_id === e.id);
          const status = em.some((m) => m.round === "final") ? "Final drawn" : em.length ? "Heats drawn" : "Not drawn";
          return (
            <button
              key={e.id}
              onClick={() => setEventId(e.id)}
              className={cx(
                "rounded-xl border-2 px-3 py-3 text-left",
                e.id === event?.id ? "border-blue-700 bg-blue-50" : "border-slate-200 bg-white hover:border-blue-300",
              )}
            >
              <div className="font-bold">{e.name}</div>
              <div className="text-xs text-slate-500">{status}</div>
            </button>
          );
        })}
      </div>

      {!event ? (
        <Empty>No events in this category.</Empty>
      ) : (
        <>
          {!isField && (
            <div className="mb-4 grid max-w-sm grid-cols-2 gap-1 rounded-xl bg-slate-200 p-1">
              {(["heat", "final"] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRoundPick(r)}
                  className={cx("rounded-lg py-2 text-sm font-bold", round === r ? "bg-white shadow" : "text-slate-600")}
                >
                  {r === "heat" ? "Heats" : "Final"}
                </button>
              ))}
            </div>
          )}

          <Card className="mb-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="text-sm text-slate-600">
                <b>{competitors.length}</b> {event.kind === "relay" ? "teams" : "athletes"} entered
                {!isField && roundMarks.length > 0 && ` · ${groups.length} ${round === "heat" ? "heat(s)" : "race(s)"}`}
              </div>
              {!isField && (
                <label className="text-sm">
                  <span className="block text-xs text-slate-500">Lanes</span>
                  <input type="number" min={1} className={cx(boxCls, "w-20 px-2")} value={lanes} onChange={(e) => setLanes(e.target.value)} />
                </label>
              )}
              {round === "heat" || isField ? (
                <Button disabled={busy || !competitors.length} onClick={draw}>
                  🎲 {roundMarks.length ? "Re-draw randomly" : isField ? "Draw order randomly" : "Draw heats randomly"}
                </Button>
              ) : (
                <>
                  <label className="text-sm">
                    <span className="block text-xs text-slate-500">Best from heats</span>
                    <input type="number" min={1} className={cx(boxCls, "w-20 px-2")} value={qualify} onChange={(e) => setQualify(e.target.value)} />
                  </label>
                  <Button disabled={busy || !heatRound.length} onClick={finalFromHeats}>
                    ⬆ Make final from heats
                  </Button>
                  <Button variant="outline" disabled={busy || !competitors.length} onClick={draw}>
                    🎲 Straight final (all, random lanes)
                  </Button>
                </>
              )}
              {roundMarks.length > 0 && missing.length > 0 && (
                <Button variant="outline" disabled={busy} onClick={addLate}>
                  + Add {missing.length} not in the draw
                </Button>
              )}
              {roundMarks.length > 0 && (
                <>
                  <ExportButtons
                    onExcel={() => downloadExcel(sheetName, groups.map((g) => ({ name: groupTitle(g.heat), rows: [sheetHead, ...sheetRows(g.rows)] })))}
                    onPdf={() =>
                      downloadTablePdf({
                        filename: sheetName,
                        title: sheetName,
                        settings,
                        sections: groups.map((g, i) => ({ heading: groupTitle(g.heat), head: sheetHead, body: sheetRows(g.rows), newPage: i > 0 })),
                      })
                    }
                  />
                  <Button variant="ghost" className="text-red-600" disabled={busy} onClick={clearRound}>
                    🗑 Clear
                  </Button>
                </>
              )}
            </div>
            {!isField && round === "heat" && !roundMarks.length && competitors.length > 0 && (
              <p className="mt-2 text-xs text-slate-500">
                {competitors.length} in {laneCount} lanes → {heatSizes(competitors.length, laneCount).length} heat(s) of{" "}
                {heatSizes(competitors.length, laneCount).join(", ")}.
              </p>
            )}
            {round === "final" && !isField && !roundMarks.length && (
              <p className="mt-2 text-xs text-slate-500">
                The best {qualifyCount} times from all heats go to the final, fastest in the centre lanes. Small events can skip heats with a
                straight final.
              </p>
            )}
          </Card>

          {!roundMarks.length ? (
            <Empty>Nothing drawn yet — use the button above.</Empty>
          ) : (
            <>
              <Note tone="blue">
                {isField
                  ? "Type each attempt (e.g. 4.25, X = foul, - = pass); the best counts. "
                  : "Type the time (e.g. 12.45 or 1:05.32) and press Enter. "}
                Lane{isField ? " (order)" : " and heat"} can be changed by editing the number.
              </Note>
              <div className="space-y-4">
                {groups.map((g) => {
                  const inHeat = new Map(ranked(g.rows, lowerIsBetter).map((r) => [r.mark.id, r.rank]));
                  return (
                    <Card key={g.heat}>
                      <h2 className="mb-2 text-lg font-bold">{groupTitle(g.heat)}</h2>
                      <Table
                        head={
                          isField
                            ? ["#", "Athlete", ...ATTEMPT_LABELS, "Best", "Status", "Rank"]
                            : ["Lane", "Athlete", "Time", "Status", round === "heat" ? "Heat / All" : "Rank", ...(round === "heat" ? ["Heat"] : [])]
                        }
                      >
                        {g.rows.map((m) => {
                          const c = compByKey.get(keyOf(m));
                          const rank = overallRank.get(m.id);
                          return (
                            <tr
                              key={m.id}
                              className={cx(m.status && "bg-slate-50 text-slate-400", round === "final" && !!rank && rank <= 3 && "bg-yellow-50")}
                            >
                              <Td>
                                <input
                                  key={`${m.id}-${m.lane}`}
                                  className={cx(boxCls, "w-12 px-1 text-center font-bold")}
                                  defaultValue={m.lane ?? ""}
                                  inputMode="numeric"
                                  onBlur={(e) => setNumber(m, "lane", e.target.value)}
                                  onKeyDown={blurOnEnter}
                                />
                              </Td>
                              <Td>
                                <div className="font-semibold">
                                  <span className="mr-1 text-slate-500">{c?.bib}</span> {c?.name ?? "?"}
                                </div>
                                {c?.school && <div className="text-xs text-slate-500">{c.school}</div>}
                                {called.get(keyOf(m)) === "present" && <Badge tone="green">Reported</Badge>}
                                {called.get(keyOf(m)) === "absent" && <Badge tone="red">Absent (call room)</Badge>}
                              </Td>
                              {isField ? (
                                <>
                                  {Array.from({ length: ATTEMPTS }, (_, i) => (
                                    <Td key={i}>
                                      <input
                                        key={`${m.id}-${i}-${m.attempts[i] ?? ""}`}
                                        className={cx(boxCls, "w-14 px-1 text-center")}
                                        defaultValue={m.attempts[i] ?? ""}
                                        inputMode="decimal"
                                        onBlur={(e) => saveAttempt(m, i, e.target.value)}
                                        onKeyDown={blurOnEnter}
                                      />
                                    </Td>
                                  ))}
                                  <Td className="font-bold">{m.mark}</Td>
                                </>
                              ) : (
                                <Td>
                                  <input
                                    key={`${m.id}-${m.mark}`}
                                    className={cx(boxCls, "w-24 px-2 font-bold")}
                                    defaultValue={m.mark}
                                    placeholder="0.00"
                                    inputMode="decimal"
                                    onBlur={(e) => saveTime(m, e.target.value)}
                                    onKeyDown={blurOnEnter}
                                  />
                                </Td>
                              )}
                              <Td>
                                <select
                                  className={cx(boxCls, "w-20 px-1")}
                                  value={m.status}
                                  onChange={(e) => update(m, { status: e.target.value as MarkStatus })}
                                >
                                  {STATUSES.map((s) => (
                                    <option key={s} value={s}>
                                      {s || "OK"}
                                    </option>
                                  ))}
                                </select>
                              </Td>
                              <Td className="whitespace-nowrap font-bold">
                                {round === "heat" ? (
                                  <>
                                    {inHeat.get(m.id) ?? "—"} <span className="text-xs font-normal text-slate-400">/ {rank ?? "—"}</span>{" "}
                                    {m.qualified && <Badge tone="green">Q</Badge>}
                                  </>
                                ) : (
                                  (rank ?? "—")
                                )}
                              </Td>
                              {round === "heat" && (
                                <Td>
                                  <input
                                    key={`${m.id}-h${m.heat}`}
                                    className={cx(boxCls, "w-12 px-1 text-center")}
                                    defaultValue={m.heat}
                                    inputMode="numeric"
                                    onBlur={(e) => setNumber(m, "heat", e.target.value)}
                                    onKeyDown={blurOnEnter}
                                  />
                                </Td>
                              )}
                            </tr>
                          );
                        })}
                      </Table>
                    </Card>
                  );
                })}
              </div>

              <Card className="mt-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold">{round === "heat" ? "All heats — ranking" : "Final ranking"}</h2>
                  {round === "final" && (
                    <Button variant="success" disabled={busy || !overall.length} onClick={publish}>
                      🏅 Save top 3 to Prize Entry
                    </Button>
                  )}
                </div>
                {!overall.length ? (
                  <Empty>No marks entered yet.</Empty>
                ) : (
                  <ol className="divide-y divide-slate-100">
                    {overall.map(({ mark: m, rank }, i) => {
                      const c = compByKey.get(keyOf(m));
                      const cut = round === "heat" && i === qualifyCount - 1 && i < overall.length - 1;
                      return (
                        <li key={m.id} className={cx("flex items-center gap-3 py-1.5 text-sm", cut && "border-b-2 border-dashed border-amber-400")}>
                          <span className="w-8 text-right font-bold text-slate-500">{rank}</span>
                          <span className="flex-1">
                            <b>{c?.name}</b> <span className="text-xs text-slate-500">{c?.school}</span>
                            {round === "heat" && <span className="ml-2 text-xs text-slate-400">Heat {m.heat}</span>}
                          </span>
                          <span className="font-bold">{m.mark}</span>
                        </li>
                      );
                    })}
                  </ol>
                )}
                {round === "heat" && overall.length > 0 && (
                  <p className="mt-2 text-xs text-slate-500">Dashed line = cut for the final (best {qualifyCount}). Open the Final tab to make the final.</p>
                )}
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
}
