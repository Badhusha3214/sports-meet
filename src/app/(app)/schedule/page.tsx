"use client";

import { useState } from "react";
import { useLive, useMeet } from "@/components/meet-context";
import {
  nextItem,
  ScheduleList,
  type ScheduleItem,
} from "@/components/schedule";
import { useToast } from "@/components/toast";
import {
  Button,
  Empty,
  ExportButtons,
  Field,
  inputCls,
  Loading,
  Modal,
  Note,
  PageHeader,
} from "@/components/ui";
import { downloadExcel } from "@/lib/excel";
import { downloadTablePdf } from "@/lib/pdf";
import { supabase } from "@/lib/supabase/client";
import { cx } from "@/lib/util";

const loadSchedule = async () =>
  ((
    await supabase()
      .from("schedule")
      .select("*")
      .order("sort_order")
      .order("id")
  ).data as ScheduleItem[]) ?? [];

const ROUNDS = ["Heats", "Semi Final", "Final"];

/** "SUB JUNIOR - BOYS" → "Sub Junior Boys", the way the printed order of events writes it. */
const prettyCategory = (name: string) =>
  name
    .split(/\s*-\s*|\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");

/** Same comparison the database uses to link a schedule row to its event ("100 M" = "100m"). */
const norm = (s: string) =>
  s
    .replace(/×/g, "x")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();

interface Draft {
  id: number | null;
  is_break: boolean;
  time_label: string;
  category: string;
  event: string;
  round: string;
  /** Id of the row to place it after; 0 = at the top, null = at the end. */
  after: number | null;
}

const blank: Draft = {
  id: null,
  is_break: false,
  time_label: "",
  category: "",
  event: "",
  round: "Final",
  after: null,
};

/** A labelled row of buttons (a <label> around buttons would press the first one when the label is clicked). */
const Group = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) => (
  <div role="group" aria-label={label}>
    <span className="mb-1 block text-sm font-semibold text-ink">{label}</span>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);

const chip = (active: boolean) =>
  cx(
    "rounded-md border px-3 py-1.5 text-sm font-semibold",
    active
      ? "border-ink bg-ink text-white"
      : "border-line bg-white hover:border-ink/40",
  );

