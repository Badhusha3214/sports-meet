"use client";

import { useEffect, useState } from "react";
import { useMeet } from "@/components/meet-context";
import { useToast } from "@/components/toast";
import {
  Button,
  Card,
  Empty,
  Field,
  inputCls,
  Loading,
  PageHeader,
  Table,
  Td,
} from "@/components/ui";
import { logoUrl } from "@/lib/logo";
import { supabase } from "@/lib/supabase/client";
import type { Settings } from "@/lib/types";
import { cx } from "@/lib/util";

type Tab = "meet" | "schools" | "classes" | "categories" | "events";

/** Input that saves itself when it loses focus. */
function Cell({
  value,
  onSave,
  type = "text",
  className,
  placeholder,
}: {
  value: string | number | null;
  onSave: (v: string) => void;
  type?: string;
  className?: string;
  placeholder?: string;
}) {
  return (
    <input
      key={String(value ?? "")}
      type={type}
      className={cx(inputCls, "py-1.5", className)}
      defaultValue={value ?? ""}
      placeholder={placeholder}
      onBlur={(e) =>
        e.target.value !== String(value ?? "") && onSave(e.target.value)
      }
      onKeyDown={(e) =>
        e.key === "Enter" && (e.target as HTMLInputElement).blur()
      }
    />
  );
}

