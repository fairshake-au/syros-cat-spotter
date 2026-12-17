import { createHash } from "node:crypto";
import {
  db,
  catsTable,
  sightingsTable,
  profilesTable,
  catUpdatesTable,
} from "@workspace/db";
import { eq, and, inArray, isNotNull, sql } from "drizzle-orm";
import { BADGE_CATALOGUE, badgeProgress, thresholdBadges, type ProfileStats } from "./badges/catalogue";
import { computeBadgeStats } from "./badges/stats";
import { backfillFinished } from "./badges/award";
import { weekStartAthens } from "./weeks";
import {
  STREAK_TIMEZONE,
  streakFromDays,
  todayInStreakTimezone,
} from "./streak";
import { catsFeeding, liveCats } from "./catIdentity";
import { loadCatRecords, type DbOrTx } from "./observations";
import { resolveCat, type Confidence, type LifeStatusValue } from "./resolve";
import {
  legacyCoatCodes,
  type CoatColour,
  type CoatPattern,
  type LegacyPublicCode,
  type Mark,
} from "./appearance";
import { pr3Recorded } from "./pr3Gate";
import { LIKELY_STERILISED_PUBLIC_LIVE } from "./likelyGate";
import { BLUR_CELL_METRES, blurPosition, publicDistanceKm } from "./blur";
import { areaFor, OFF_SYROS } from "./areas/namedAreas";
import { catDisplayPhotos, type PublicPhotoUrl } from "./photoVisibility";
import { isTeamDesk, TEAM_DESK_NAME } from "./teamDesk";

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Opaque public identifier for a device profile. Device IDs act as the
 * bearer credential in this anonymous-profile model, so they must never
 * appear in public API responses (leaderboard, cat credits, sightings).
 *
 * Null for nobody: a spotter who deleted their data (SYC-63). The app shows
 * "a spotter".
 */
export function spotterCode(deviceId: string): string;
export function spotterCode(deviceId: string | null): string | null;
export function spotterCode(deviceId: string | null): string | null {
  if (deviceId === null) return null;
  return createHash("sha256").update(deviceId).digest("hex").slice(0, 4).toUpperCase();
}

export interface SterilisedStatus {
  value: boolean | null;
  confidence: Confidence;
  clippedTipSightings: number;
}

export interface DerivedCatStatus {
  hasHome: boolean;
  lifeStatus: LifeStatusValue;
  notSeenSince: string | null;
  sterilised: SterilisedStatus;
  /**
   * SYC-2 (coat-markings-and-health.md §10.4): the resolved coat as the old
   * public codes, `[]` when not known (never `not_sure`, data spine §10.7).
   * Since SYC-398 it is worked out from the colours and the pattern by the
   * old-field truth table (`legacyCoatCodes`, coat-colours-and-pattern.md
   * §6), for older phones and display only. No confidence, author, count,
   * model version or date.
   */
  coat: LegacyPublicCode[];
  /**
   * SYC-398 (coat-colours-and-pattern.md §6): the resolved colours in
   * display order, `[]` when not known, and the resolved pattern, `null` when
   * not known. Values only, as `coat`.
   */
  coatColours: CoatColour[];
  coatPattern: CoatPattern | null;
  /** SYC-2 (§10.4): the resolved marks only, `[]` when none. */
  markings: Mark[];
}

/**
 * A cat as it leaves the server (cat-record-data-spine.md §10.6–10.7).
 * `lat`/`lng` keep their meaning, "where this cat is"; `locationPrecision`
 * says how to draw it. Only {@link serialiseCat} builds one.
 */
