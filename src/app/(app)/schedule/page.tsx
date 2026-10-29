"use client";

import { useState } from "react";
import { useLive, useMeet } from "@/components/meet-context";
import { nextItem, ScheduleList, type ScheduleItem } from "@/components/schedule";
import { useToast } from "@/components/toast";
import { Button, Empty, ExportButtons, inputCls, Loading, Note, PageHeader } from "@/components/ui";
import { downloadExcel } from "@/lib/excel";
import { downloadTablePdf } from "@/lib/pdf";
import { supabase } from "@/lib/supabase/client";
import { cx } from "@/lib/util";

const loadSchedule = async () =>
  ((await supabase().from("schedule").select("*").order("sort_order").order("id")).data as ScheduleItem[]) ?? [];

/** Order of events: tap an event when it finishes and it turns green on the public /live page. */
export default function SchedulePage() {
  const { isAdmin, settings, ready } = useMeet();
  const toast = useToast();
  const { data: items, loading, refresh } = useLive(loadSchedule, [] as ScheduleItem[], ["schedule"]);
  const [busy, setBusy] = useState<number | null>(null);

  if (!ready || loading) return <Loading />;

  const events = items.filter((i) => !i.is_break);
  const doneCount = events.filter((i) => i.done).length;
  const next = nextItem(items);

  const update = async (i: ScheduleItem, patch: Partial<ScheduleItem>, ok?: string) => {
    setBusy(i.id);
    const { error } = await supabase().from("schedule").update(patch).eq("id", i.id);
    setBusy(null);
    if (error) toast.error(error);
    else if (ok) toast.ok(ok);
    void refresh();
  };

  const setTime = (i: ScheduleItem, value: string) => {
    const v = value.trim();
    if (v !== i.time_label) void update(i, { time_label: v }, `Time for #${i.sl_no ?? ""} ${i.event} changed to ${v || "blank"}.`);
  };

  const rows = () =>
    items.map((i) => [i.sl_no ?? "", i.time_label, i.event, i.category, i.round, i.is_break ? "" : i.done ? "Done" : ""]);
  const head = ["SL No", "Time", "Event", "Category", "Round", "Status"];

  return (
    <>
      <PageHeader
        title="Schedule"
        description={`Order of events — ${doneCount} of ${events.length} done. Ticked events show green on the public Live page.`}
        actions={
          <ExportButtons
            disabled={!items.length}
            onExcel={() => downloadExcel("Order_of_Events", [{ name: "Order of Events", rows: [head, ...rows()] }])}
            onPdf={() => downloadTablePdf({ filename: "Order_of_Events", title: "Order of Events", settings, sections: [{ head, body: rows() }] })}
          />
        }
      />

      {!items.length ? (
        <Empty>No schedule yet.</Empty>
      ) : (
        <>
          {next && (
            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
              <div className="flex-1">
                <div className="text-xs font-semibold uppercase text-amber-800">Up next</div>
                <div className="font-bold">
                  #{next.sl_no} {next.event} — {next.category} ({next.round}) {next.time_label && `· ${next.time_label}`}
                </div>
              </div>
              <Button variant="success" disabled={busy === next.id} onClick={() => update(next, { done: true }, `#${next.sl_no} marked done.`)}>
                ✓ Mark done
              </Button>
            </div>
          )}
          {isAdmin && <Note tone="blue">Admins can change a time by editing it in the list (e.g. when the meet runs late).</Note>}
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
                      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    />
                  )
                : undefined
            }
            action={(i) => (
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
          />
        </>
      )}
    </>
  );
}
