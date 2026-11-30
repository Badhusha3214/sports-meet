"use server";

import { createClient } from "@supabase/supabase-js";
import { getProfile, serverSupabase } from "@/lib/supabase/server";

type ActionResult = { error?: string };

function adminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function asSuperadmin(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  const me = await getProfile();
  if (!me?.superadmin) return { error: "Only the superadmin can do this." };
  try {
    return await fn();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

interface AdminInput {
  adminName: string;
  adminEmail: string;
  adminPassword: string;
}

/** Creates a login that is the admin of the given meet. */
async function makeAdmin(meetId: number, a: AdminInput): Promise<ActionResult> {
  if (a.adminPassword.length < 8) return { error: "The admin's password must be at least 8 characters." };
  const sb = adminClient();
  const { data, error } = await sb.auth.admin.createUser({
    email: a.adminEmail.trim(),
    password: a.adminPassword,
    email_confirm: true,
    user_metadata: { full_name: a.adminName.trim() },
  });
  if (error) return { error: error.message };
  const res = await sb.from("profiles").update({ role: "admin", meet_id: meetId, full_name: a.adminName.trim() }).eq("id", data.user.id);
  if (res.error) {
    await sb.auth.admin.deleteUser(data.user.id);
    return { error: res.error.message };
  }
  return {};
}

/** New meet with its first admin. With `copyFrom`, it starts with that meet's categories, events, classes and points. */
export async function createMeet(input: AdminInput & { name: string; slug: string; copyFrom: number | null }): Promise<ActionResult> {
  return asSuperadmin(async () => {
    if (input.adminPassword.length < 8) return { error: "The admin's password must be at least 8 characters." };
    // Runs as the signed-in superadmin, so the database checks the right itself.
    const sb = await serverSupabase();
    const { data: meetId, error } = await sb.rpc("create_meet", { p_name: input.name, p_slug: input.slug, p_copy_from: input.copyFrom });
    if (error) {
      return { error: error.message.includes("settings_slug") ? "That web address is taken or not valid. Use letters, numbers and dashes." : error.message };
    }
    const made = await makeAdmin(meetId as number, input);
    if (made.error) {
      // Don't leave a meet nobody can sign in to.
      await sb.rpc("delete_meet", { p_id: meetId });
      return made;
    }
    return {};
  });
}

export async function addAdmin(meetId: number, input: AdminInput): Promise<ActionResult> {
  return asSuperadmin(() => makeAdmin(meetId, input));
}

/** Deletes the meet, everything in it, its logins and its stored photos and logo. */
export async function deleteMeet(meetId: number): Promise<ActionResult> {
  return asSuperadmin(async () => {
    const me = await getProfile();
    const admin = adminClient();
    const { data: logins } = await admin.from("profiles").select("id, role").eq("meet_id", meetId);
    for (const l of logins ?? []) {
      if (l.role === "superadmin" || l.id === me?.id) continue;
      const { error } = await admin.auth.admin.deleteUser(l.id);
      if (error) return { error: error.message };
    }
    for (const bucket of ["logos", "photos"]) {
      const { data: files } = await admin.storage.from(bucket).list(String(meetId), { limit: 1000 });
      if (files?.length) await admin.storage.from(bucket).remove(files.map((f) => `${meetId}/${f.name}`));
    }
    const sb = await serverSupabase();
    const { error } = await sb.rpc("delete_meet", { p_id: meetId });
    return error ? { error: error.message } : {};
  });
}