export interface CatWithStats extends DerivedCatStatus {
  id: number;
  name: string;
  description: string;
  photoUrl: string | null;
  lat: number;
  lng: number;
  locationPrecision: "exact" | "approximate";
  locationCellM: number | null;
  sightingsCount: number;
  /** A Syros (Europe/Athens) calendar date (YYYY-MM-DD), never a time (§6.4.4). */
  lastSeenAt: string;
  distanceKm?: number;
  // Null once the discoverer has deleted their data (SYC-63).
  discovererSpotterCode: string | null;
  discovererNickname: string | null;
  /** The owner tier only; null for everyone else (claiming-a-cat.md D9). */
  ownerName: string | null;
  /** The owner tier only; null for everyone else (D9). */
  homeDescription: string | null;
  /** The owner tier only; null for everyone else (§5, D9). */
  homePin: { lat: number; lng: number } | null;
  discovererUsername: string | null;
  /** SYC-677: Syros Cats left this cat for spotters to name; `name` is its SYR number. */
  namePending: boolean;
  /**
   * SYC-810: the named area of the cat's published cell centre, or null when
   * the centre is more than 2 km from every area. Never worked out from the
   * exact position or the home pin, so it is the same for every viewer.
   */
  areaKey: string | null;
  areaName: string | null;
}

/**
 * Who is asking (§6.5, §10.6). Every user of the mobile app is `public`. The
 * one exception is Option B: a device that has proved it holds its secret,
 * looking at the detail page of a cat it owns, sees that cat exactly. The
 * list is always public, so the offline cache only ever holds one precision.
 * Team pages never use this serialiser; they read exact positions directly
 * behind requireTeam.
 */
export type Viewer =
  | { tier: "public"; from?: { lat: number; lng: number } }
  | { tier: "owner"; deviceId: string; from?: { lat: number; lng: number } };

export const PUBLIC_VIEWER: Viewer = { tier: "public" };

/** Everything the serialiser needs to know about one cat, exact position included. */
export interface CatSource {
  id: number;
  name: string;
  /** SYC-677: left for spotters to name; the stored name is the SYR number. */
  namePending: boolean;
  description: string;
  /** Only lib/photoVisibility.ts makes one: null when hidden (PR 6). */
  photoUrl: PublicPhotoUrl | null;
  /** Exact, as stored. Never copied to the output for a public viewer. */
  lat: number;
  lng: number;
  ownerDeviceId: string | null;
  sightingsCount: number;
  lastSeenAt: Date | string;
  // Null once the discoverer has deleted their data (SYC-63).
  discovererDeviceId: string | null;
  discovererNickname: string | null;
  discovererUsername: string | null;
  ownerName: string | null;
  /** The owner's note and pin. Never copied to the output for a public
   * viewer (claiming-a-cat.md §5, D9). */
  homeDescription: string | null;
  homeLat: number | null;
  homeLng: number | null;
  derived: DerivedCatStatus;
}

/**
 * An ISO timestamp or Date, cut to its Syros (Europe/Athens) calendar date,
 * so every viewer sees the same day wherever their phone is (SYC-624). A bare
 * YYYY-MM-DD is already a date and passes through untouched.
 */
export function toPublicDay(at: Date | string): string {
  if (typeof at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(at)) return at;
  // Throws a RangeError on an unparseable string: a bad timestamp is a bug, not a day.
  return todayInStreakTimezone(typeof at === "string" ? new Date(at) : at);
}

/**
 * **The one serialiser** (§10.6). Every route that sends a cat to the app
 * builds it here: `GET /cats`, `catPayload` (`GET /cats/:id`, claim, `PATCH`),
 * and the resolve response. Built field by field from an allow-list, never by
 * spreading a row, so a new column can't leak.
 *
 * Public: the centre of the cat's 250 m cell (blur.ts),
 * `locationPrecision: "approximate"`, `locationCellM: 250`, distance to the
 * cell centre rounded to 100 m, last seen as a date. An owner viewing their
 * own cat gets its exact position and `locationPrecision: "exact"`.
 */
