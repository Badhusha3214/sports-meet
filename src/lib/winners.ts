import { downloadExcel, type Cell } from "@/lib/excel";
import { downloadTablePdf } from "@/lib/pdf";
import type { Settings } from "@/lib/types";
import { POSITION_LABEL } from "@/lib/util";

/** One placing, already in print order (category → event → position). */
export interface WinnerRow {
  category: string;
  event: string;
  position: number;
  name: string;
  school: string;
  performance: string;
}

const HEAD = ["Event", "Place", "Name", "School", "Performance"];

function byCategory(rows: WinnerRow[]) {
  const m = new Map<string, WinnerRow[]>();
  for (const r of rows) m.set(r.category, [...(m.get(r.category) ?? []), r]);
  return [...m];
}

const body = (rows: WinnerRow[]): Cell[][] =>
  rows.map((r, i) => [
    i > 0 && rows[i - 1].event === r.event ? "" : r.event,
    POSITION_LABEL[r.position] ?? r.position,
    r.name,
    r.school,
    r.performance,
  ]);

/** Winners list as a printable PDF: one table per category, the event name shown once per event. */
export function downloadWinnersPdf(rows: WinnerRow[], settings: Pick<Settings, "meet_name" | "venue" | "meet_date"> | null) {
  downloadTablePdf({
    filename: "Winners_List",
    title: "List of Winners",
    settings: settings as Settings | null,
    sections: byCategory(rows).map(([category, list]) => ({ heading: category, head: HEAD, body: body(list) })),
  });
}

export function downloadWinnersExcel(rows: WinnerRow[]) {
  downloadExcel("Winners_List", [
    {
      name: "Winners",
      rows: [["Category", ...HEAD], ...rows.map((r) => [r.category, r.event, POSITION_LABEL[r.position] ?? r.position, r.name, r.school, r.performance])],
    },
  ]);
}