/** Order of events: tap an event when it finishes and it turns green on the public /live page. Admins add, edit and reorder. */
export default function SchedulePage() {
  const {
    isAdmin,
    settings,
    categories,
    events: meetEvents,
    ready,
  } = useMeet();
  const toast = useToast();
  const {
    data: items,
    loading,
    refresh,
  } = useLive(loadSchedule, [] as ScheduleItem[], ["schedule"]);
  const [busy, setBusy] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  if (!ready || loading) return <Loading />;

  const events = items.filter((i) => !i.is_break);
  const doneCount = events.filter((i) => i.done).length;
  const next = nextItem(items);

  const update = async (
    i: ScheduleItem,
    patch: Partial<ScheduleItem>,
    ok?: string,
  ) => {
    setBusy(i.id);
    const { error } = await supabase()
      .from("schedule")
      .update(patch)
      .eq("id", i.id);
    setBusy(null);
    if (error) toast.error(error);
    else if (ok) toast.ok(ok);
    void refresh();
  };

  const setTime = (i: ScheduleItem, value: string) => {
    const v = value.trim();
    if (v !== i.time_label)
      void update(
        i,
        { time_label: v },
        `Time for #${i.sl_no ?? ""} ${i.event} changed to ${v || "blank"}.`,
      );
  };

  /** Saves an order: sort_order in steps of 10 and SL No 1, 2, 3… for events (breaks have none). Only changed rows are written. */
  const renumber = async (
    order: {
      id: number;
      is_break: boolean;
      sort_order: number;
      sl_no: number | null;
    }[],
  ) => {
    let sl = 0;
    const changes = order
      .map((r, idx) => ({
        r,
        sort_order: (idx + 1) * 10,
        sl_no: r.is_break ? null : ++sl,
      }))
      .filter((x) => x.r.sort_order !== x.sort_order || x.r.sl_no !== x.sl_no);
    const results = await Promise.all(
      changes.map((x) =>
        supabase()
          .from("schedule")
          .update({ sort_order: x.sort_order, sl_no: x.sl_no })
          .eq("id", x.r.id),
      ),
    );
    const failed = results.find((r) => r.error);
    if (failed) throw failed.error;
  };

  /** Runs a change from the form, then refreshes the list. */
  const act = async (fn: () => Promise<void>, ok: string, close = true) => {
    setSaving(true);
    try {
      await fn();
      toast.ok(ok);
      if (close) setDraft(null);
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
      void refresh();
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const row = {
      is_break: draft.is_break,
      time_label: draft.time_label.trim(),
      event: draft.event.trim(),
      category: draft.is_break ? "" : draft.category.trim(),
      round: draft.is_break ? "" : draft.round.trim(),
    };
    if (!row.event)
      return toast.error(
        draft.is_break
          ? "Type what the break is, e.g. Lunch Break."
          : "Pick or type the event.",
      );
    const label = row.is_break ? row.event : `${row.event} — ${row.category}`;
    if (draft.id) {
      const id = draft.id;
      return void act(async () => {
        const { error } = await supabase()
          .from("schedule")
          .update(row)
          .eq("id", id);
        if (error) throw error;
        // Switching between event and break changes the SL numbers.
        await renumber(
          items.map((i) =>
            i.id === id ? { ...i, is_break: row.is_break } : i,
          ),
        );
      }, `${label} updated.`);
    }
    void act(async () => {
      const { data, error } = await supabase()
        .from("schedule")
        .insert({ ...row, sort_order: 0 })
        .select()
        .single();
      if (error) throw error;
      const at =
        draft.after === null
          ? items.length
          : draft.after === 0
            ? 0
            : items.findIndex((i) => i.id === draft.after) + 1;
      await renumber([
        ...items.slice(0, at),
        data as ScheduleItem,
        ...items.slice(at),
      ]);
    }, `${label} added to the schedule.`);
  };

  const editing = draft?.id ? items.find((i) => i.id === draft.id) : undefined;
  const editingIdx = editing ? items.indexOf(editing) : -1;

  const move = (dir: -1 | 1) => {
    const to = editingIdx + dir;
    if (editingIdx < 0 || to < 0 || to >= items.length) return;
    const order = [...items];
    [order[editingIdx], order[to]] = [order[to], order[editingIdx]];
    void act(
      () => renumber(order),
      dir < 0 ? "Moved up." : "Moved down.",
      false,
    );
  };

  const remove = () => {
    if (
      !editing ||
      !confirm(
        `Remove "${editing.event}${editing.category ? ` — ${editing.category}` : ""}" from the schedule?`,
      )
    )
      return;
    void act(async () => {
      const { error } = await supabase()
        .from("schedule")
        .delete()
        .eq("id", editing.id);
      if (error) throw error;
      await renumber(items.filter((i) => i.id !== editing.id));
    }, "Removed from the schedule.");
  };

  const edit = (i: ScheduleItem) =>
    setDraft({
      id: i.id,
      is_break: i.is_break,
      time_label: i.time_label,
      category: i.category,
      event: i.event,
      round: i.round || "Final",
      after: null,
    });

  const rows = () =>
    items.map((i) => [
      i.sl_no ?? "",
      i.time_label,
      i.event,
      i.category,
      i.round,
      i.is_break ? "" : i.done ? "Done" : "",
    ]);
  const head = ["SL No", "Time", "Event", "Category", "Round", "Status"];

  // Events of the chosen category for the picker. Matched by name, the same way the Live page finds who is in an event.
  const draftCategory = draft
    ? categories.find((c) => norm(c.name) === norm(draft.category))
    : undefined;
  const categoryEvents = draftCategory
    ? meetEvents.filter((e) => e.category_id === draftCategory.id)
    : [];
  const linked =
    !!draft && categoryEvents.some((e) => norm(e.name) === norm(draft.event));
  const set = (patch: Partial<Draft>) =>
    setDraft((d) => (d ? { ...d, ...patch } : d));

  return (
    <>
      <PageHeader
        title="Schedule"
        description={`Order of events — ${doneCount} of ${events.length} done. Ticked events show green on the public Live page.`}
        actions={
          <>
            {isAdmin && (
              <Button onClick={() => setDraft({ ...blank })}>
                + Add to schedule
              </Button>
            )}
            <ExportButtons
              disabled={!items.length}
              onExcel={() =>
                downloadExcel("Order_of_Events", [
                  { name: "Order of Events", rows: [head, ...rows()] },
                ])
              }
              onPdf={() =>
                downloadTablePdf({
                  filename: "Order_of_Events",
                  title: "Order of Events",
                  settings,
                  sections: [{ head, body: rows() }],
                })
              }
            />
          </>
        }
      />

      {!items.length ? (
        <Empty>
          No schedule yet.
          {isAdmin && " Use “Add to schedule” to start the order of events."}
        </Empty>
      ) : (
        <>
          {next && (
            <div className="mb-4 flex flex-wrap items-center gap-3 border-l-4 border-accent bg-white p-3 ring-1 ring-line">
              <div className="flex-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-accent">
                  Up next
                </div>
                <div className="font-bold">
                  #{next.sl_no} {next.event} — {next.category} ({next.round}){" "}
                  {next.time_label && `· ${next.time_label}`}
                </div>
              </div>
              <Button
                variant="success"
                disabled={busy === next.id}
                onClick={() =>
                  update(next, { done: true }, `#${next.sl_no} marked done.`)
                }
              >
                ✓ Mark done
              </Button>
            </div>
          )}
          {isAdmin && (
            <Note tone="blue">
              Change a time by editing it in the list (e.g. when the meet runs
              late). Use <b>Edit</b> on a row to change, move or remove it.
            </Note>
          )}
          <ScheduleList
            items={items}
            time={
              isAdmin
                ? (i) => (
                    <input
                      key={`${i.id}-${i.time_label}`}
                      className={cx(inputCls, "px-2 py-1 text-sm")}
                      defaultValue={i.time_label}
                      placeholder="—"
                      onBlur={(e) => setTime(i, e.target.value)}
                      onKeyDown={(e) =>
                        e.key === "Enter" &&
                        (e.target as HTMLInputElement).blur()
                      }
                    />
                  )
                : undefined
            }
            action={(i) => (
              <>
                {!i.is_break && (
                  <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-green-600"
                      checked={i.done}
                      disabled={busy === i.id}
                      onChange={(e) => update(i, { done: e.target.checked })}
                    />
                    <span className="hidden sm:inline">Done</span>
                  </label>
                )}
                {isAdmin && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => edit(i)}
                  >
                    Edit
                  </Button>
                )}
              </>
            )}
          />
        </>
      )}

      <Modal
        open={!!draft}
        title={draft?.id ? "Edit schedule item" : "Add to schedule"}
        onClose={() => !saving && setDraft(null)}
      >
        {draft && (
          <form onSubmit={save} className="space-y-4">
            <div className="flex gap-2">
              <button
                type="button"
                className={chip(!draft.is_break)}
                onClick={() =>
                  set({
                    is_break: false,
                    event: draft.is_break ? "" : draft.event,
                  })
                }
              >
                Event
              </button>
              <button
                type="button"
                className={chip(draft.is_break)}
                onClick={() =>
                  set({
                    is_break: true,
                    event: draft.is_break ? draft.event : "",
                  })
                }
              >
                Break / ceremony
              </button>
            </div>

            {draft.is_break ? (
              <Field label="What is it?">
                <input
                  className={inputCls}
                  value={draft.event}
                  onChange={(e) => set({ event: e.target.value })}
                  placeholder="e.g. Lunch Break, Prize Distribution"
                />
              </Field>
            ) : (
              <>
                <Field label="Category">
                  <select
                    className={inputCls}
                    value={draftCategory?.id ?? ""}
                    onChange={(e) => {
                      const c = categories.find(
                        (x) => String(x.id) === e.target.value,
                      );
                      set({
                        category: c ? prettyCategory(c.name) : "",
                        event: "",
                      });
                    }}
                  >
                    <option value="">Choose a category…</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Event"
                  hint={
                    draft.event.trim() && !linked
                      ? "This isn't one of the category's events. It will show on the schedule, but the Live page can't list who is in it. Add the event in Meet Setup → Events first."
                      : undefined
                  }
                >
                  <input
                    className={inputCls}
                    list="schedule-events"
                    value={draft.event}
                    onChange={(e) => set({ event: e.target.value })}
                    placeholder={
                      draftCategory
                        ? "Pick or type, e.g. 100 M"
                        : "Choose a category first"
                    }
                    disabled={!draftCategory}
                  />
                  <datalist id="schedule-events">
                    {categoryEvents.map((e) => (
                      <option key={e.id} value={e.name} />
                    ))}
                  </datalist>
                </Field>
                <Group label="Round">
                  {ROUNDS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={draft.round === r}
                      className={chip(draft.round === r)}
                      onClick={() => set({ round: r })}
                    >
                      {r}
                    </button>
                  ))}
                </Group>
              </>
            )}

            <Field
              label="Time"
              hint="Optional. Leave blank when it follows straight after the one before."
            >
              <input
                className={inputCls}
                value={draft.time_label}
                onChange={(e) => set({ time_label: e.target.value })}
                placeholder="e.g. 9:30 AM"
              />
            </Field>

            {!draft.id ? (
              <Field label="Position">
                <select
                  className={inputCls}
                  value={draft.after === null ? "end" : String(draft.after)}
                  onChange={(e) =>
                    set({
                      after:
                        e.target.value === "end"
                          ? null
                          : Number(e.target.value),
                    })
                  }
                >
                  <option value="end">At the end</option>
                  <option value="0">At the top</option>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      After {i.sl_no ? `#${i.sl_no} ` : ""}
                      {i.event}
                      {i.category && ` — ${i.category}`}
                      {i.round && ` (${i.round})`}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <Group label="Position">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving || editingIdx <= 0}
                  onClick={() => move(-1)}
                >
                  ↑ Move up
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    saving || editingIdx < 0 || editingIdx >= items.length - 1
                  }
                  onClick={() => move(1)}
                >
                  ↓ Move down
                </Button>
                <span className="text-xs text-muted">
                  {editing?.sl_no ? `Now #${editing.sl_no}. ` : ""}Moves save
                  straight away.
                </span>
              </Group>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <Button type="submit" variant="success" disabled={saving}>
                {draft.id ? "Save changes" : "Add to schedule"}
              </Button>
              <Button
                variant="ghost"
                disabled={saving}
                onClick={() => setDraft(null)}
              >
                Cancel
              </Button>
              {draft.id && (
                <Button
                  variant="ghost"
                  className="ml-auto text-red-700"
                  disabled={saving}
                  onClick={remove}
                >
                  Remove from schedule
                </Button>
              )}
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
