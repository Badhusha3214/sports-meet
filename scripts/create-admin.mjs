// Creates (or promotes) an admin account. Add --super for the superadmin, who creates meets and their admins.
// Usage: npm run create-admin -- <email> <password> "<Full Name>" [--super]
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const superadmin = args.includes("--super");
const [email, password, fullName = ""] = args.filter((a) => a !== "--super");
if (!email || !password) {
  console.error('Usage: npm run create-admin -- <email> <password> "<Full Name>" [--super]');
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (see .env.local).");
  process.exit(1);
}

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

let userId;
const created = await sb.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { full_name: fullName },
});
if (created.error) {
  // Already exists: find the user and promote them instead.
  const { data, error } = await sb.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const existing = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (!existing) {
    console.error(created.error.message);
    process.exit(1);
  }
  userId = existing.id;
} else {
  userId = created.data.user.id;
}

// A login needs a meet; keep the one it has, otherwise use the first meet.
const { data: prof } = await sb.from("profiles").select("meet_id").eq("id", userId).maybeSingle();
const { data: first } = await sb.from("settings").select("id").order("id").limit(1).maybeSingle();
const meetId = prof?.meet_id ?? first?.id ?? null;

const role = superadmin ? "superadmin" : "admin";
const { error } = await sb.from("profiles").update({ role, full_name: fullName, meet_id: meetId }).eq("id", userId);
if (error) throw error;
console.log(`✓ ${email} is ${superadmin ? "the superadmin (manages all meets)" : `an admin of meet #${meetId}`}.`);
