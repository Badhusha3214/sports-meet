export type Role = "admin" | "entry" | "running" | "shot_put" | "long_jump" | "call_room";
export type Gender = "Boys" | "Girls";
export type EventKind = "track" | "field" | "relay";

/** Every login, in the order shown on the Users page. Station logins only score their own events. */
export const ROLES: { value: Role; label: string; hint: string }[] = [
  { value: "entry", label: "Data entry", hint: "Athletes, relays, prizes and scoring for every event" },
  { value: "running", label: "Running results", hint: "Heats & scoring for track and relay events only" },
  { value: "shot_put", label: "Shot Put", hint: "Scoring for Shot Put events only" },
  { value: "long_jump", label: "Long Jump", hint: "Scoring for Long Jump events only" },
  { value: "call_room", label: "Call Room", hint: "Marks athletes reported / absent before each event" },
  { value: "admin", label: "Admin", hint: "Everything, including setup, bibs, users and backups" },
];
export const roleLabel = (r: Role) => ROLES.find((x) => x.value === r)?.label ?? r;

/** Same rule as public.can_score() in the database. */
export function canScoreEvent(role: Role, e: { name: string; kind: EventKind }): boolean {
  switch (role) {
    case "admin":
    case "entry":
      return true;
    case "running":
      return e.kind === "track" || e.kind === "relay";
    case "shot_put":
      return /shot.*put/i.test(e.name);
    case "long_jump":
      return /long.*jump/i.test(e.name);
    default:
      return false;
  }
}

export interface Profile {
  id: string;
  email: string | null;
  full_name: string;
  /** A superadmin is given "admin" here: inside the meet they have open they can do everything an admin can. */
  role: Role;
  /** The meet this login belongs to (for the superadmin: the meet they have open). */
  meet_id: number | null;
  /** Creates meets and their admins; can open any meet. */
  superadmin: boolean;
  created_at: string;
}

/** One meet as the superadmin sees it. */
export interface MeetSummary {
  id: number;
  slug: string;
  meet_name: string;
  venue: string;
  meet_date: string | null;
  logo_path: string | null;
  created_at: string;
  athletes: number;
  events: number;
  admins: string | null;
}

export interface ClassRow {
  id: number;
  name: string;
  sort_order: number;
}

export interface Settings {
  id: number;
  /** Public address of the meet: /live?m=<slug>. Only the superadmin changes it. */
  slug: string;
  /** Path in the public "logos" bucket, e.g. "3/logo-1732950000.png". */
  logo_path: string | null;
  meet_name: string;
  venue: string;
  meet_date: string | null;
  organiser: string;
  principal_name: string;
  director_name: string;
  bib_start: number;
  bibs_finalized: boolean;
  /** Bibs reserved per school (e.g. 100 → 1–100, 101–200 …); null when numbered straight through. */
  bib_block?: number | null;
  points_first: number;
  points_second: number;
  points_third: number;
  relay_points_first: number;
  relay_points_second: number;
  relay_points_third: number;
  public_results: boolean;
  /** Secret used for certificate number check codes (staff-only). */
  cert_salt?: string;
}

export interface School {
  id: number;
  name: string;
  short_code: string | null;
}

export interface Category {
  id: number;
  name: string;
  gender: Gender;
  dob_from: string;
  dob_to: string | null;
  sort_order: number;
  /** False = results don't add to the overall school championship (e.g. Super Senior). */
  counts_for_points: boolean;
}

export interface MeetEvent {
  id: number;
  category_id: number;
  name: string;
  kind: EventKind;
  max_per_school: number | null;
  sort_order: number;
}

export interface Athlete {
  id: number;
  school_id: number;
  category_id: number;
  name: string;
  dob: string;
  gender: Gender;
  bib: number | null;
  photo_path: string | null;
  /** Student's class, e.g. "8 A". */
  class_name: string | null;
  created_at: string;
}

export interface Entry {
  athlete_id: number;
  event_id: number;
}

export interface RelayTeam {
  id: number;
  event_id: number;
  school_id: number;
  team_label: string;
}

export interface RelayMember {
  team_id: number;
  athlete_id: number;
}

/** Runners allowed in one relay team (4 run, the rest are reserves). */
export const RELAY_MIN = 4;
export const RELAY_MAX = 7;

export interface Result {
  id: number;
  event_id: number;
  athlete_id: number | null;
  relay_team_id: number | null;
  position: 1 | 2 | 3;
  performance: string;
  created_at: string;
}

export interface PointsRow {
  school_id: number;
  school: string;
  gold: number;
  silver: number;
  bronze: number;
  points: number;
}
