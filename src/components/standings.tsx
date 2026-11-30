"use client";

import { cx } from "@/lib/util";

// Shared by the staff Points Table and the public /live page so both rank the same way.

export interface Medals {
  gold: number;
  silver: number;
  bronze: number;
  points: number;
}

/** Points per school per category, as returned by school_category_points(). */
export interface CategoryPoints extends Medals {
  school_id: number;
  category_id: number;
}

export interface Standing extends Medals {
  schoolId: number;
  school: string;
}

export interface AthleteScore extends Medals {
  athleteId: number;
  name: string;
  bib: number | null;
  school: string;
  categoryId: number;
  wins: string[];
}

interface CategoryLike {
  id: number;
  name: string;
  counts_for_points: boolean;
}

export const byMedals = (a: Medals, b: Medals) => b.points - a.points || b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze;

/** An age group with its girls' and boys' categories, e.g. KIDDIES = KIDDIES - GIRLS + KIDDIES - BOYS. */
export interface CategoryGroup {
  key: string;
  name: string;
  categories: CategoryLike[];
  /** True when at least one of its categories counts for the overall total. */
  counts_for_points: boolean;
}

/** "SUB JUNIOR - BOYS" → "SUB JUNIOR". Categories without a " - GIRLS/BOYS" suffix stay as they are. */
export function ageGroupName(name: string): string {
  return name.replace(/\s*-\s*(GIRLS|BOYS)\s*$/i, "").trim();
}

/** Groups girls' and boys' categories of the same age group, keeping the categories' order. */
export function groupCategories(categories: CategoryLike[]): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>();
  for (const c of categories) {
    const name = ageGroupName(c.name);
    const g = groups.get(name) ?? { key: name, name, categories: [], counts_for_points: false };
    g.categories.push(c);
    g.counts_for_points ||= c.counts_for_points;
    groups.set(name, g);
  }
  return [...groups.values()];
}

/**
 * One row per school, ranked by points, then golds, silvers, bronzes.
 * Overall (categoryIds = null) adds up only the categories that count; otherwise just the given categories.
 */
export function buildStandings(
  schools: { id: number; name: string }[],
  categories: CategoryLike[],
  rows: CategoryPoints[],
  categoryIds: number[] | null,
): Standing[] {
  const counted = new Set(categoryIds ?? categories.filter((c) => c.counts_for_points).map((c) => c.id));
  return schools
    .map((s) => {
      const mine = rows.filter((r) => r.school_id === s.id && counted.has(r.category_id));
      const total = (k: keyof Medals) => mine.reduce((n, r) => n + r[k], 0);
      return { schoolId: s.id, school: s.name, gold: total("gold"), silver: total("silver"), bronze: total("bronze"), points: total("points") };
    })
    .sort((a, b) => byMedals(a, b) || a.school.localeCompare(b.school));
}

/** Ranked athletes of a category and its champion(s) — joint champions when fully tied. */
export function championsOf(scores: AthleteScore[], categoryId: number) {
  const ranked = scores.filter((s) => s.categoryId === categoryId).sort((a, b) => byMedals(a, b) || a.name.localeCompare(b.name));
  const champions = ranked.length && ranked[0].points > 0 ? ranked.filter((s) => byMedals(s, ranked[0]) === 0) : [];
  return { ranked, champions };
}