export function serialiseCat(cat: CatSource, viewer: Viewer): CatWithStats {
  const exact =
    viewer.tier === "owner" && cat.ownerDeviceId !== null && cat.ownerDeviceId === viewer.deviceId;
  // The published cell centre, once. The area is worked out from this and
  // nothing finer (SYC-810 spec §3): not cat.lat/lng, not the home pin.
  const cell = blurPosition(cat.lat, cat.lng);
  const position = exact ? { lat: cat.lat, lng: cat.lng } : cell;
  const area = areaFor(cell.lat, cell.lng);
  const out: CatWithStats = {
    id: cat.id,
    // While pending, the stored name is already the SYR number (SYC-677).
    name: cat.name,
    namePending: cat.namePending,
    areaKey: area === OFF_SYROS ? null : area.key,
    areaName: area === OFF_SYROS ? null : area.name,
    description: cat.description,
    photoUrl: cat.photoUrl,
    lat: position.lat,
    lng: position.lng,
    locationPrecision: exact ? "exact" : "approximate",
    locationCellM: exact ? null : BLUR_CELL_METRES,
    sightingsCount: cat.sightingsCount,
    lastSeenAt: toPublicDay(cat.lastSeenAt),
    // SYC-677 R22b: a cat Syros Cats recorded is credited to "Syros Cats",
    // with no spotter code, whatever profile row its device id might have.
    ...(isTeamDesk(cat.discovererDeviceId)
      ? { discovererSpotterCode: null, discovererNickname: TEAM_DESK_NAME, discovererUsername: null }
      : {
          discovererSpotterCode: spotterCode(cat.discovererDeviceId),
          discovererNickname: cat.discovererNickname,
          discovererUsername: cat.discovererUsername,
        }),
    // claiming-a-cat.md D9: where an owned cat lives, and who its owner is,
    // are for the owner (and the team, who never use this serialiser) only.
    ownerName: exact ? cat.ownerName : null,
    homeDescription: exact ? cat.homeDescription : null,
    homePin:
      exact && cat.homeLat !== null && cat.homeLng !== null
        ? { lat: cat.homeLat, lng: cat.homeLng }
        : null,
    hasHome: cat.derived.hasHome,
    lifeStatus: cat.derived.lifeStatus,
    notSeenSince: cat.derived.notSeenSince,
    sterilised: {
      value: cat.derived.sterilised.value,
      confidence: cat.derived.sterilised.confidence,
      clippedTipSightings: cat.derived.sterilised.clippedTipSightings,
    },
    // SYC-2 (spec §10.4): lists of codes, copied element by element so
    // nothing but the codes can ride along. Never vaccinations (§6.3).
    // SYC-398 (§6): the two parts right after `coat`, which stays for older
    // phones, display only.
    coat: [...cat.derived.coat],
    coatColours: [...cat.derived.coatColours],
    coatPattern: cat.derived.coatPattern,
    markings: [...cat.derived.markings],
  };
  if (viewer.from) {
    // Always to the published cell centre, even for an owner: the list
    // sorts on this and must agree with what everyone else sees (§6.4.3).
    out.distanceKm = publicDistanceKm(viewer.from.lat, viewer.from.lng, cat.lat, cat.lng);
  }
  return out;
}

/**
 * A sighting in a cat's public history (§6.4.1): photo, spotter and date. No
 * position, and no sighting id: ids are handed out in upload order, so
 * anyone who uploads their own sightings and notes the times could read the
 * time of day of every public one back from its id (review of #95, finding
 * 4; the same clock §6.4.4 names for photo ids).
 */
export interface PublicSighting {
  catId: number | null;
  spotterCode: string | null;
  spotterUsername: string | null;
  spotterNickname: string | null;
  photoUrl: string | null;
  /**
   * SYC-415 (spec §5.5): the spot's photos other than its cover, in the order
   * taken; `photoUrl` null when the team hid that photo. LEFT OUT when the
   * sighting has none, so a payload without extra photos is byte-for-byte what
   * it was before.
   */
  extraPhotos?: { role: "first" | "face" | "body"; photoUrl: string | null }[];
  /**
   * SYC-44 PR 6.1 (spec D4): true while the sighting's own photo is hidden,
   * so the app can show "Photo hidden while Syros Cats take a look." where it
   * was. It says only that: never why, nor by whom.
   */
  photoHidden: boolean;
  /**
   * SYC-462: present, and true, only when the sighting's own photo was removed
   * for good, so the app says "Photo removed." rather than the hidden tile.
   * LEFT OUT otherwise, so every other payload is byte-for-byte unchanged.
   */
  photoRemoved?: true;
  createdAt: string;
}

