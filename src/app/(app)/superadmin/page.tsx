"use client";

import { useState } from "react";
import { useLive, useMeet } from "@/components/meet-context";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, Empty, Field, inputCls, Loading, Modal, PageHeader } from "@/components/ui";
import { logoUrl } from "@/lib/logo";
import { supabase } from "@/lib/supabase/client";
import type { MeetSummary } from "@/lib/types";
import { addAdmin, createMeet, deleteMeet } from "./actions";

/** "St. Mary's Sports Day 2026" → "st-marys-sports-day-2026" (the meet's /live?m=… address). */
const toSlug = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40);

const tidySlug = (s: string) => s.replace(/-+$/g, "");

/** 12 characters from a readable set (no 0/O, 1/l), for the admin to change later. */
const newPassword = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
};

const blankMeet = { name: "", slug: "", slugTouched: false, copyFrom: "", adminName: "", adminEmail: "", adminPassword: "" };
const blankAdmin = { adminName: "", adminEmail: "", adminPassword: "" };

/** Superadmin: every meet, a new meet with its admin, and switching into a meet to help out. */
export default function SuperadminPage() {
  const { isSuperadmin, profile } = useMeet();
  const toast = useToast();
  const { data: meets, loading, refresh } = useLive(
    async () => ((await supabase().rpc("superadmin_meets")).data as MeetSummary[]) ?? [],
    [] as MeetSummary[],
    ["settings"],
  );
  const [form, setForm] = useState({ ...blankMeet });
  const [busy, setBusy] = useState(false);
  const [adminFor, setAdminFor] = useState<MeetSummary | null>(null);
  const [adminForm, setAdminForm] = useState({ ...blankAdmin });
  const [deleting, setDeleting] = useState<MeetSummary | null>(null);
  const [confirmText, setConfirmText] = useState("");
  // The new login, shown once so the superadmin can hand it over; the form itself is cleared.
  const [handover, setHandover] = useState<{ meet: string; email: string; password: string } | null>(null);

  if (!isSuperadmin) return <Empty>Only the superadmin can see all meets.</Empty>;
  if (loading) return <Loading />;

  const origin = typeof window === "undefined" ? "" : window.location.origin;

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await createMeet({
      name: form.name.trim(),
      slug: tidySlug(form.slug),
      copyFrom: form.copyFrom ? Number(form.copyFrom) : null,
      adminName: form.adminName,
      adminEmail: form.adminEmail,
      adminPassword: form.adminPassword,
    });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.ok(`${form.name} created.`);
    setHandover({ meet: form.name.trim(), email: form.adminEmail.trim(), password: form.adminPassword });
    setForm({ ...blankMeet });
    void refresh();
  };

  const open = async (m: MeetSummary) => {
    const { error } = await supabase().rpc("open_meet", { p_id: m.id });
    if (error) return toast.error(error);
    toast.ok(`Opened ${m.meet_name}.`);
    // The layout reads the open meet on the server, so reload into that meet's dashboard.
    window.location.assign("/");
  };

  const saveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminFor) return;
    setBusy(true);
    const res = await addAdmin(adminFor.id, adminForm);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.ok(`${adminForm.adminEmail} is now an admin of ${adminFor.meet_name}.`);
    setHandover({ meet: adminFor.meet_name, email: adminForm.adminEmail.trim(), password: adminForm.adminPassword });
    setAdminFor(null);
    void refresh();
  };

  const remove = async () => {
    if (!deleting || confirmText.trim() !== deleting.slug) return;
    setBusy(true);
    const res = await deleteMeet(deleting.id);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.ok(`${deleting.meet_name} deleted.`);
    const wasOpen = deleting.id === profile.meet_id;
    setDeleting(null);
    if (wasOpen) window.location.assign("/superadmin");
    else void refresh();
  };

  return (
    <>
      <PageHeader
        title="All meets"
        description="Each meet has its own admin, name, logo, events, athletes, live page and QR code. Admins only ever see their own meet."
      />

      <div className="grid gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
        <Card className="self-start">
          <h2 className="mb-3 text-lg font-bold uppercase">New meet</h2>
          <form onSubmit={create} className="space-y-3">
            <Field label="Meet name">
              <input
                className={inputCls}
                value={form.name}
                onChange={(e) =>
                  setForm({ ...form, name: e.target.value, slug: form.slugTouched ? form.slug : tidySlug(toSlug(e.target.value)) })
                }
                placeholder="e.g. St. Mary's Sports Day 2026"
                required
              />
            </Field>
            <Field label="Web address" hint={form.slug ? `Live page: ${origin}/live?m=${tidySlug(form.slug)}` : "Letters, numbers and dashes."}>
              <input
                className={inputCls}
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: toSlug(e.target.value), slugTouched: true })}
                placeholder="st-marys-2026"
                required
                minLength={2}
              />
            </Field>
            <Field label="Start with" hint="Copies categories, events, classes and points. Schools and athletes are never copied.">
              <select className={inputCls} value={form.copyFrom} onChange={(e) => setForm({ ...form, copyFrom: e.target.value })}>
                <option value="">An empty meet</option>
                {meets.map((m) => (
                  <option key={m.id} value={m.id}>
                    The setup of {m.meet_name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="border-t border-line pt-3">
              <div className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Its admin</div>
              <div className="space-y-3">
                <Field label="Name">
                  <input className={inputCls} value={form.adminName} onChange={(e) => setForm({ ...form, adminName: e.target.value })} required />
                </Field>
                <Field label="Email (used to sign in)">
                  <input
                    type="email"
                    className={inputCls}
                    value={form.adminEmail}
                    onChange={(e) => setForm({ ...form, adminEmail: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Password" hint="At least 8 characters. Give it to the admin in person.">
                  <div className="flex gap-2">
                    <input
                      className={inputCls}
                      value={form.adminPassword}
                      onChange={(e) => setForm({ ...form, adminPassword: e.target.value })}
                      required
                      minLength={8}
                      autoComplete="new-password"
                    />
                    <Button variant="outline" onClick={() => setForm({ ...form, adminPassword: newPassword() })}>
                      Generate
                    </Button>
                  </div>
                </Field>
              </div>
            </div>
            <Button type="submit" variant="success" className="w-full" disabled={busy}>
              {busy && !adminFor && !deleting ? "Creating…" : "Create meet and admin"}
            </Button>
          </form>
        </Card>

        <div className="space-y-3">
          {handover && (
            <Card className="border-emerald-600 bg-emerald-50">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="text-sm">
                  <div className="font-semibold">Sign-in for {handover.meet}</div>
                  <div className="mt-1">
                    Email: <b className="select-all">{handover.email}</b>
                  </div>
                  <div>
                    Password: <b className="select-all font-mono">{handover.password}</b>
                  </div>
                  <p className="mt-1 text-xs text-muted">Note it down and give it to the admin in person. It isn&apos;t shown again.</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setHandover(null)}>
                  Done
                </Button>
              </div>
            </Card>
          )}
          {!meets.length ? (
            <Empty>No meets yet.</Empty>
          ) : (
            meets.map((m) => {
              const current = m.id === profile.meet_id;
              return (
                <Card key={m.id} className={current ? "border-l-4 border-l-accent" : undefined}>
                  <div className="flex flex-wrap items-start gap-4">
                    {/* eslint-disable-next-line @next/next/no-img-element -- meet logos come from storage */}
                    <img src={logoUrl(m.logo_path)} alt="" className="h-14 w-14 shrink-0 rounded-full border border-line bg-white object-contain p-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xl font-bold uppercase leading-tight">{m.meet_name}</h3>
                        {current && <Badge tone="amber">Open now</Badge>}
                      </div>
                      <a href={`/live?m=${m.slug}`} target="_blank" className="text-sm text-brand underline-offset-2 hover:underline">
                        /live?m={m.slug} ↗
                      </a>
                      <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                        <div>
                          <dt className="text-xs uppercase tracking-wide text-muted">Admins</dt>
                          <dd className="break-words">{m.admins || <span className="text-red-700">None</span>}</dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-wide text-muted">Athletes</dt>
                          <dd className="font-semibold">{m.athletes}</dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-wide text-muted">Events</dt>
                          <dd className="font-semibold">{m.events}</dd>
                        </div>
                      </dl>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={current} onClick={() => open(m)}>
                        {current ? "Opened" : "Open"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAdminForm({ ...blankAdmin });
                          setAdminFor(m);
                        }}
                      >
                        Add admin
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-700"
                        onClick={() => {
                          setConfirmText("");
                          setDeleting(m);
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      </div>

      <Modal open={!!adminFor} title={`Add admin · ${adminFor?.meet_name ?? ""}`} onClose={() => !busy && setAdminFor(null)}>
        <form onSubmit={saveAdmin} className="space-y-3">
          <Field label="Name">
            <input className={inputCls} value={adminForm.adminName} onChange={(e) => setAdminForm({ ...adminForm, adminName: e.target.value })} required />
          </Field>
          <Field label="Email (used to sign in)">
            <input
              type="email"
              className={inputCls}
              value={adminForm.adminEmail}
              onChange={(e) => setAdminForm({ ...adminForm, adminEmail: e.target.value })}
              required
            />
          </Field>
          <Field label="Password" hint="At least 8 characters.">
            <div className="flex gap-2">
              <input
                className={inputCls}
                value={adminForm.adminPassword}
                onChange={(e) => setAdminForm({ ...adminForm, adminPassword: e.target.value })}
                required
                minLength={8}
                autoComplete="new-password"
              />
              <Button variant="outline" onClick={() => setAdminForm({ ...adminForm, adminPassword: newPassword() })}>
                Generate
              </Button>
            </div>
          </Field>
          <div className="flex gap-2 border-t border-line pt-4">
            <Button type="submit" variant="success" disabled={busy}>
              {busy ? "Adding…" : "Add admin"}
            </Button>
            <Button variant="ghost" onClick={() => setAdminFor(null)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!deleting} title="Delete meet" onClose={() => !busy && setDeleting(null)}>
        {deleting && (
          <div className="space-y-4">
            <p className="text-sm">
              This permanently deletes <b>{deleting.meet_name}</b>: its {deleting.athletes} athletes, events, results, certificates, photos,
              logo and every login of that meet. It can&apos;t be undone. Download a backup from inside the meet first if you may need it.
            </p>
            <Field label={`Type ${deleting.slug} to confirm`}>
              <input className={inputCls} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
            </Field>
            <div className="flex gap-2">
              <Button variant="danger" disabled={busy || confirmText.trim() !== deleting.slug} onClick={remove}>
                {busy ? "Deleting…" : "Delete for good"}
              </Button>
              <Button variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