export default function SetupPage() {
  const {
    isAdmin,
    settings,
    schools,
    categories,
    events,
    classes,
    categoryById,
    reload,
    ready,
  } = useMeet();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("meet");
  const [form, setForm] = useState<Settings | null>(settings);
  const [eventCat, setEventCat] = useState("");
  const [newSchool, setNewSchool] = useState("");
  const [newClass, setNewClass] = useState("");
  const [logoBusy, setLogoBusy] = useState(false);
  const [newEvent, setNewEvent] = useState({
    category: "",
    name: "",
    kind: "track",
    max: "",
    both: true,
  });

  useEffect(() => setForm(settings), [settings]);

  if (!ready || !form) return <Loading />;
  if (!isAdmin)
    return <Empty>Only an administrator can change the meet setup.</Empty>;

  const update = async (
    table: string,
    id: number,
    patch: Record<string, unknown>,
  ) => {
    const { error } = await supabase().from(table).update(patch).eq("id", id);
    if (error) toast.error(error);
    else toast.ok("Saved.");
    await reload();
  };
  const insert = async (
    table: string,
    row: Record<string, unknown> | Record<string, unknown>[],
  ) => {
    const { error } = await supabase().from(table).insert(row);
    if (error) toast.error(error);
    else toast.ok("Added.");
    await reload();
  };
  const remove = async (table: string, id: number, label: string) => {
    if (!confirm(`Delete ${label}?`)) return;
    const { error } = await supabase().from(table).delete().eq("id", id);
    if (error) toast.error(error);
    else toast.ok("Deleted.");
    await reload();
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    // Only the fields on this form; the address, logo and bib lock are changed elsewhere.
    const patch = {
      meet_name: form.meet_name,
      organiser: form.organiser,
      venue: form.venue,
      meet_date: form.meet_date || null,
      director_name: form.director_name,
      principal_name: form.principal_name,
      points_first: form.points_first,
      points_second: form.points_second,
      points_third: form.points_third,
      relay_points_first: form.relay_points_first,
      relay_points_second: form.relay_points_second,
      relay_points_third: form.relay_points_third,
      public_results: form.public_results,
    };
    const { error } = await supabase()
      .from("settings")
      .update(patch)
      .eq("id", form.id);
    if (error) return toast.error(error);
    toast.ok("Meet settings saved.");
    await reload();
  };

  /** Logos live in the public "logos" bucket under the meet's own folder. */
  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
      return toast.error("Use a PNG, JPG or WebP image.");
    if (file.size > 1024 * 1024)
      return toast.error("The logo must be under 1 MB.");
    setLogoBusy(true);
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${form.id}/logo-${Date.now()}.${ext}`;
    const sb = supabase();
    const up = await sb.storage.from("logos").upload(path, file, { contentType: file.type });
    if (up.error) {
      setLogoBusy(false);
      return toast.error(up.error);
    }
    const { error } = await sb.from("settings").update({ logo_path: path }).eq("id", form.id);
    if (error) {
      await sb.storage.from("logos").remove([path]);
      setLogoBusy(false);
      return toast.error(error);
    }
    if (form.logo_path) await sb.storage.from("logos").remove([form.logo_path]);
    setLogoBusy(false);
    toast.ok("Logo updated.");
    await reload();
  };

  const clearLogo = async () => {
    if (!form.logo_path || !confirm("Go back to the default logo?")) return;
    const sb = supabase();
    const { error } = await sb.from("settings").update({ logo_path: null }).eq("id", form.id);
    if (error) return toast.error(error);
    await sb.storage.from("logos").remove([form.logo_path]);
    toast.ok("Logo removed.");
    await reload();
  };

  const addClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = newClass
      .split(",")
      .map((n) => n.trim().replace(/\s+/g, " "))
      .filter(Boolean)
      .filter((n) => !classes.some((c) => c.name.toLowerCase() === n.toLowerCase()));
    if (!names.length) return toast.error("That class is already in the list.");
    const start = (classes.at(-1)?.sort_order ?? 0) + 10;
    await insert(
      "classes",
      names.map((name, i) => ({ name, sort_order: start + i * 10 })),
    );
    setNewClass("");
  };

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) =>
    setForm((f) => (f ? { ...f, [k]: v } : f));
  const shownEvents = events.filter(
    (e) => !eventCat || String(e.category_id) === eventCat,
  );

  // The same age group's other category ("SUB JUNIOR - GIRLS" ↔ "SUB JUNIOR - BOYS"), so an event can be added to both at once.
  const ageGroup = (name: string) =>
    name
      .replace(/\s*-\s*(GIRLS|BOYS)\s*$/i, "")
      .trim()
      .toLowerCase();
  const picked = categoryById.get(Number(newEvent.category));
  const twin = picked
    ? categories.find(
        (c) => c.id !== picked.id && ageGroup(c.name) === ageGroup(picked.name),
      )
    : undefined;

  const addEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newEvent.name.trim();
    if (!picked || !name) return;
    const targets = [picked, ...(twin && newEvent.both ? [twin] : [])];
    const clash = targets.find((c) =>
      events.some(
        (ev) =>
          ev.category_id === c.id &&
          ev.name.toLowerCase() === name.toLowerCase(),
      ),
    );
    if (clash)
      return toast.error(`${clash.name} already has an event called ${name}.`);
    const max = Number(newEvent.max) > 0 ? Number(newEvent.max) : null;
    const { error } = await supabase()
      .from("events")
      .insert(
        targets.map((c) => ({
          category_id: c.id,
          name,
          kind: newEvent.kind,
          max_per_school: max,
          sort_order:
            Math.max(
              0,
              ...events
                .filter((ev) => ev.category_id === c.id)
                .map((ev) => ev.sort_order),
            ) + 1,
        })),
      );
    if (error) return toast.error(error);
    toast.ok(`${name} added to ${targets.map((c) => c.name).join(" and ")}.`);
    setNewEvent({ ...newEvent, name: "", max: "" });
    setEventCat(String(picked.id));
    await reload();
  };

  return (
    <>
      <PageHeader
        title="Meet Setup"
        description="Everything here can be changed at any time. Changes apply to all users immediately."
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {(
          [
            ["meet", "Meet & certificates"],
            ["schools", `Schools (${schools.length})`],
            ["classes", `Classes (${classes.length})`],
            ["categories", `Categories (${categories.length})`],
            ["events", `Events (${events.length})`],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cx(
              "rounded-full px-4 py-2 text-sm font-semibold",
              tab === t ? "bg-ink text-white" : "border border-line bg-white",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "meet" && (
        <Card>
          <div className="mb-5 flex flex-wrap items-center gap-4 border-b border-line pb-5">
            {/* eslint-disable-next-line @next/next/no-img-element -- meet logos come from storage */}
            <img
              src={logoUrl(form.logo_path)}
              alt="Meet logo"
              className="h-20 w-20 shrink-0 rounded-full border border-line bg-white object-contain p-0.5"
            />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">Meet logo</div>
              <p className="text-sm text-muted">
                Shown in the menu, on the public page and on the QR poster.
                PNG, JPG or WebP, under 1 MB. A square image looks best.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <label
                  className={cx(
                    "inline-flex cursor-pointer items-center rounded-md border border-line bg-white px-3.5 py-2 text-sm font-semibold hover:border-ink/40",
                    logoBusy && "pointer-events-none opacity-50",
                  )}
                >
                  {logoBusy ? "Uploading…" : "Upload logo"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      void uploadLogo(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
                {form.logo_path && (
                  <Button variant="ghost" onClick={clearLogo}>
                    Use default
                  </Button>
                )}
              </div>
            </div>
            <div className="text-sm sm:text-right">
              <div className="text-xs uppercase tracking-wide text-muted">
                Public page
              </div>
              <a
                href={`/live?m=${form.slug}`}
                target="_blank"
                className="font-semibold text-brand underline-offset-2 hover:underline"
              >
                /live?m={form.slug} ↗
              </a>
              <div className="mt-2 text-xs uppercase tracking-wide text-muted">
                Staff login
              </div>
              <a
                href={`/login?m=${form.slug}`}
                target="_blank"
                className="font-semibold text-brand underline-offset-2 hover:underline"
              >
                /login?m={form.slug} ↗
              </a>
            </div>
          </div>
          <form onSubmit={saveSettings} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Meet name (shown on certificates and reports)">
                <input
                  className={inputCls}
                  value={form.meet_name}
                  onChange={(e) => set("meet_name", e.target.value)}
                  required
                />
              </Field>
              <Field label="Organised by">
                <input
                  className={inputCls}
                  value={form.organiser}
                  onChange={(e) => set("organiser", e.target.value)}
                />
              </Field>
              <Field label="Venue">
                <input
                  className={inputCls}
                  value={form.venue}
                  onChange={(e) => set("venue", e.target.value)}
                />
              </Field>
              <Field label="Meet date (printed on certificates)">
                <input
                  type="date"
                  className={inputCls}
                  value={form.meet_date ?? ""}
                  onChange={(e) => set("meet_date", e.target.value || null)}
                />
              </Field>
              <Field label="Signatory 1 (Meet Director / PE HOD)">
                <input
                  className={inputCls}
                  value={form.director_name}
                  onChange={(e) => set("director_name", e.target.value)}
                />
              </Field>
              <Field label="Signatory 2 (Principal)">
                <input
                  className={inputCls}
                  value={form.principal_name}
                  onChange={(e) => set("principal_name", e.target.value)}
                />
              </Field>
            </div>
            <div>
              <h3 className="mb-2 font-semibold">Points</h3>
              {(
                [
                  [
                    "Individual events",
                    ["points_first", "points_second", "points_third"],
                  ],
                  [
                    "Relays",
                    [
                      "relay_points_first",
                      "relay_points_second",
                      "relay_points_third",
                    ],
                  ],
                ] as const
              ).map(([group, keys]) => (
                <div key={group} className="mb-3">
                  <div className="mb-1 text-sm text-muted">{group}</div>
                  <div className="grid grid-cols-3 gap-3 sm:max-w-md">
                    {keys.map((k, i) => (
                      <Field key={k} label={["1st", "2nd", "3rd"][i]}>
                        <input
                          type="number"
                          min={0}
                          className={inputCls}
                          value={form[k]}
                          onChange={(e) => set(k, Number(e.target.value))}
                        />
                      </Field>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.public_results}
                onChange={(e) => set("public_results", e.target.checked)}
              />
              Show results and points on the public results page (/live) —
              names, schools and positions only.
            </label>
            <Button type="submit" variant="success">
              Save settings
            </Button>
          </form>
        </Card>
      )}

      {tab === "schools" && (
        <Card>
          <form
            className="mb-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (newSchool.trim())
                void insert("schools", {
                  name: newSchool.trim().toUpperCase(),
                }).then(() => setNewSchool(""));
            }}
          >
            <input
              className={inputCls}
              placeholder="New school name"
              value={newSchool}
              onChange={(e) => setNewSchool(e.target.value)}
            />
            <Button type="submit" variant="success">
              Add
            </Button>
          </form>
          <Table
            head={[
              "School name",
              "Short code (optional, accepted in Excel import)",
              "",
            ]}
          >
            {schools.map((s) => (
              <tr key={s.id}>
                <Td>
                  <Cell
                    value={s.name}
                    onSave={(v) => update("schools", s.id, { name: v.trim() })}
                  />
                </Td>
                <Td className="w-56">
                  <Cell
                    value={s.short_code}
                    onSave={(v) =>
                      update("schools", s.id, { short_code: v.trim() || null })
                    }
                  />
                </Td>
                <Td className="w-20">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-600"
                    onClick={() => remove("schools", s.id, s.name)}
                  >
                    Delete
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {tab === "classes" && (
        <Card>
          <p className="mb-3 text-sm text-muted">
            The classes students can be registered in. Add several at once
            separated by commas, e.g. <b>Std 8 A, Std 8 B, Std 9 A</b>.
          </p>
          <form className="mb-3 flex gap-2" onSubmit={addClass}>
            <input
              className={inputCls}
              placeholder="New class, e.g. Std 8 A"
              value={newClass}
              onChange={(e) => setNewClass(e.target.value)}
            />
            <Button type="submit" variant="success">
              Add
            </Button>
          </form>
          {!classes.length ? (
            <Empty>No classes yet.</Empty>
          ) : (
            <Table head={["Class", "Order", ""]}>
              {classes.map((c) => (
                <tr key={c.id}>
                  <Td>
                    <Cell
                      value={c.name}
                      onSave={(v) =>
                        v.trim() && update("classes", c.id, { name: v.trim() })
                      }
                    />
                  </Td>
                  <Td className="w-24">
                    <Cell
                      type="number"
                      value={c.sort_order}
                      onSave={(v) =>
                        update("classes", c.id, { sort_order: Number(v) || 0 })
                      }
                    />
                  </Td>
                  <Td className="w-20">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600"
                      onClick={() =>
                        remove(
                          "classes",
                          c.id,
                          `${c.name} (students keep the class written on them)`,
                        )
                      }
                    >
                      Delete
                    </Button>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {tab === "categories" && (
        <Card>
          <p className="mb-3 text-sm text-muted">
            An athlete is eligible if born on or after <b>Born from</b> (and on
            or before <b>Born to</b>, if set). Registration picks the youngest
            eligible category automatically.
          </p>
          <Table
            head={[
              "Name",
              "Gender",
              "Born from",
              "Born to (optional)",
              "Order",
              "Counts for overall points",
              "",
            ]}
          >
            {categories.map((c) => (
              <tr key={c.id}>
                <Td>
                  <Cell
                    value={c.name}
                    onSave={(v) =>
                      update("categories", c.id, { name: v.trim() })
                    }
                  />
                </Td>
                <Td className="w-28">
                  <select
                    className={cx(inputCls, "py-1.5")}
                    value={c.gender}
                    onChange={(e) =>
                      update("categories", c.id, { gender: e.target.value })
                    }
                  >
                    <option>Girls</option>
                    <option>Boys</option>
                  </select>
                </Td>
                <Td className="w-44">
                  <Cell
                    type="date"
                    value={c.dob_from}
                    onSave={(v) =>
                      v && update("categories", c.id, { dob_from: v })
                    }
                  />
                </Td>
                <Td className="w-44">
                  <Cell
                    type="date"
                    value={c.dob_to}
                    onSave={(v) =>
                      update("categories", c.id, { dob_to: v || null })
                    }
                  />
                </Td>
                <Td className="w-20">
                  <Cell
                    type="number"
                    value={c.sort_order}
                    onSave={(v) =>
                      update("categories", c.id, { sort_order: Number(v) || 0 })
                    }
                  />
                </Td>
                <Td className="w-28 text-center">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={c.counts_for_points}
                    title="Untick to leave this category out of the school championship points"
                    onChange={(e) =>
                      update("categories", c.id, {
                        counts_for_points: e.target.checked,
                      })
                    }
                  />
                </Td>
                <Td className="w-20">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-600"
                    onClick={() =>
                      remove("categories", c.id, `${c.name} and all its events`)
                    }
                  >
                    Delete
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
          <Button
            variant="success"
            className="mt-3"
            onClick={() =>
              insert("categories", {
                name: `NEW CATEGORY ${categories.length + 1}`,
                gender: "Girls",
                dob_from: `${new Date().getFullYear() - 10}-01-01`,
                sort_order: (categories.at(-1)?.sort_order ?? 0) + 10,
              })
            }
          >
            + Add category
          </Button>
        </Card>
      )}

      {tab === "events" && (
        <Card>
          <form
            onSubmit={addEvent}
            className="mb-5 rounded-md border border-line bg-paper p-4"
          >
            <h3 className="mb-3 text-lg font-bold uppercase">Add an event</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Category">
                <select
                  className={inputCls}
                  value={newEvent.category}
                  onChange={(e) =>
                    setNewEvent({ ...newEvent, category: e.target.value })
                  }
                  required
                >
                  <option value="">Choose…</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Event name">
                <input
                  className={inputCls}
                  value={newEvent.name}
                  onChange={(e) =>
                    setNewEvent({ ...newEvent, name: e.target.value })
                  }
                  placeholder="e.g. 400 M, High Jump"
                  required
                />
              </Field>
              <Field label="Type">
                <select
                  className={inputCls}
                  value={newEvent.kind}
                  onChange={(e) =>
                    setNewEvent({ ...newEvent, kind: e.target.value })
                  }
                >
                  <option value="track">Track (timed)</option>
                  <option value="field">Field (distance)</option>
                  <option value="relay">Relay</option>
                </select>
              </Field>
              <Field label="Max per school">
                <input
                  type="number"
                  min={1}
                  className={inputCls}
                  value={newEvent.max}
                  onChange={(e) =>
                    setNewEvent({ ...newEvent, max: e.target.value })
                  }
                  placeholder="No limit"
                />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              {twin && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={newEvent.both}
                    onChange={(e) =>
                      setNewEvent({ ...newEvent, both: e.target.checked })
                    }
                  />
                  Also add it to {twin.name}
                </label>
              )}
              <Button type="submit" variant="success" className="ml-auto">
                + Add event
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted">
              To run it on meet day, add it to the order of events on the
              Schedule page too.
            </p>
          </form>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">Show</span>
            <select
              className={cx(inputCls, "max-w-xs")}
              value={eventCat}
              onChange={(e) => setEventCat(e.target.value)}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <Table
            head={["Category", "Event", "Type", "Max per school", "Order", ""]}
          >
            {shownEvents.map((ev) => (
              <tr key={ev.id}>
                <Td className="text-xs">
                  {categoryById.get(ev.category_id)?.name}
                </Td>
                <Td>
                  <Cell
                    value={ev.name}
                    onSave={(v) => update("events", ev.id, { name: v.trim() })}
                  />
                </Td>
                <Td className="w-32">
                  <select
                    className={cx(inputCls, "py-1.5")}
                    value={ev.kind}
                    onChange={(e) =>
                      update("events", ev.id, { kind: e.target.value })
                    }
                  >
                    <option value="track">Track</option>
                    <option value="field">Field</option>
                    <option value="relay">Relay</option>
                  </select>
                </Td>
                <Td className="w-32">
                  <Cell
                    type="number"
                    value={ev.max_per_school}
                    placeholder="No limit"
                    onSave={(v) =>
                      update("events", ev.id, {
                        max_per_school: Number(v) > 0 ? Number(v) : null,
                      })
                    }
                  />
                </Td>
                <Td className="w-20">
                  <Cell
                    type="number"
                    value={ev.sort_order}
                    onSave={(v) =>
                      update("events", ev.id, { sort_order: Number(v) || 0 })
                    }
                  />
                </Td>
                <Td className="w-20">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-600"
                    onClick={() =>
                      remove(
                        "events",
                        ev.id,
                        `${ev.name} (entries and results too)`,
                      )
                    }
                  >
                    Delete
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
