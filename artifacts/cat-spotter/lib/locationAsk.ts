import type { LocationChoice } from './locationChoice';
import type { LocationPermission } from './locationPermission';
import type { PickSource } from './mapStart';

/**
 * SYC-524: what the Spot screen shows about location after a photo.
 * 'card' = the explain-first card, 'link' = the spotter places the pin (once
 * the small "Use where I am" link; SYC-871: nothing is shown for it now, the
 * map has its own Use where I am now), 'off-native' / 'off-web' = the
 * "location is off" line, 'auto-ask' = the spotter already agreed, so ask the
 * system straight away.
 */
export type LocationAskView = 'none' | 'card' | 'link' | 'off-native' | 'off-web' | 'auto-ask';

export interface LocationAskInput {
  source: PickSource | null;
  hasPhoto: boolean;
  permission: LocationPermission;
  choice: LocationChoice;
  platform: 'web' | 'native';
  /** The spotter already answered the card for this photo (chose the map). */
  answeredThisPhoto: boolean;
  /** The first permission read has finished; until then show nothing. */
  checked: boolean;
}

export function locationAskView({
  source,
  hasPhoto,
  permission,
  choice,
  platform,
  answeredThisPhoto,
  checked,
}: LocationAskInput): LocationAskView {
  // A library photo carries its own place; only the camera and live view ask.
  if (!checked || !hasPhoto || source === null || source === 'library') return 'none';
  if (permission === 'granted') return 'none';
  if (permission === 'denied-final') return platform === 'web' ? 'off-web' : 'off-native';
  // 'denied-can-ask' only follows a no in the phone's box: the small link,
  // never the full card again, whatever was chosen.
  if (permission === 'denied-can-ask' || answeredThisPhoto || choice === 'map') return 'link';
  if (choice === 'shared') return 'auto-ask';
  return 'card';
}

/** Where a running ask started: the card, or the automatic one. */
export type AskFrom = 'card' | 'auto' | null;

/**
 * What the screen actually treats as shown. While an ask from the card, or the
 * automatic one, waits for the phone with no position yet, the view holds at
 * 'card': no pin and no Ermoupoli start (the card stays busy; for the
 * automatic ask the phone's box is the UI). A refusal ('off-*') or a fix ends
 * the hold. SYC-871: the hold is only for before the photo's first start (once
 * the map shows, it is never hidden again, and neither the card nor the
 * automatic ask view replaces it), and never longer than
 * MAP_START_WAIT_MS (`holdOver`, hooks/useAskHold.ts).
 */
export function effectiveLocationAsk({
  raw,
  askFrom,
  hasCoords,
  hasStart = false,
  holdOver = false,
}: {
  raw: LocationAskView;
  askFrom: AskFrom;
  hasCoords: boolean;
  /** The map already has a start for this photo. */
  hasStart?: boolean;
  /** This ask has held the map back for MAP_START_WAIT_MS already. */
  holdOver?: boolean;
}): LocationAskView {
  // A map with a start never hides: not for the card (permission back to
  // not-asked, e.g. "Ask next time" in Settings), nor for an automatic ask.
  if (hasStart && (raw === 'card' || raw === 'auto-ask')) return 'none';
  const holding = (askFrom === 'card' || askFrom === 'auto') && !hasCoords && !hasStart && !holdOver;
  return holding && (raw === 'link' || raw === 'none') ? 'card' : raw;
}

/** The automatic ask runs once per photo, and only for the 'auto-ask' view. */
export function shouldAutoAsk(raw: LocationAskView, photo: unknown, lastAskedPhoto: unknown): boolean {
  return raw === 'auto-ask' && photo != null && photo !== lastAskedPhoto;
}
