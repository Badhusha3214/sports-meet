/** Shown when a meet has not uploaded its own logo. */
export const DEFAULT_LOGO = "/logo-velocia.png";

const LAST_MEET = "lastMeet";

/** Remembers the meet last used on this device, so the login page can show its name and logo. */
export function rememberMeet(slug: string | null | undefined) {
  try {
    if (slug) localStorage.setItem(LAST_MEET, slug);
  } catch {}
}

export function lastMeet(): string | null {
  try {
    return localStorage.getItem(LAST_MEET);
  } catch {
    return null;
  }
}

/** Public URL of a meet logo stored in the "logos" bucket (paths look like "3/logo-1732950000.png"). */
export function logoUrl(path: string | null | undefined): string {
  if (!path) return DEFAULT_LOGO;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/logos/${path}`;
}
