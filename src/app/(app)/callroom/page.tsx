"use client";

import { useMemo, useState } from "react";
import { useLive, useMeet } from "@/components/meet-context";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, Empty, inputCls, Loading, Note, PageHeader } from "@/components/ui";
import { loadCheckins, type Checkin } from "@/lib/checkins";
import { EMPTY_SNAPSHOT, loadSnapshot, SNAPSHOT_TABLES } from "@/lib/load";
import type { Mark } from "@/lib/marks";
import { supabase } from "@/lib/supabase/client";
import { cx, fetchAll } from "@/lib/util";

interface Row {
  key: string;
  athleteId: number | null;
  teamId: number | null;
  bib: string;
  name: string;
  school: string;
  heat: number | null;
  lane: number | null;
}

type Status = Checkin["status"];

const loadMarks = () => fetchAll<Mark>((f, t) => supabase().from("marks").select("*").order("id").range(f, t));
const keyOf = (m: { athlete_id: number | null; relay_team_id: number | null }) =>
  m.athlete_id ? `a${m.athlete_id}` : `t${m.relay_team_id}`;

/** Call room: tick off athletes as they report for an event. Absent ones show as DNS on the heat sheets. */
export default function CallRoomPage() {
  const { categories, events, schoolById, ready } = useMeet();
  const toast = useToast();
  const { data: snap, loading } = useLive(loadSnapshot, EMPTY_SNAPSHOT, SNAPSHOT_TABLES);
  const { data: marks } = useLive(loadMarks, [] as Mark[], ["marks"]);
  const { data: checkins, refresh } = useLive(loadCheckins, [] as Checkin[], ["checkins"]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [eventId, setEventId] = useState<number | null>(null);
  const [bibInput, setBibInput] = useState("");
  const [busy, setBusy] = useState(false);

  const catId = categoryId ?? categories[0]?.id ?? null;
  const catEvents = events.filter((e) => e.category_id === catId);
  const event = events.find((e) => e.id === eventId && e.category_id === catId) ?? catEvents[0] ?? null;

  // Everyone entered, with heat & lane from the latest drawn round (final if drawn, else heats).
  const rows: Row[] = useMemo(() => {
    if (!event) return [];
    const em = marks.filter((m) => m.event_id === event.id);
    const latest = em.some((m) => m.round === "final") ? em.filter((m) => m.round === "final") : em;
    const slot = new Map(latest.map((m) => [keyOf(m), m]));
    const athletes = new Map(snap.athletes.map((a) => [a.id, a]));
    const list: Row[] =
      event.kind === "relay"
        ? snap.teams
            .filter((t) => t.event_id === event.id)
            .map((t) => ({
              key: `t${t.id}`,
              athleteId: null,
              teamId: t.id,
              bib: `Team ${t.team_label}`,
              name: schoolById.get(t.school_id)?.name ?? "",
              school: "",
              heat: null,
              lane: null,
            }))
        : snap.entries
            .filter((e) => e.event_id === event.id)
            .map((e) => athletes.get(e.athlete_id))
            .filter((a): a is NonNullable<typeof a> => !!a)
            .map((a) => ({
              key: `a${a.id}`,
              athleteId: a.id,
              teamId: null,
              bib: a.bib ? String(a.bib) : "",
              name: a.name,
              school: schoolById.get(a.school_id)?.name ?? "",
              heat: null,
              lane: null,
            }));
    for (const r of list) {
      const m = slot.get(r.key);
      if (m) Object.assign(r, { heat: m.heat, lane: m.lane });
    }
    return list.sort(
      (a, b) =>
        (a.heat ?? 999) - (b.heat ?? 999) ||
        (a.lane ?? 999) - (b.lane ?? 999) ||
        (Number(a.bib) || 0) - (Number(b.bib) || 0) ||
        a.name.localeCompare(b.name),
    );
  }, [event, marks, snap, schoolById]);

  const status = new Map(checkins.filter((c) => c.event_id === event?.id).map((c) => [keyOf(c), c.status]));
  const reported = rows.filter((r) => status.get(r.key) === "present").length;
  const absent = rows.filter((r) => status.get(r.key) === "absent").length;
  const waiting = rows.filter((r) => !status.get(r.key));
  const drawn = rows.some((r) => r.heat != null);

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

  const save = async (list: Row[], s: Status | null) => {
    const sb = supabase();
    for (const kind of ["athlete", "team"] as const) {
      const part = list.filter((r) => (kind === "athlete" ? r.athleteId : r.teamId));
      if (!part.length) continue;
      const col = kind === "athlete" ? "athlete_id" : "relay_team_id";
      const ids = part.map((r) => (kind === "athlete" ? r.athleteId! : r.teamId!));
      const res = s
        ? await sb
            .from("checkins")
            .upsert(ids.map((id) => ({ event_id: event!.id, [col]: id, status: s })), { onConflict: `event_id,${col}` })
        : await sb.from("checkins").delete().eq("event_id", event!.id).in(col, ids);
      if (res.error) throw res.error;
    }
  };

  // Tapping the current status again clears it.
  const mark = (r: Row, s: Status) => run(() => save([r], status.get(r.key) === s ? null : s));

  const byBib = (e: React.FormEvent) => {
    e.preventDefault();
    const bib = bibInput.trim();
    if (!bib) return;
    const r = rows.find((x) => x.bib === bib);
    if (!r) return toast.error(`Bib ${bib} is not entered in ${event?.name}.`);
    setBibInput("");
    void run(() => save([r], "present"), `${r.name} reported.`);
  };

  const restAbsent = () => {
    if (!confirm(`Mark the ${waiting.length} who have not reported as absent? They get DNS on the heat sheets.`)) return;
    void run(() => save(waiting, "absent"), `${waiting.length} marked absent.`);
  };

  if (!ready || loading) return <Loading />;

  return (
    <>
      <PageHeader title="Call Room" description="Tick athletes off as they report. Anyone marked absent shows as DNS on the heat sheets." />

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
          const done = checkins.filter((c) => c.event_id === e.id).length;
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
              <div className="text-xs text-slate-500">{done ? `${done} checked` : "Not started"}</div>
            </button>
          );
        })}
      </div>

      {!event ? (
        <Empty>No events in this category.</Empty>
      ) : !rows.length ? (
        <Empty>No one is entered in {event.name}.</Empty>
      ) : (
        <>
          <Card className="mb-4">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="green">{reported} reported</Badge>
              <Badge tone="red">{absent} absent</Badge>
              <Badge tone="amber">{waiting.length} waiting</Badge>
              {event.kind !== "relay" && (
                <form onSubmit={byBib} className="flex gap-2">
                  <input
                    className={cx(inputCls, "w-32")}
                    placeholder="Bib no."
                    inputMode="numeric"
                    value={bibInput}
                    onChange={(e) => setBibInput(e.target.value)}
                  />
                  <Button type="submit" variant="success" disabled={busy}>
                    ✓ Reported
                  </Button>
                </form>
              )}
              {waiting.length > 0 && (
                <Button variant="outline" className="ml-auto text-red-700" disabled={busy} onClick={restAbsent}>
                  Mark {waiting.length} not reported as absent
                </Button>
              )}
            </div>
          </Card>

          {!drawn && <Note tone="blue">Heats are not drawn yet — showing everyone by bib number.</Note>}

          <div className="space-y-2">
            {rows.map((r, i) => {
              const s = status.get(r.key);
              const newHeat = r.heat != null && r.heat !== rows[i - 1]?.heat;
              return (
                <div key={r.key}>
                  {newHeat && <h2 className="mb-1 mt-4 text-sm font-bold uppercase tracking-wide text-slate-500">Heat {r.heat}</h2>}
                  <div
                    className={cx(
                      "flex flex-wrap items-center gap-3 rounded-xl border bg-white px-3 py-2",
                      s === "present" && "border-emerald-400 bg-emerald-50",
                      s === "absent" && "border-red-300 bg-red-50 text-slate-500",
                      !s && "border-slate-200",
                    )}
                  >
                    {r.lane != null && <span className="w-14 text-xs text-slate-500">Lane {r.lane}</span>}
                    <span className="w-20 text-lg font-bold">{r.bib || "—"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{r.name}</span>
                      {r.school && <span className="block text-xs text-slate-500">{r.school}</span>}
                    </span>
                    <Button variant={s === "present" ? "success" : "outline"} disabled={busy} onClick={() => mark(r, "present")}>
                      ✓ Reported
                    </Button>
                    <Button variant={s === "absent" ? "danger" : "outline"} disabled={busy} onClick={() => mark(r, "absent")}>
                      ✗ Absent
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
