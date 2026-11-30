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
    <div className="overflow-hidden rounded-md border border-line bg-white">
      {items.map((i) =>
        i.is_break ? (
          <div key={i.id} className="flex items-center gap-3 border-t border-line bg-paper px-4 py-2 first:border-t-0">
            <div className="flex-1 text-center text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              {i.time_label && <span className="mr-2">{i.time_label}</span>}
              {i.event}
            </div>
            {action?.(i)}
          </div>
        ) : (
          <div key={i.id} className="border-t border-line/70 first:border-t-0">
          <div
            role={onToggle ? "button" : undefined}
            tabIndex={onToggle ? 0 : undefined}
            aria-expanded={onToggle ? openId === i.id : undefined}
            onClick={onToggle && (() => onToggle(i))}
            onKeyDown={onToggle && ((e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onToggle(i)))}
            className={cx(
              "flex items-center gap-3 border-l-[3px] px-3 py-2.5 sm:px-4",
              onToggle && "cursor-pointer hover:bg-paper",
              i === next ? "border-accent bg-accent-soft/60" : i.done ? "border-emerald-600" : "border-transparent",
            )}
          >
            <span className="w-6 shrink-0 text-right text-xs text-muted/70">{i.sl_no}</span>
            <span className={cx("w-20 shrink-0 text-sm font-semibold", i.done ? "text-muted" : "text-ink")}>
              {time ? time(i) : i.time_label || <span className="font-normal text-muted/70">↳ next</span>}
            </span>
            <div className="min-w-0 flex-1">
              <div className={cx("font-semibold", i.done ? "text-muted" : "text-ink")}>{i.event}</div>
              <div className="text-xs text-muted">
                {i.category}
                {i.round && <span className={cx("ml-2 font-semibold uppercase tracking-wide", i.round === "Final" && "text-brand")}>{i.round}</span>}
              </div>
            </div>
            {i.done ? (
              <span className="shrink-0 text-xs font-bold uppercase tracking-wider text-emerald-700">✓ Done</span>
            ) : i === next ? (
              <span className="shrink-0 text-xs font-bold uppercase tracking-wider text-accent">Up next</span>
            ) : null}
            {action?.(i)}
            {onToggle && <span className={cx("shrink-0 text-muted transition-transform", openId === i.id && "rotate-180")}>▾</span>}
          </div>
          {openId === i.id && detail?.(i)}
          </div>
        ),
      )}
    </div>
  );
}
