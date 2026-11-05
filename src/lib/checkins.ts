import { supabase } from "@/lib/supabase/client";
import { fetchAll } from "@/lib/util";

/** Call room: an athlete (or relay team) reported for an event, or is absent (→ DNS on the heat sheets). */
export interface Checkin {
  id: number;
  event_id: number;
  athlete_id: number | null;
  relay_team_id: number | null;
  status: "present" | "absent";
  updated_at: string;
}

export function loadCheckins() {
  return fetchAll<Checkin>((f, t) => supabase().from("checkins").select("*").order("id").range(f, t));
}
