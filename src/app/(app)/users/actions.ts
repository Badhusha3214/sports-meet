"use server";

import { createClient } from "@supabase/supabase-js";
import { getProfile } from "@/lib/supabase/server";
import { ROLES, type Profile, type Role } from "@/lib/types";

type ActionResult = { error?: string };

/** Service-role client. Server-only: the key never reaches the browser. */
function adminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Runs as the signed-in admin of a meet. The service-role client skips row-level security, so every action checks the meet itself. */
async function asAdmin<T>(fn: (me: Profile & { meet_id: number }) => Promise<T>): Promise<T | ActionResult> {
  const me = await getProfile();
  if (me?.role !== "admin" || !me.meet_id) return { error: "Only an admin can manage users." };
  try {
    return await fn(me as Profile & { meet_id: number });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

/** The target login must be in the admin's meet, and admins can't touch the superadmin. */
async function sameMeet(me: { meet_id: number; superadmin: boolean }, userId: string): Promise<string | null> {
  const { data } = await adminClient().from("profiles").select("meet_id, role").eq("id", userId).maybeSingle();
  if (!data) return "That login no longer exists.";
  if (data.role === "superadmin" && !me.superadmin) return "That login can't be changed here.";
  if (data.meet_id !== me.meet_id && !me.superadmin) return "That login belongs to another meet.";
  return null;
}

export async function createUser(input: { email: string; password: string; fullName: string; role: Role }): Promise<ActionResult> {
  return asAdmin(async (me) => {
    if (input.password.length < 8) return { error: "Password must be at least 8 characters." };
    if (!ROLES.some((r) => r.value === input.role)) return { error: "Pick a role." };
    const sb = adminClient();
    const { data, error } = await sb.auth.admin.createUser({
      email: input.email.trim(),
      password: input.password,
      email_confirm: true,
      user_metadata: { full_name: input.fullName.trim() },
    });
    if (error) return { error: error.message };
    const res = await sb
      .from("profiles")
      .update({ role: input.role, full_name: input.fullName.trim(), meet_id: me.meet_id })
      .eq("id", data.user.id);
    if (res.error) return { error: res.error.message };
    return {};
  });
}

export async function resetPassword(userId: string, password: string): Promise<ActionResult> {
  return asAdmin(async (me) => {
    if (password.length < 8) return { error: "Password must be at least 8 characters." };
    const denied = await sameMeet(me, userId);
    if (denied) return { error: denied };
    const { error } = await adminClient().auth.admin.updateUserById(userId, { password });
    return error ? { error: error.message } : {};
  });
}

export async function deleteUser(userId: string): Promise<ActionResult> {
  return asAdmin(async (me) => {
    if (userId === me.id) return { error: "You can't delete your own account." };
    const denied = await sameMeet(me, userId);
    if (denied) return { error: denied };
    const { error } = await adminClient().auth.admin.deleteUser(userId);
    return error ? { error: error.message } : {};
  });
}