export function serialiseSighting(s: {
  id: number;
  catId: number | null;
  // Null once the spotter has deleted their data (SYC-63).
  deviceId: string | null;
  createdAt: Date;
  spotterUsername: string | null;
  spotterNickname: string | null;
  /** Only lib/photoVisibility.ts makes one: null when hidden (PR 6). */
  photoUrl: PublicPhotoUrl | null;
  /** Other photos of the same spot, built the same way. Omitted from the output when empty. */
  extraPhotos?: { role: "first" | "face" | "body"; photoUrl: PublicPhotoUrl | null }[];
  /** Set from the same `hiddenPhotoIds` lookup that blanks `photoUrl`. */
  photoHidden: boolean;
  /** SYC-462: from `removedPhotoIds`. */
  photoRemoved?: boolean;
}): PublicSighting {
  return {
    catId: s.catId,
    spotterCode: spotterCode(s.deviceId),
    spotterUsername: s.spotterUsername,
    spotterNickname: s.spotterNickname,
    photoUrl: s.photoUrl,
    ...(s.extraPhotos?.length ? { extraPhotos: s.extraPhotos } : {}),
    photoHidden: s.photoHidden,
    ...(s.photoRemoved ? { photoRemoved: true as const } : {}),
    createdAt: toPublicDay(s.createdAt),
  };
}

const UNKNOWN_STERILISED: SterilisedStatus = {
  value: null,
  confidence: "unknown",
  clippedTipSightings: 0,
};

/**
 * Cuts a full ISO timestamp to its Syros (Europe/Athens) calendar date
 * (YYYY-MM-DD) for the public API, the same day `toPublicDay` gives
 * `lastSeenAt`. resolve.ts's `notSeenSince` keeps full timestamp precision
 * internally for its own month-threshold math; only the value handed to the
 * public Cat payload is cut, since the app only ever renders a date
 * ("Not seen since 3 June 2023"), never a time.
 */
export function toPublicDate(iso: string | null): string | null {
  return iso ? toPublicDay(iso) : null;
}

/**
 * One cat's derived status — `lifeStatus`, `notSeenSince` and `sterilised`
 * (cat-record-data-spine.md §10.7), plus `hasHome` redefined as
 * `lifeStatus === "homed"` (plan `data-spine.md`, PR 4) — for a batch of
 * cats in a fixed number of queries, whatever the batch size (§2.3).
 *
 * **The PR 3 code gate** (plan, PR 4; `pr3Gate.ts`): before PR 3's backfill
 * has run, a claimed cat has no `homed` observation at all, so deriving
 * straight from `resolveCat` would show every one of them as `street` and
 * strip their home badge (plan R1/R28). Gated as a whole snapshot, not
 * field by field, so a page never shows `hasHome: true` next to a life line
 * that says "Lives on the street" for the same cat: while the gate is
 * closed, `lifeStatus` and `hasHome` both come from the legacy
 * `owner_device_id` column, and `sterilised` both comes from the legacy
 * `desexed` `cat_updates` row — exactly what the cat page showed before
 * this PR. The one visible change once the gate opens is named in the plan:
 * a cat marked "adopted" through the old admin route, with no owner in the
 * app, starts showing "Has a home" (its life_status becomes derivable),
 * which the plan says is what the team meant.
 *
 * `exec` reads through the caller's transaction when given (claiming-a-cat.md
 * §5). The PR 3 gate (`pr3Recorded`) still reads the migrations table on its
 * own connection: it says nothing about any one cat.
 */
