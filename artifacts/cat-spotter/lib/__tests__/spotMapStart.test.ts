/**
 * SYC-166 slice 4: how the Spot screen uses lib/mapStart.ts. `app/` is outside
 * vitest's render paths, so like spotRetake.test.ts this reads the screen's
 * source. The rules themselves are tested by value in mapStart.test.ts; the
 * browser check (docs/screenshots/syc-166-slice-4/) backs these up.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(path.resolve(__dirname, '../../app/(tabs)/spot.tsx'), 'utf8');

function between(startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  expect(start, `${startMarker} not found`).toBeGreaterThan(-1);
  expect(end, `${endMarker} not found after ${startMarker}`).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('the Spot screen map start', () => {
  it('sets the pin only from the resolver, never straight from the phone', () => {
    expect(source).toMatch(/resolveMapStart\(\{\s*source: pickSource,/);
    expect(source).toMatch(/nextMapStart\(\s*mapStart,/);
    expect(source).not.toMatch(/setPickedCoords\(\{ latitude: coords\.latitude/);
  });

  it('tells the resolver where the photo came from, for each way in', () => {
    // SYC-575: the in-app live view is gone, so the phone camera and the
    // library are the only two ways in.
    const pick = between('const pickPhoto = async', 'const openCameraSettings = async');
    expect(pick).toMatch(/setPickSource\(fromCamera \? 'camera' : 'library'\)/);
  });

  it('remounts the map with each new start, so the map actually moves there', () => {
    // The key goes on the picker inside SpotMap (startKey), not on SpotMap, so
    // full screen stays open when a new start arrives.
    expect(source).toMatch(/<SpotMap\s+startKey=\{mapStartKey\}/);
    const effect = between('const next = nextMapStart(', 'const onMapMoved = ');
    expect(effect).toMatch(/setMapStartKey\(\(k\) => k \+ 1\)/);
  });

  it('counts a move of the map as a touch, so a late fix no longer replaces the start', () => {
    expect(source).toMatch(/onChange=\{onMapMoved\}/);
    const moved = between('const onMapMoved = ', 'const resetMapStart = ');
    expect(moved).toMatch(/isSpotterMove\(mapStart\.coords, next\)/);
    expect(moved).toMatch(/setMapTouched\(true\)/);
  });

  it('passes the touch to the rule, and re-runs it when a fix, the wait or a touch arrives', () => {
    const effect = between('React.useEffect(() => {\n    if (!photo || !pickSource) return;', 'const onMapMoved = ');
    expect(effect).toMatch(
      /nextMapStart\(\s*mapStart,\s*resolveMapStart\(\{\s*source: pickSource,\s*phone: \{\s*coords: position\?\.coords \?\? null,\s*at: position\?\.at \?\? null,\s*denied,\s*loading: locating,?\s*\},\s*waitedMs: mapWaitedMs,\s*now: Date\.now\(\),\s*ask: locationAsk,\s*\}\),\s*mapTouched,\s*\)/,
    );
    const deps = effect.match(/\}, \[([^\]]*)\]\);/);
    expect(deps, 'the effect has no dependency array').not.toBeNull();
    const names = deps![1].split(',').map((d) => d.trim());
    for (const dep of ['photo', 'pickSource', 'position', 'denied', 'locating', 'mapWaitedMs', 'mapStart', 'mapTouched', 'locationAsk']) {
      expect(names, `the effect does not re-run on ${dep}`).toContain(dep);
    }
  });

  // SYC-871: the age is worked out inside the effect, at the moment of the
  // decision, and the 4 second wait is a state change that re-runs it, so the
  // start is decided when the wait is up even if nothing else re-renders.
  it('works the age out when it decides, and the end of the wait re-runs the decision', () => {
    const wait = between('const timer = setTimeout(', 'return () => clearTimeout(timer)');
    expect(wait).toMatch(/setMapWaitedMs\(MAP_START_WAIT_MS\), MAP_START_WAIT_MS\)/);
    expect(source).not.toMatch(/useMemo\([^)]*Date\.now\(\)/);
    const effect = between('React.useEffect(() => {\n    if (!photo || !pickSource) return;', 'const onMapMoved = ');
    expect(effect).toMatch(/now: Date\.now\(\)/);
  });

  it('gets its position from the one hook that looks up a fresh one, tied to the photo', () => {
    expect(source).toMatch(/useFreshMapPosition\(\{\s*photo,\s*permission,\s*coords,\s*coordsAt\s*\}\)/);
    // The screen itself never calls the lookup, so there is one place to get it wrong.
    expect(source).not.toMatch(/getFreshPosition/);
  });

  it('starts afresh on a new photo, a retake and a discard', () => {
    const reset = between('const resetMapStart = ', 'const setFirstPhoto = (');
    for (const step of [
      /setMapStart\(null\)/,
      /setMapWaitedMs\(0\)/,
      /setMapTouched\(false\)/,
      /setPickedCoords\(null\)/,
      // SYC-871: a lookup for the old photo must not hold back the new one's start.
      /setUseHereRunning\(false\)/,
      /useHereActiveRef\.current = null/,
    ]) {
      expect(reset).toMatch(step);
    }
    expect(between('const setFirstPhoto = (', 'const retakeFirstPhoto = ')).toMatch(/resetMapStart\(\);/);
    expect(between('const retakeFirstPhoto = ', 'const clearPhoto = ')).toMatch(/resetMapStart\(\);/);
  });

  // SYC-524 Task 5: the red "location off" text is gone; the location card
  // (spotLocationAsk.test.ts) says what location is doing instead.
  it('shows the line for the start, and no red "location off" text', () => {
    expect(source).toMatch(/\{t\(mapStartHintKey\(mapStart\)\)\}/);
    expect(source).not.toMatch(/\{t\('confirmLocationHint'\)\}/);
    expect(source).not.toMatch(/\{denied && !pickedCoords && \(/);
  });

  it('enables "Check for matches" only once the map has a start', () => {
    // SYC-524: and never while the location card holds the view (hidden pin).
    expect(source).toMatch(/disabled=\{!canCheckForMatches\(mapStart, locationAsk\) \|\| !pickedCoords \|\| submitting \|\| !deviceId\}/);
  });

  it('gives "This cat needs help" no place while the map sits on an unmoved Ermoupoli start (review M1)', () => {
    expect(source).toMatch(/handoff=\{\{ photo, coords: needsHelpCoords\(mapStart, pickedCoords, mapTouched\) \}\}/);
  });

  it('SYC-871: Use where I am now makes a phone start, even if the pin had been moved, and re-centres the map', () => {
    const found = between('const onUseHereFound = ', 'const onUseHere = ');
    expect(found).toMatch(/setMapStart\(\{ status: 'ready', coords: here, origin: 'phone' \}\)/);
    expect(found).toMatch(/setMapStartKey\(\(k\) => k \+ 1\)/);
    expect(found).toMatch(/setPickedCoords\(here\)/);
    // A new start from the phone: the pin is where the phone is, not moved.
    expect(found).toMatch(/setMapTouched\(false\)/);
  });

  it('SYC-871: the button answers for its photo and for a spot that is not being sent', () => {
    expect(source).toMatch(
      /const lookUpHere = useUseHere\(\{\s*photo,\s*sending: submitting \|\| waitChoice !== null,\s*pinMoves,\s*dropped: lookupsDropped,\s*permission,\s*askAndLocate,\s*onFound: onUseHereFound,\s*\}\);/,
    );
    expect(source).toMatch(/onUseHere=\{onUseHere\}/);
  });

  it("SYC-871: the spotter's own moves of the pin are counted, so a move after the tap wins", () => {
    const moved = between('const onMapMoved = ', 'const resetMapStart = ');
    expect(moved).toMatch(/isSpotterMove\(pickedCoords, next\)/);
    expect(moved).toMatch(/setPinMoves\(\(n\) => n \+ 1\)/);
    const found = between('const onUseHereFound = ', 'const lookUpHere = ');
    expect(found).not.toMatch(/setPinMoves/);
  });

  it('SYC-871: while the lookup runs the start effect replaces no existing start', () => {
    const run = between('const onUseHere = async', '/** A new photo, a retake');
    expect(run).toMatch(/setUseHereRunning\(true\)/);
    // Only the run that is still current clears it: an old photo's lookup ending late changes nothing.
    expect(run).toMatch(/finally \{\s*if \(sheetRunRef\.current === id\) sheetRunRef\.current = null;\s*if \(useHereActiveRef\.current === id\) \{\s*useHereActiveRef\.current = null;\s*setUseHereRunning\(false\);/);
    const effect = between('React.useEffect(() => {\n    if (!photo || !pickSource) return;', 'const onMapMoved = ');
    expect(effect).toMatch(/if \(useHereRunning && mapStart\) return;/);
    expect(effect).toMatch(/\}, \[[^\]]*useHereRunning[^\]]*\]\);/);
  });

  it('SYC-871: the map says location is off only where the screen does not already', () => {
    expect(source).toMatch(/offHelpShown=\{locationAsk === 'off-native' \|\| locationAsk === 'off-web'\}/);
  });

  // SYC-871: "Did you see the cat here?". The rules are tested by value in
  // usePlaceCheck.test.tsx; here, that the screen asks before it sends.
  it('SYC-871: Check for matches goes through the question, never straight to submit', () => {
    expect(source).toMatch(
      /const placeCheck = usePlaceCheck\(\{\s*photo,\s*start: mapStart,\s*touched: mapTouched,\s*send: submit,\s*markTouched: \(\) => setMapTouched\(true\),\s*\}\);/,
    );
    expect(source).toMatch(/onPress=\{placeCheck\.check\}/);
    expect(source).not.toMatch(/onPress=\{submit\}/);
  });

  it('SYC-871: the question runs the map\'s lookup, one at a time, and says why in its own words', () => {
    const sheet = between('{placeCheck.open && (', '{/* SYC-42: quiet');
    expect(sheet).toMatch(/<PlaceCheckSheet/);
    expect(sheet).toMatch(/busy=\{useHereRunning\}/);
    expect(sheet).toMatch(/onUseHere=\{\(\) => onUseHere\(true\)\}/);
    expect(sheet).toMatch(/onYes=\{placeCheck\.yes\}/);
    expect(sheet).toMatch(/onClose=\{closePlaceCheck\}/);
    // The spotter placed the pin, or has location off: "we couldn't find you" would be untrue.
    expect(sheet).toMatch(/pinChosenByYou=\{[^}]*locationAsk === 'link'[^}]*'off-native'[^}]*'off-web'/);
  });

  it('SYC-871: closing the question drops a lookup the question started, and frees the map\'s button', () => {
    expect(source).toMatch(/dropped: lookupsDropped,/);
    const drop = between('const dropSheetLookup = ', '/** A new photo, a retake');
    expect(drop).toMatch(/setLookupsDropped\(\(n\) => n \+ 1\)/);
    expect(drop).toMatch(/useHereActiveRef\.current = null/);
    expect(drop).toMatch(/setUseHereRunning\(false\)/);
    const sheet = between('{placeCheck.open && (', '{/* SYC-42: quiet');
    expect(sheet).toMatch(/onUseHere=\{\(\) => onUseHere\(true\)\}/);
    expect(sheet).toMatch(/onClose=\{closePlaceCheck\}/);
    expect(between('const closePlaceCheck = ', 'return (')).toMatch(/dropSheetLookup\(\);\s*placeCheck\.close\(\)/);
  });

  it('SYC-871: New spot uses SpotMap, and no other screen does', () => {
    expect(source).not.toMatch(/<LocationPicker/);
    expect(source).toMatch(/import \{ SpotMap \} from '@\/components\/SpotMap'/);
  });
});
