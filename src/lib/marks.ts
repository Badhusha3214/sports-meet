// Heats & scoring helpers: parsing times/distances, random draws, lane seeding and ranking.

export type Round = "heat" | "final";
export type MarkStatus = "" | "DNS" | "DNF" | "DQ" | "NM";

export interface Mark {
  id: number;
  event_id: number;
  round: Round;
  heat: number;
  lane: number | null;
  athlete_id: number | null;
  relay_team_id: number | null;
  mark: string;
  value: number | null;
  attempts: string[];
  status: MarkStatus;
  qualified: boolean;
}

export const STATUSES: MarkStatus[] = ["", "DNS", "DNF", "DQ", "NM"];

/** "12.45" → 12.45, "1:05.32" → 65.32, "1.05.32" (min.sec.hund) → 65.32. null when not a time. */
export function parseTime(input: string): number | null {
  const s = input.trim().replace(/s$/i, "").replace(",", ".");
  if (!s) return null;
  let m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(s);
  if (m && Number(m[2]) < 60) return round2(Number(m[1]) * 60 + Number(m[2]));
  m = /^(\d+)\.(\d{2})\.(\d+)$/.exec(s);
  if (m && Number(m[2]) < 60) return round2(Number(m[1]) * 60 + Number(`${m[2]}.${m[3]}`));
  if (/^\d+(\.\d+)?$/.test(s)) return round2(Number(s));
  return null;
}

/** 12.45 → "12.45", 65.3 → "1:05.30". */
export function formatTime(sec: number): string {
  if (sec < 60) return sec.toFixed(2);
  const min = Math.floor(sec / 60);
  return `${min}:${(sec - min * 60).toFixed(2).padStart(5, "0")}`;
}

/** "4.25", "4.25m", "4,25" → 4.25. null for anything else (e.g. "X" for a foul). */
export function parseDistance(input: string): number | null {
  const s = input.trim().replace(/m$/i, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(s) ? round2(Number(s)) : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Splits n competitors into as few heats as the lanes allow, sizes as even as possible (19 in 8 lanes → 7, 6, 6). */
export function heatSizes(n: number, lanes: number): number[] {
  const heats = Math.max(1, Math.ceil(n / lanes));
  return Array.from({ length: heats }, (_, i) => Math.floor(n / heats) + (i < n % heats ? 1 : 0));
}

/** Lanes from the centre out, for seeding a final: 8 lanes → 4, 5, 3, 6, 2, 7, 1, 8. */
export function centreLanes(lanes: number): number[] {
  const mid = Math.ceil(lanes / 2);
  const out = [mid];
  for (let d = 1; out.length < lanes; d++) {
    if (mid + d <= lanes) out.push(mid + d);
    if (mid - d >= 1) out.push(mid - d);
  }
  return out;
}

/** A field athlete's valid attempts, longest first: ["4.10", "X", "4.25"] → [4.25, 4.10]. */
const bestFirst = (m: Mark) =>
  (m.attempts ?? [])
    .map(parseDistance)
    .filter((d): d is number => d != null)
    .sort((a, b) => b - a);

/**
 * Compares two marks, better first. Field events (higher is better) break a tie on the best mark
 * with the second-best attempt, then the third, and so on. 0 means a genuine tie.
 */
function compareMarks(a: Mark, b: Mark, lowerIsBetter: boolean): number {
  if (lowerIsBetter) return a.value! - b.value!;
  if (a.value !== b.value) return b.value! - a.value!;
  const x = bestFirst(a);
  const y = bestFirst(b);
  for (let i = 1; i < Math.max(x.length, y.length); i++) {
    const d = (y[i] ?? -1) - (x[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

/** Valid marks best-first (fastest time or longest distance); only genuine ties share a rank. */
export function ranked(marks: Mark[], lowerIsBetter: boolean): { mark: Mark; rank: number }[] {
  const valid = marks.filter((m) => !m.status && m.value != null).sort((a, b) => compareMarks(a, b, lowerIsBetter));
  return valid.map((m) => ({ mark: m, rank: valid.findIndex((x) => compareMarks(x, m, lowerIsBetter) === 0) + 1 }));
}