/** Champion of a category in a gold box, followed by the next few athletes. */
export function ChampionCard({ category, scores, top }: { category: CategoryLike; scores: AthleteScore[]; top: number }) {
  const { ranked, champions } = championsOf(scores, category.id);
  return (
    <div className="rounded-md border border-line bg-white p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="font-bold">{category.name}</h3>
        <span className="text-xs text-muted">Individual champion</span>
      </div>
      {!champions.length ? (
        <p className="text-sm text-muted">No individual results yet.</p>
      ) : (
        <>
          {champions.map((s) => (
            <div key={s.athleteId} className="mb-2 border-l-4 border-accent bg-accent-soft/50 px-3 py-2.5">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold text-ink">
                    {s.name} {champions.length > 1 && <span className="text-xs font-normal text-muted">(joint)</span>}
                  </div>
                  <div className="truncate text-xs text-muted">
                    {s.bib ? `Bib ${s.bib} · ` : ""}
                    {s.school}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-display text-2xl font-bold leading-none text-ink">{s.points}</div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    G {s.gold} · S {s.silver} · B {s.bronze}
                  </div>
                </div>
              </div>
              <div className="mt-1 text-xs text-muted">{s.wins.join(" · ")}</div>
            </div>
          ))}
          {ranked.length > champions.length && (
            <table className="w-full text-xs">
              <tbody>
                {ranked.slice(champions.length, top).map((s) => (
                  <tr key={s.athleteId} className="border-t border-line/70">
                    <td className="py-1.5 pr-2 font-medium">{s.name}</td>
                    <td className="truncate pr-2 text-muted">{s.school}</td>
                    <td className="whitespace-nowrap pr-2 text-muted">
                      {s.gold}-{s.silver}-{s.bronze}
                    </td>
                    <td className="text-right font-bold text-ink">{s.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

/** Overall / Individual Champions / one chip per age group (girls and boys together). */
export type StandingsView = "overall" | "individual" | string;

export function ViewChips({
  groups,
  view,
  onChange,
  count,
}: {
  groups: CategoryGroup[];
  view: StandingsView;
  onChange: (v: StandingsView) => void;
  count?: (group: CategoryGroup) => number;
}) {
  const chip = (active: boolean, muted = false) =>
    cx(
      "rounded-md border px-3.5 py-2 text-sm font-semibold",
      active ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink/40",
      muted && !active && "text-muted",
    );
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <button onClick={() => onChange("overall")} className={cx(chip(view === "overall"), "font-bold")}>
        Overall
      </button>
      <button onClick={() => onChange("individual")} className={cx(chip(view === "individual"), "font-bold")}>
        Individual Champions
      </button>
      {groups.map((g) => (
        <button key={g.key} onClick={() => onChange(g.key)} className={chip(view === g.key, !g.counts_for_points)}>
          {g.name}
          {count && <span className={cx("ml-1.5 text-xs", view === g.key ? "text-white/70" : "text-muted")}>{count(g)}</span>}
        </button>
      ))}
    </div>
  );
}

/** School ranking table. */
export function StandingTable({ standings }: { standings: Standing[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-line bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-paper text-[11px] uppercase tracking-wider text-muted">
          <tr>
            <th className="px-3 py-2">Rank</th>
            <th className="px-3 py-2">School</th>
            {/* On phones the medal counts sit under the school name so Points stays on screen. */}
            <th className="hidden px-3 py-2 text-center sm:table-cell">Gold</th>
            <th className="hidden px-3 py-2 text-center sm:table-cell">Silver</th>
            <th className="hidden px-3 py-2 text-center sm:table-cell">Bronze</th>
            <th className="px-3 py-2 text-right">Points</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70">
          {standings.map((s, i) => (
            <tr key={s.schoolId} className={cx("border-l-[3px]", i === 0 && s.points > 0 ? "border-accent bg-accent-soft/40" : "border-transparent")}>
              <td className="px-3 py-2 font-display text-lg font-bold text-muted">{i + 1}</td>
              <td className="px-3 py-2 font-semibold text-ink">
                {s.school}
                <div className="mt-0.5 text-xs font-normal text-muted sm:hidden">
                  Gold {s.gold} · Silver {s.silver} · Bronze {s.bronze}
                </div>
              </td>
              <td className="hidden px-3 py-2 text-center sm:table-cell">{s.gold}</td>
              <td className="hidden px-3 py-2 text-center sm:table-cell">{s.silver}</td>
              <td className="hidden px-3 py-2 text-center sm:table-cell">{s.bronze}</td>
              <td className="px-3 py-2 text-right font-display text-xl font-bold text-ink">{s.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