export async function deriveCatStatuses(
  cats: readonly { id: number; ownerDeviceId: string | null }[],
  exec: DbOrTx = db,
): Promise<Map<number, DerivedCatStatus>> {
  const result = new Map<number, DerivedCatStatus>();
  if (cats.length === 0) return result;
  const catIds = cats.map((c) => c.id);

  const live = await pr3Recorded();

  if (!live) {
    // Legacy fallback (plan, PR 4): hasHome from owner_device_id, the
    // sterilised line from the legacy `desexed` cat_updates row. One
    // batched query for every id in the page, never one per cat (§2.3).
    // A cat merged into another counts for her (SYC-410).
    const feeding = await catsFeeding(catIds, {}, exec);
    const feedingIds = [...new Set([...feeding.values()].flatMap((f) => f.ids))];
    const desexedRows = await exec
      .select({ catId: catUpdatesTable.catId })
      .from(catUpdatesTable)
      .where(
        and(
          inArray(catUpdatesTable.catId, feedingIds),
          eq(catUpdatesTable.updateType, "desexed"),
        ),
      );
    const desexedOn = new Set(desexedRows.map((r) => r.catId));
    const desexedCatIds = new Set(catIds.filter((id) => feeding.get(id)!.ids.some((f) => desexedOn.has(f))));

    for (const cat of cats) {
      const hasHome = cat.ownerDeviceId !== null;
      result.set(cat.id, {
        hasHome,
        lifeStatus: hasHome ? "homed" : "street",
        notSeenSince: null,
        sterilised: desexedCatIds.has(cat.id)
          ? { value: true, confidence: "confirmed", clippedTipSightings: 0 }
          : UNKNOWN_STERILISED,
        // Appearance comes from observations only; before PR 3 there are
        // none to read, so nothing is shown.
        coat: [],
        coatColours: [],
        coatPattern: null,
        markings: [],
      });
    }
    return result;
  }

  const records = await loadCatRecords(catIds, exec);
  const now = new Date();
  for (const cat of cats) {
    const rec = records.get(cat.id);
    const snapshot = resolveCat(rec?.observations ?? [], rec?.evidenceOfLife ?? null, now);
    // SYC-2 (spec §10.4): the resolved VALUES only, never the confidence,
    // supporting rows, conflicts, date or check reasons around them. Each
    // read once (the not-notifiable guard counts these reads).
    const colours = snapshot.coatColours.value;
    const pattern = snapshot.coatPattern.value;
    result.set(cat.id, {
      hasHome: snapshot.lifeStatus === "homed",
      lifeStatus: snapshot.lifeStatus,
      notSeenSince: toPublicDate(snapshot.notSeenSince),
      sterilised: publicSterilised(snapshot.sterilised),
      coat: legacyCoatCodes(colours ?? [], pattern),
      coatColours: colours ? [...colours] : [],
      coatPattern: pattern ?? null,
      markings: snapshot.markings.value ?? [],
    });
  }
  return result;
}

/**
 * Decision Q2's gate (`likelyGate.ts`, open since SYC-75). If the gate is
 * ever shut again, *Likely* is downgraded to `unknown` rather than hidden,
 * so the API never claims a stronger negative or positive than it means —
 * "Not known yet" is the honest thing to say about a cat sitting on one
 * uncorrectable photo. Also strips the resolver's internal `asOf` (not
 * part of the API's `sterilised` shape, §10.7).
 */
function publicSterilised(sterilised: {
  value: boolean | null;
  confidence: Confidence;
  clippedTipSightings: number;
}): SterilisedStatus {
  if (sterilised.confidence === "likely" && !LIKELY_STERILISED_PUBLIC_LIVE) {
    return {
      value: null,
      confidence: "unknown",
      clippedTipSightings: sterilised.clippedTipSightings,
    };
  }
  return {
    value: sterilised.value,
    confidence: sterilised.confidence,
    clippedTipSightings: sterilised.clippedTipSightings,
  };
}

/**
 * Is this cat's resolved life status currently `deceased`? Used by:
 *
 * - the resolve route's hand-pick guard (SYC-119 Slice D,
 *   `choose-a-different-cat.md` §4.8): a hand pick of a cat recorded as
 *   deceased is refused with the same `NOT_NEARBY`-style refusal, so a
 *   refusal never tells a prober *why* a cat couldn't be picked. A
 *   *suggested* match is exempt — "a suggested match still clears the
 *   death" (§3.2) — so this is only ever consulted for a hand pick.
 * - the fan-out (`notificationFanout.ts`, `notifications.ts`): "Agatha was
 *   spotted again!" must never reach anyone for a cat the team has recorded
 *   as dead (§3.3's "cruellest bug in the app").
 *
 * Deliberately **not** behind the PR 3 gate: that gate exists because a
 * claimed cat's *homed* status can be missing from `observations` until the
 * backfill runs. A `deceased` status is never missing that way — nothing
 * before this plan could write one at all, so every `deceased` observation
 * that exists was written through `writeObservation` and is real evidence,
 * backfill or not. (No PR before PR 8 writes one yet, so this is a no-op in
 * practice until PR 8 ships — exactly as the plan expects.)
 */
