"use client";

import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { logoUrl } from "@/lib/logo";
import { fmtDate } from "@/lib/util";

interface MeetInfo {
  slug: string;
  meet_name: string;
  organiser: string;
  logo_path: string | null;
  venue: string;
  meet_date: string | null;
}

const fieldCls =
  "w-full rounded-md border border-line bg-white px-3.5 py-3 text-base text-ink outline-none placeholder:text-muted/60 focus:border-ink focus:ring-1 focus:ring-ink";

function LoginForm({ slug }: { slug?: string }) {
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState(
    params.get("e") === "noprofile"
      ? "Your account has no access to this meet. Ask the admin."
      : params.get("e") === "nomeet"
        ? "The meet this login belonged to has been removed."
        : "",
  );
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabase().auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (error)
      return setError(
        error.message === "Invalid login credentials"
          ? "Wrong email or password."
          : error.message,
      );
    // A full load (not router.replace + refresh) so the app starts fresh with the new login and can send
    // station logins on to their own page without the refresh cancelling that redirect.
    window.location.replace("/");
  };

  return (
    <form onSubmit={submit} className="w-full space-y-5">
      <div>
        <h2 className="text-3xl font-bold uppercase leading-none text-ink">
          Officials sign in
        </h2>
        <p className="mt-2 text-sm text-muted">
          For entries, heats, results and certificates.
        </p>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-ink">
          Email
        </span>
        <input
          type="email"
          autoComplete="username"
          className={fieldCls}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoFocus
        />
      </label>

      <label className="block">
        <span className="mb-1.5 flex items-baseline justify-between text-sm font-semibold text-ink">
          Password
          <button
            type="button"
            onClick={() => setShow(!show)}
            className="text-xs font-semibold text-brand underline-offset-4 hover:underline"
            aria-label={show ? "Hide password" : "Show password"}
          >
            {show ? "Hide" : "Show"}
          </button>
        </span>
        <input
          type={show ? "text" : "password"}
          autoComplete="current-password"
          className={fieldCls}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>

      {error && (
        <p
          role="alert"
          className="border-l-2 border-red-600 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-md bg-ink py-3 text-base font-semibold text-white transition-colors hover:bg-brand disabled:opacity-60"
      >
        {busy ? "Signing in…" : "Sign in"}
      </button>

      <p className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-4 text-sm">
        <a
          href={slug ? `/live?m=${slug}` : "/live"}
          className="font-semibold text-brand underline-offset-4 hover:underline"
        >
          Live schedule &amp; results →
        </a>
        <a
          href="/verify"
          className="font-semibold text-brand underline-offset-4 hover:underline"
        >
          Verify a certificate →
        </a>
      </p>
    </form>
  );
}

function HeatlinePanel() {
  return (
    <>
      <Image
        src="/logo-heatline.png"
        alt="Heatline — Sports Meet System"
        width={112}
        height={112}
        priority
        className="h-24 w-24 rounded-full bg-white sm:h-28 sm:w-28"
      />
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-white/60">
          Sports Meet System
        </p>
        <h1 className="mt-3 text-6xl font-bold uppercase leading-[0.9] sm:text-7xl lg:text-8xl">
          Heatline
        </h1>
        <div className="mt-6 h-1 w-16 bg-accent" />
      </div>
    </>
  );
}

export default function LoginPage() {
  // undefined = still deciding; null = plain /login (Heatline); otherwise the meet from /login?m=<meet address>.
  const [info, setInfo] = useState<MeetInfo | null | undefined>(undefined);

  useEffect(() => {
    const slug =
      new URLSearchParams(window.location.search).get("m")?.trim() || null;
    if (!slug) {
      document.title = "Sign in · Heatline";
      return setInfo(null);
    }
    const load = async () => {
      const { data } = await supabase().rpc("public_meet_info", {
        p_slug: slug,
      });
      const m = ((data as MeetInfo[] | null) ?? [])[0] ?? null;
      document.title = m ? `Sign in · ${m.meet_name}` : "Sign in · Heatline";
      setInfo(m);
    };
    void load();
  }, []);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[1fr_minmax(420px,1fr)]">
      {/* Brand panel: Heatline on plain /login, the school's meet on its own link */}
      <section className="flex flex-col justify-between gap-10 bg-ink px-6 py-8 text-white sm:px-10 lg:px-14 lg:py-12">
        {info === null && <HeatlinePanel />}
        {info && (
          <>
            <div className="flex h-14 items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- meet logos come from storage */}
              <img
                src={logoUrl(info.logo_path)}
                alt={`${info.meet_name} logo`}
                width={64}
                height={64}
                className="h-14 w-14 rounded-full bg-white object-contain p-0.5"
              />
            </div>

            <div>
              <p className="min-h-4 text-xs font-semibold uppercase tracking-[0.25em] text-white/60">
                {info?.organiser}
              </p>
              <h1 className="mt-3 min-h-[0.9em] break-words text-5xl font-bold uppercase leading-[0.9] sm:text-7xl lg:text-8xl">
                {info?.meet_name}
              </h1>
              <div className="mt-6 h-1 w-16 bg-accent" />
              {(info?.venue || info?.meet_date) && (
                <dl className="mt-6 grid max-w-md grid-cols-2 gap-4 text-sm">
                  {info?.venue && (
                    <div>
                      <dt className="text-[11px] uppercase tracking-[0.2em] text-white/50">
                        Venue
                      </dt>
                      <dd className="mt-1 font-semibold">{info.venue}</dd>
                    </div>
                  )}
                  {info?.meet_date && (
                    <div>
                      <dt className="text-[11px] uppercase tracking-[0.2em] text-white/50">
                        Date
                      </dt>
                      <dd className="mt-1 font-semibold">
                        {fmtDate(info.meet_date)}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          </>
        )}
      </section>

      {/* Sign-in panel */}
      <section className="flex items-center justify-center px-6 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <Suspense>
            <LoginForm slug={info?.slug} />
          </Suspense>
        </div>
      </section>
    </div>
  );
}
