// Multi-meet isolation test. LOCAL Supabase only: creates a throwaway meet "iso-test", checks that
// meets can't see or change each other, then deletes it.
// Needs in .env.local: LOCAL_ADMIN_*, LOCAL_SUPERADMIN_*, LOCAL_MEET2_ADMIN_* (test accounts).
// Run (bash): set -a && . ./.env.local && set +a && node scripts/test-multi-meet.mjs
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("This test only runs against the local database.");
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) fails++;
};
const login = async (email, password) => {
  const c = createClient(url, anon, opts);
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed for ${email}: ${error.message}`);
  return c;
};
const count = async (c, t) => (await c.from(t).select("*", { count: "exact", head: true })).count;

const sup = await login(process.env.LOCAL_SUPERADMIN_EMAIL, process.env.LOCAL_SUPERADMIN_PASSWORD);
const admin1 = await login(process.env.LOCAL_ADMIN_EMAIL, process.env.LOCAL_ADMIN_PASSWORD);
const email2 = process.env.LOCAL_MEET2_ADMIN_EMAIL;

// Clean up an earlier run.
const old = (await sup.rpc("superadmin_meets")).data?.find((m) => m.slug === "iso-test");
if (old) {
  const { data: l } = await service.from("profiles").select("id").eq("meet_id", old.id).neq("role", "superadmin");
  for (const p of l ?? []) await service.auth.admin.deleteUser(p.id);
  await sup.rpc("delete_meet", { p_id: old.id });
}
const stale = (await service.auth.admin.listUsers({ perPage: 1000 })).data.users.find((x) => x.email === email2);
if (stale) await service.auth.admin.deleteUser(stale.id);

// Only the superadmin can use the superadmin functions.
check(!!(await admin1.rpc("create_meet", { p_name: "Hack", p_slug: "hack" })).error, "meet admin cannot create a meet");
const list1 = await admin1.rpc("superadmin_meets");
check(!!list1.error || !(list1.data ?? []).length, "meet admin cannot list all meets");

// Superadmin creates meet 2 with meet 1's setup.
const meet1 = (await admin1.from("settings").select("id").single()).data.id;
const { data: m2, error: ce } = await sup.rpc("create_meet", { p_name: "Iso Test Meet", p_slug: "iso-test", p_copy_from: meet1 });
check(!ce && typeof m2 === "number", `create_meet → #${m2} ${ce?.message ?? ""}`);
check(!!(await sup.rpc("create_meet", { p_name: "Dup", p_slug: "iso-test" })).error, "duplicate web address rejected");

// Its admin, made the same way as the superadmin page does.
const { data: u, error: ue } = await service.auth.admin.createUser({ email: email2, password: process.env.LOCAL_MEET2_ADMIN_PASSWORD, email_confirm: true });
if (ue) throw ue;
await service.from("profiles").update({ role: "admin", meet_id: m2, full_name: "Meet2 Admin" }).eq("id", u.user.id);
const admin2 = await login(email2, process.env.LOCAL_MEET2_ADMIN_PASSWORD);

// Reads are limited to the own meet.
const [c1, c2] = [await count(admin1, "categories"), await count(admin2, "categories")];
check(c1 > 0 && c2 === c1, `categories copied (meet1 ${c1}, meet2 ${c2})`);
check((await count(admin2, "events")) === (await count(admin1, "events")), "events copied");
for (const t of ["athletes", "schools", "results", "schedule", "entries", "marks"]) check((await count(admin2, t)) === 0, `meet2 sees 0 ${t}`);
check((await admin2.from("settings").select("id")).data.length === 1, "meet2 sees only its own settings row");
const profs2 = (await admin2.from("profiles").select("meet_id, role")).data ?? [];
check(profs2.every((p) => p.meet_id === m2 && p.role !== "superadmin"), `meet2 admin sees only its meet's logins (${profs2.length})`);
check(((await admin1.from("categories").select("meet_id")).data ?? []).every((r) => r.meet_id === meet1), "meet1 admin sees only meet1 categories");

// Writes land in the own meet; anything pointing at another meet is refused.
const s2 = await admin2.from("schools").insert({ name: "ISO SCHOOL" }).select("id, meet_id").single();
check(!s2.error && s2.data.meet_id === m2, `new school lands in meet2 ${s2.error?.message ?? ""}`);
check(!!(await admin2.from("schools").insert({ name: "SNEAKY", meet_id: meet1 })).error, "meet2 admin cannot insert into meet1");
const cat1 = (await admin1.from("categories").select("id").limit(1).single()).data.id;
const cross = await admin2.from("athletes").insert({ name: "X", school_id: s2.data.id, dob: "2014-01-01", gender: "Girls", category_id: cat1 });
check(!!cross.error, "athlete using another meet's category refused");
const upd = await admin2.from("settings").update({ meet_name: "pwned" }).eq("id", meet1).select();
check(!upd.data?.length, "meet2 admin cannot rename meet1");
check(!!(await admin2.from("settings").update({ slug: "renamed" }).eq("id", m2)).error, "meet admin cannot change its web address");
await admin2.from("profiles").update({ role: "superadmin" }).eq("id", u.user.id);
check((await service.from("profiles").select("role").eq("id", u.user.id).single()).data.role === "admin", "admin cannot make itself superadmin");
await admin2.from("profiles").update({ meet_id: meet1 }).eq("id", u.user.id);
check((await service.from("profiles").select("meet_id").eq("id", u.user.id).single()).data.meet_id === m2, "admin cannot move itself to another meet");
check(!!(await admin2.rpc("open_meet", { p_id: meet1 })).error, "admin cannot open another meet");

// Storage: only the own meet's folder.
const img = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
check(!(await admin2.storage.from("logos").upload(`${m2}/t.png`, img)).error, "meet2 admin uploads a logo to its folder");
check(!!(await admin2.storage.from("logos").upload(`${meet1}/t.png`, img)).error, "meet2 admin cannot upload into meet1 logos");
check(!!(await admin2.storage.from("photos").upload(`${meet1}/t.jpg`, img)).error, "meet2 admin cannot upload into meet1 photos");
await service.storage.from("logos").remove([`${m2}/t.png`]);

// Public pages.
const pub = createClient(url, anon, opts);
check((await pub.rpc("public_meet_info", { p_slug: "iso-test" })).data?.[0]?.id === m2, "/live?m=iso-test finds meet2");
check((await pub.rpc("public_meet_info")).data?.[0]?.id === meet1, "plain /live still shows meet1");
check(((await pub.rpc("public_schedule", { p_meet: m2 })).data ?? []).length === 0, "meet2 public schedule is empty");
check(((await pub.rpc("public_schedule", { p_meet: meet1 })).data ?? []).length > 0, "meet1 public schedule has rows");
const pts2 = (await pub.rpc("school_points", { p_meet: m2 })).data ?? [];
check(pts2.every((r) => r.school === "ISO SCHOOL"), `meet2 points list only meet2 schools (${pts2.length})`);

// Superadmin steps into meet 2 and back.
await sup.rpc("open_meet", { p_id: m2 });
check((await count(sup, "schools")) === 1, "superadmin inside meet2 sees its 1 school");
await sup.rpc("open_meet", { p_id: meet1 });
check((await count(sup, "schools")) > 1, "superadmin back in meet1");

// Delete meet 2.
await service.auth.admin.deleteUser(u.user.id);
const del = await sup.rpc("delete_meet", { p_id: m2 });
check(!del.error, `delete_meet ${del.error?.message ?? ""}`);
check(((await service.from("schools").select("id").eq("meet_id", m2)).data ?? []).length === 0, "meet2 data gone");
check((await count(admin1, "athletes")) > 0, "meet1 untouched");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