export async function isResolvedDeceased(catId: number, exec: DbOrTx = db): Promise<boolean> {
  const records = await loadCatRecords([catId], exec);
  const rec = records.get(catId);
  const snapshot = resolveCat(rec?.observations ?? [], rec?.evidenceOfLife ?? null, new Date());
  return snapshot.lifeStatus === "deceased";
}

/** `GET /cats` pages (§2.3). The app walks every page to fill its offline cache. */
export const CATS_PAGE_SIZE_DEFAULT = 100;
export const CATS_PAGE_SIZE_MAX = 200;

export interface CatsPage {
  cats: CatWithStats[];
  page: number;
  pageSize: number;
  total: number;
  nextPage: number | null;
}

/**
 * One page of the public catalogue (§2.3, §6.4.3). Always the public tier:
 * the list is the payload that lands in every phone's offline cache, so it
 * never carries an exact position (§10.6 Option B).
 *
 * Order, stable and coarse: with a viewer position, by distance to each
 * cat's published cell centre, rounded to 100 m; otherwise by last-seen
 * date, newest first. Ties always break on cat id, never on anything
 * exact. Two queries whatever the page size: a light one that orders every
 * cat, then the full rows and their derived status for this page only.
 */
export async function listCatsWithStats(
  opts: { from?: { lat: number; lng: number }; page?: number; pageSize?: number } = {},
): Promise<CatsPage> {
  const pageSize = Math.min(
    Math.max(1, Math.floor(opts.pageSize ?? CATS_PAGE_SIZE_DEFAULT)),
    CATS_PAGE_SIZE_MAX,
  );
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const viewer: Viewer = { tier: "public", from: opts.from };

  // A merged-away cat is part of the cat she was merged into, so she is not
  // listed or counted here (spec §9.3).
  const order = await liveCats({
    id: catsTable.id,
    lat: catsTable.lat,
    lng: catsTable.lng,
    lastSeenDay: sql<string>`to_char(coalesce(max(${sightingsTable.createdAt}), ${catsTable.createdAt}) at time zone 'Europe/Athens', 'YYYY-MM-DD')`,
  })
    .leftJoin(
      sightingsTable,
      and(eq(sightingsTable.catId, catsTable.id), eq(sightingsTable.status, "resolved")),
    )
    .groupBy(catsTable.id);

  const from = opts.from;
  const ranked = from
    ? order
        .map((o) => ({ id: o.id, km: publicDistanceKm(from.lat, from.lng, o.lat, o.lng) }))
        .sort((a, b) => a.km - b.km || a.id - b.id)
    : [...order].sort(
        (a, b) => b.lastSeenDay.localeCompare(a.lastSeenDay) || a.id - b.id,
      );
  const total = ranked.length;
  const pageIds = ranked.slice((page - 1) * pageSize, page * pageSize).map((r) => r.id);
  const nextPage = page * pageSize < total ? page + 1 : null;
  if (pageIds.length === 0) return { cats: [], page, pageSize, total, nextPage };

  const rows = await liveCats(
    {
      cat: catsTable,
      sightingsCount: sql<number>`count(${sightingsTable.id})::int`,
      lastSeenAt: sql<string | null>`to_char(max(${sightingsTable.createdAt}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
      discovererNickname: sql<string | null>`(
        select ${profilesTable.nickname} from ${profilesTable}
        where ${profilesTable.deviceId} = ${catsTable.discovererDeviceId}
      )`,
      discovererUsername: sql<string | null>`(
        select ${profilesTable.username} from ${profilesTable}
        where ${profilesTable.deviceId} = ${catsTable.discovererDeviceId}
      )`,
    },
    { where: inArray(catsTable.id, pageIds) },
  )
    .leftJoin(
      sightingsTable,
      and(
        eq(sightingsTable.catId, catsTable.id),
        eq(sightingsTable.status, "resolved"),
      ),
    )
    .groupBy(catsTable.id);

  // §2.3: this page's derived status and photos in one batch each, never one
  // query per cat. A hidden main photo falls back to the cat's newest visible
  // one, or none (PR 6, Decision 4).
  const [derived, photos] = await Promise.all([
    deriveCatStatuses(rows.map((r) => ({ id: r.cat.id, ownerDeviceId: r.cat.ownerDeviceId }))),
    catDisplayPhotos(rows.map((r) => r.cat)),
  ]);

  const byId = new Map(
    rows.map((r) => [
      r.cat.id,
      serialiseCat(
        {
          id: r.cat.id,
          name: r.cat.name,
          namePending: r.cat.namePending,
          description: r.cat.description,
          photoUrl: photos.get(r.cat.id) ?? null,
          lat: r.cat.lat,
          lng: r.cat.lng,
          ownerDeviceId: r.cat.ownerDeviceId,
          sightingsCount: r.sightingsCount,
          lastSeenAt: r.lastSeenAt ?? r.cat.createdAt,
          discovererDeviceId: r.cat.discovererDeviceId,
          discovererNickname: r.discovererNickname ?? null,
          discovererUsername: r.discovererUsername ?? null,
          ownerName: r.cat.ownerName,
          homeDescription: r.cat.homeDescription,
          homeLat: r.cat.homeLat,
          homeLng: r.cat.homeLng,
          derived: derived.get(r.cat.id)!,
        },
        viewer,
      ),
    ]),
  );
  // A cat deleted between the two queries simply drops out of this page.
  const cats = pageIds.flatMap((id) => {
    const c = byId.get(id);
    return c ? [c] : [];
  });
  return { cats, page, pageSize, total, nextPage };
}

export async function getProfileStats(deviceId: string): Promise<ProfileStats> {
  let [profile] = await db
    .select()
    .from(profilesTable)
    .where(eq(profilesTable.deviceId, deviceId));
  if (!profile) {
    [profile] = await db
      .insert(profilesTable)
      .values({ deviceId })
      .onConflictDoNothing()
      .returning();
    if (!profile) {
      [profile] = await db
        .select()
        .from(profilesTable)
        .where(eq(profilesTable.deviceId, deviceId));
    }
  }

  const [counts] = await db
    .select({
      totalSightings: sql<number>`count(*)::int`,
      catsSpotted: sql<number>`count(distinct ${sightingsTable.catId})::int`,
    })
    .from(sightingsTable)
    .where(
      and(
        eq(sightingsTable.deviceId, deviceId),
        eq(sightingsTable.status, "resolved"),
      ),
    );

  // SYC-677 R22b: the team desk discovers nothing in anyone's totals. A cat
  // merged into another is not counted, so the square agrees with the list.
  const [disc] = isTeamDesk(deviceId)
    ? [{ n: 0 }]
    : await liveCats(
        { n: sql<number>`count(*)::int` },
        { where: eq(catsTable.discovererDeviceId, deviceId) },
      );

  return {
    points: profile?.points ?? 0,
    totalSightings: counts?.totalSightings ?? 0,
    catsSpotted: counts?.catsSpotted ?? 0,
    uniqueCatsDiscovered: disc?.n ?? 0,
  };
}

/** Consecutive days this device has resolved at least one sighting. */
export async function computeStreak(deviceId: string): Promise<number> {
  const rows = await db
    .selectDistinct({
      day: sql<string>`to_char(${sightingsTable.createdAt} at time zone ${STREAK_TIMEZONE}, 'YYYY-MM-DD')`,
    })
    .from(sightingsTable)
    .where(
      and(
        eq(sightingsTable.deviceId, deviceId),
        eq(sightingsTable.status, "resolved"),
      ),
    );

  return streakFromDays(
    rows.map((r) => r.day),
    todayInStreakTimezone(),
  );
}

/**
 * Cat ids this device has personally spotted — drives the cards' "Spotted"
 * stamp and the "Not spotted yet" filter on Home and the Cat-alog.
 */
export async function spottedCatIds(deviceId: string): Promise<number[]> {
  const rows = await db
    .selectDistinct({ catId: sightingsTable.catId })
    .from(sightingsTable)
    .where(
      and(
        eq(sightingsTable.deviceId, deviceId),
        eq(sightingsTable.status, "resolved"),
      ),
    );
  return rows
    .map((r) => r.catId)
    .filter((id): id is number => id !== null)
    .sort((a, b) => a - b);
}

/**
 * How many distinct devices have spotted this cat — the design's "Fans" tile.
 * A spotter who deleted their data stops counting (SYC-63 decision C), so
 * unlinked sightings are left out rather than counted as one more fan.
 */
export async function fansCount(catId: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${sightingsTable.deviceId})::int` })
    .from(sightingsTable)
    .where(
      and(
        eq(sightingsTable.catId, catId),
        eq(sightingsTable.status, "resolved"),
        isNotNull(sightingsTable.deviceId),
      ),
    );
  return row?.n ?? 0;
}

