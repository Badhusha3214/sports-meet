/** Shown when a meet has not uploaded its own logo. */
export const DEFAULT_LOGO = "/logo-velocia.png";

/** Public URL of a meet logo stored in the "logos" bucket (paths look like "3/logo-1732950000.png"). */
export function logoUrl(path: string | null | undefined): string {
  if (!path) return DEFAULT_LOGO;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/logos/${path}`;
}
