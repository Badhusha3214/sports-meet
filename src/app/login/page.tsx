"use client";

import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { fmtDate } from "@/lib/util";

interface MeetInfo {
  meet_name: string;
  venue: string;
  meet_date: string | null;
}

const fieldCls =
  "w-full rounded-xl border border-slate-300 bg-white py-3 pl-11 pr-3 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState(
    params.get("e") === "noprofile" ? "Your account has no access to this meet. Ask the admin." : "",
  );
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) return setError(error.message === "Invalid login credentials" ? "Wrong email or password." : error.message);
    router.replace("/");
    router.refresh();
  };

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-5">
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900">Welcome back 👋</h2>
        <p className="mt-1 text-sm text-slate-500">Officials sign in to manage entries, heats and results.</p>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-slate-700">Email</span>
        <span className="relative block">
          <span aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">
            ✉
          </span>
          <input
            type="email"
            autoComplete="username"
            placeholder="you@example.com"
            className={fieldCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
        </span>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-slate-700">Password</span>
        <span className="relative block">
          <span aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">
            🔒
          </span>
          <input
            type={show ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            className={`${fieldCls} pr-16`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button
            type="button"
            onClick={() => setShow(!show)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
            aria-label={show ? "Hide password" : "Show password"}
          >
            {show ? "Hide" : "Show"}
          </button>
        </span>
      </label>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-xl bg-gradient-to-r from-[#123b68] to-[#1769aa] py-3.5 text-base font-bold text-white shadow-lg shadow-blue-900/20 transition hover:brightness-110 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:opacity-60"
      >
        {busy ? "Signing in…" : "Sign in →"}
      </button>

      <div className="grid grid-cols-2 gap-2 pt-1 text-sm">
        <a
          href="/live"
          className="rounded-xl border border-slate-200 px-3 py-2.5 text-center font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50"
        >
          📺 Live results
        </a>
        <a
          href="/verify"
          className="rounded-xl border border-slate-200 px-3 py-2.5 text-center font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50"
        >
          📜 Verify certificate
        </a>
      </div>
    </form>
  );
}

export default function LoginPage() {
  const [info, setInfo] = useState<MeetInfo | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase().rpc("public_meet_info");
      setInfo(((data as MeetInfo[] | null) ?? [])[0] ?? null);
    };
    void load();
  }, []);

  const details = [info?.venue, fmtDate(info?.meet_date)].filter(Boolean).join(" • ");

  return (
    <div className="min-h-screen bg-slate-100 lg:grid lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#0b2442] via-[#123b68] to-[#1769aa] px-6 pb-10 pt-8 text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        {/* running-track lanes */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.08]"
          style={{ backgroundImage: "repeating-linear-gradient(-14deg, #fff 0 2px, transparent 2px 54px)" }}
        />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-24 h-80 w-80 rounded-full bg-amber-400/20 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 h-72 w-72 rounded-full bg-sky-400/20 blur-3xl" />

        <div className="relative flex items-center justify-center gap-4 lg:justify-start">
          <Image
            src="/logo-velocia.png"
            alt="Velocia 2026 Inter School Sports"
            width={128}
            height={128}
            priority
            className="h-20 w-20 rounded-full bg-white p-1 shadow-xl ring-4 ring-white/20 lg:h-28 lg:w-28"
          />
          <Image
            src="/logo-agency.png"
            alt="Corporate Educational Agency, Thiruvalla"
            width={128}
            height={128}
            priority
            className="h-20 w-20 rounded-full bg-white p-1 shadow-xl ring-4 ring-white/20 lg:h-28 lg:w-28"
          />
        </div>

        <div className="relative mt-6 text-center lg:mt-0 lg:text-left">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-300">Archdiocese of Thiruvalla</p>
          <h1 className="mt-2 text-3xl font-extrabold leading-tight sm:text-4xl lg:text-5xl">
            {info?.meet_name || "VELOCIA 26"}
          </h1>
          {details && <p className="mt-2 text-blue-100 lg:text-lg">{details}</p>}
          <p className="mx-auto mt-4 hidden max-w-md text-blue-100/90 lg:mx-0 lg:block">
            Faster. Higher. Stronger — together. Entries, heats, results and certificates for every school, live on the day.
          </p>
        </div>

        <div className="relative mt-8 hidden gap-3 lg:flex">
          {[
            ["⏱", "Heats & timing"],
            ["🏅", "Instant results"],
            ["📜", "Certificates"],
          ].map(([icon, label]) => (
            <span key={label} className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold backdrop-blur">
              <span aria-hidden className="mr-1.5">
                {icon}
              </span>
              {label}
            </span>
          ))}
        </div>
      </section>

      {/* Sign-in panel */}
      <section className="relative -mt-6 flex justify-center px-4 pb-10 lg:mt-0 lg:items-center lg:p-12">
        <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl shadow-slate-900/10 sm:p-8 lg:shadow-xl">
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
      </section>
    </div>
  );
}