/** Size of the whole cat-alog — the denominator in "12 of 142 cats spotted". */
export async function totalCatCount(): Promise<number> {
  const [row] = await liveCats({ n: sql<number>`count(*)::int` });
  return row?.n ?? 0;
}

/**
 * SYC-706: the spotter's badges as saved (never worked out afresh, so none is
 * ever taken away), each badge's progress, the ones not yet seen, and this
 * week's points from the ledger.
 *
 * Until the history backfill has finished, saved badges are not yet the whole
 * list, so what the totals already earn is added in: no existing spotter's
 * badges disappear between the deploy and the backfill.
 */
async function profileBadges(deviceId: string) {
  const stats = await computeBadgeStats(db, deviceId);
  const stored = await db.execute(sql`
    select badge_id, seen_at from spotter_badges where device_id = ${deviceId}`);
  const earned = new Set(stored.rows.map((r) => String(r.badge_id)));
  const unseen = new Set(
    stored.rows.filter((r) => r.seen_at === null).map((r) => String(r.badge_id)),
  );
  if (!(await backfillFinished(db))) {
    for (const id of thresholdBadges(stats)) earned.add(id);
  }
  const week = await db.execute(sql`
    select coalesce(sum(points), 0)::int as n from points_ledger
    where device_id = ${deviceId} and week_start = ${weekStartAthens(new Date())}::date`);
  // Catalogue order, so the list reads the same every time.
  const inOrder = (ids: Set<string>) =>
    BADGE_CATALOGUE.map((d) => d.id).filter((id) => ids.has(id));
  return {
    badges: inOrder(earned),
    badgeProgress: badgeProgress(stats, earned),
    newBadgeIds: inOrder(unseen),
    weekPoints: Number(week.rows[0]?.n ?? 0),
  };
}

