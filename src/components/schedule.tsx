"use client";

import type { ReactNode } from "react";
import { cx } from "@/lib/util";

// Order of events, shared by the staff Schedule page and the public /live page.

export interface ScheduleItem {
  id: number;
  sort_order: number;
  sl_no: number | null;
  time_label: string;
  event: string;
  category: string;
  round: string;
  is_break: boolean;
  done: boolean;
  done_at: string | null;
}

/** The first item not yet done — what is on now / up next. */
export function nextItem(items: ScheduleItem[]): ScheduleItem | undefined {
  return items.find((i) => !i.is_break && !i.done);
}

/**
 * Time table. Done items turn green with a tick, the next item is highlighted.
 * `action` renders an extra control per row (staff: the Done checkbox).
 * With `onToggle`, tapping a row opens it and `detail` is shown underneath (public: who is in the event).
 */
export function ScheduleList({
  items,
  action,
  time,
  openId,
  onToggle,
  detail,
}: {
  items: ScheduleItem[];
  action?: (item: ScheduleItem) => ReactNode;
  time?: (item: ScheduleItem) => ReactNode;
  openId?: number | null;
  onToggle?: (item: ScheduleItem) => void;
  detail?: (item: ScheduleItem) => ReactNode;
}) {
  const next = nextItem(items);
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {items.map((i) =>
        i.is_break ? (
          <div key={i.id} className="border-t border-slate-200 bg-slate-100 px-4 py-2 text-center text-sm font-semibold text-slate-600 first:border-t-0">
            {i.time_label && <span className="mr-2 text-slate-500">{i.time_label}</span>}
            {i.event}
          </div>
        ) : (
          <div key={i.id} className="border-t border-slate-100 first:border-t-0">
          <div
            role={onToggle ? "button" : undefined}
            tabIndex={onToggle ? 0 : undefined}
            aria-expanded={onToggle ? openId === i.id : undefined}
            onClick={onToggle && (() => onToggle(i))}
            onKeyDown={onToggle && ((e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onToggle(i)))}
            className={cx(
              "flex items-center gap-3 px-3 py-2.5 sm:px-4",
              onToggle && "cursor-pointer hover:bg-slate-50",
              i.done && "bg-green-50",
              i === next && "bg-amber-50 ring-2 ring-inset ring-amber-300",
            )}
          >
            <span className="w-7 shrink-0 text-right text-xs text-slate-400">{i.sl_no}</span>
            <span className={cx("w-20 shrink-0 text-sm font-semibold", i.done ? "text-green-700" : "text-slate-800")}>
              {time ? time(i) : i.time_label || <span className="font-normal text-slate-400">↳ next</span>}
            </span>
            <div className="min-w-0 flex-1">
              <div className={cx("font-semibold", i.done && "text-green-800")}>{i.event}</div>
              <div className="text-xs text-slate-500">
                {i.category}
                {i.round && (
                  <span
                    className={cx(
                      "ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold",
                      i.round === "Final" ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-600",
                    )}
                  >
                    {i.round}
                  </span>
                )}
              </div>
            </div>
            {i.done ? (
              <span className="shrink-0 rounded-full bg-green-600 px-2.5 py-1 text-xs font-bold text-white">✓ Done</span>
            ) : i === next ? (
              <span className="shrink-0 rounded-full bg-amber-400 px-2.5 py-1 text-xs font-bold text-amber-950">Up next</span>
            ) : null}
            {action?.(i)}
            {onToggle && <span className={cx("shrink-0 text-slate-400 transition", openId === i.id && "rotate-180")}>▾</span>}
          </div>
          {openId === i.id && detail?.(i)}
          </div>
        ),
      )}
    </div>
  );
}