export async function profilePayload(deviceId: string) {
  const stats = await getProfileStats(deviceId);
  const [profile] = await db
    .select({
      nickname: profilesTable.nickname,
      username: profilesTable.username,
    })
    .from(profilesTable)
    .where(eq(profilesTable.deviceId, deviceId));
  // Safe to return here: the deviceId path param is itself the credential for
  // this profile, so listing the cats it owns leaks nothing to other users.
  const ownedCats = await db
    .select({ id: catsTable.id })
    .from(catsTable)
    .where(eq(catsTable.ownerDeviceId, deviceId));
  const [currentStreakDays, spotted, totalCats, badges] = await Promise.all([
    computeStreak(deviceId),
    spottedCatIds(deviceId),
    totalCatCount(),
    profileBadges(deviceId),
  ]);
  return {
    deviceId,
    spotterCode: spotterCode(deviceId),
    username: profile?.username ?? null,
    nickname: profile?.nickname ?? null,
    points: stats.points,
    totalSightings: stats.totalSightings,
    uniqueCatsDiscovered: stats.uniqueCatsDiscovered,
    catsSpotted: stats.catsSpotted,
    badges: badges.badges,
    badgeProgress: badges.badgeProgress,
    newBadgeIds: badges.newBadgeIds,
    weekPoints: badges.weekPoints,
    ownedCatIds: ownedCats.map((c) => c.id),
    currentStreakDays,
    spottedCatIds: spotted,
    totalCats,
  };
}
