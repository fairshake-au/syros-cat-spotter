---
ticket: SYC-870
kind: plan
title: Build plan for the user-testing fixes
revision: Draft 1
stage: approved
approved: 2026-12-17T16:32Z
date: 2026-12-17
page: https://claude.ai/artifact/AwC7LNg39nR9LZmNhR5hZ6
source: docs/superpowers/plans/2026-12-17-user-testing-fixes.md
summary: >
  Three pull requests, one after another: the Home squares, then the map, then
  your photo full screen. Each is tested and reviewed, and waits for your word
  before it merges.
---

## 0. What you are asked to approve

Approved by Samuel on the plan page, 17 Dec 2026, 16:32 UTC.

Nothing to choose here. Approve this and the build starts with the Home squares; the design you approved doesn't change. Sections 1 to 3 say what each pull request delivers. The rest is for the builders.

### Already settled, not open

- **What gets built?** The design you approved on 17 Dec 2026, with both recommended options: [User-testing fixes](https://claude.ai/artifact/G1fYPAVADfzDM7gGjkSCkn).
- **How is it built?** "After plan approval, build subagent-driven unless he says otherwise." (Your standing instructions.)

## 1. Pull request 1: Home squares (SYC-869)

**What you get:** Spotted, First finds and Badges open what they count.

### Task 1. The First finds count leaves merged cats out

- Change `artifacts/api-server/src/lib/catHelpers.ts`, `getProfileStats`: count through `liveCats({ n }, { where: eq(catsTable.discovererDeviceId, deviceId) })`. The team desk still gets 0.
- Leave `lib/badges/stats.ts` and the leaderboard's `uniqueCatsSql` alone. Badge progress and the leaderboard can therefore show one more than the square when a cat has been merged.
- Test first, in the api-server suite: `first finds leaves out a cat merged into another`. A spotter discovers two cats, one is merged into the other, and `uniqueCatsDiscovered` is 1. A second case undoes the merge and expects 2.
- Skills: ponytail.

### Task 2. Two new filters in the cat-alogue

- Change `artifacts/cat-spotter/lib/spotted.ts`: `CatalogueFilter` gains `'spotted'` and `'firstFinds'`.
- `effectiveFilter(filter, { hasCollectionData, spotterCode })` falls back to `'all'` for `spotted` and `notSpotted` without collection data, and for `firstFinds` without a spotter code.
- `catalogueMatches` gains `spotterCode?: string` in its arguments and `discovererSpotterCode?: string | null` on the cat. `firstFinds` is true only when both are present and equal.
- `catalogueEmptyKey` returns `filterSpottedEmpty` or `filterFirstFindsEmpty` when that list is empty and nothing is typed in search.
- Change `app/(tabs)/cats.tsx`: the chips sit straight after All, in the order Spotted, First finds. Read `filter` from `useLocalSearchParams`, apply it, clear the search box, then `router.setParams({ filter: undefined })`, as `profile.tsx` does for `tab`. Ignore any value that isn't `spotted` or `firstFinds`.
- Wait for the profile before falling back, so a tap on a cold start still lands on the right list.
- Tests, in `lib/__tests__/spotted.test.ts` and `CataloguePage.spotted.test.tsx`: a desk cat with no code never matches; the list length equals the count; the same parameter sent twice sets the filter both times; an unknown value shows All.

### Task 3. The squares become buttons

- Change `components/purropolis/StatTile.tsx`: optional `onPress` and `accessibilityHint`. With `onPress` it is a button with a chevron. Without it, nothing changes.
- Change `app/(tabs)/index.tsx`: Spotted goes to `/cats?filter=spotted`, First finds to `/cats?filter=firstFinds`, Badges to `/profile?tab=badges`. They work while the numbers show a dash.
- Tests, in `StatTile.test.tsx` and `HomeScreen.spotted.test.tsx`: each square's role, spoken label and destination, and the shared label size still fits at 375px.

## 2. Pull request 2: the map (SYC-871)

**What you get:** the pin starts where you are now, a button to refresh it, a full-screen map, and one question when the pin is still on our Ermoupoli guess.

### Task 4. One way to look up a fresh position

- Change `lib/currentPosition.ts`. It gains `getFreshPosition(): Promise<FreshPosition>`, where `FreshPosition` is `{ kind: 'ok'; coords: Coords; at: number } | { kind: 'off' } | { kind: 'notFound' }`. `at` is the position's own time.
- It never shows the phone's permission box: not granted gives `off`. High accuracy on both platforms, `maximumAge: 0` on the web, and a 15 second cap.
- A position older than one minute when it arrives counts as `notFound`.
- `getCurrentCoords` (used when claiming a cat) keeps its behaviour.
- `context/LocationContext.tsx` gains `coordsAt: number | null`, set with `coords` from the position's own time, and asks for high accuracy. `coords` is never cleared.
- Tests: refused, timed out, stale and good answers on both platforms; `coords` keeps its value while a fresh lookup runs.

### Task 5. Where the pin starts

- Change `lib/mapStart.ts`. `ReadyMapStart.origin` becomes `'phone' | 'last' | 'town'`, and `phone` gains `ageMs: number | null`.
- A position up to 60,000 ms old is `phone` at once. Otherwise wait up to `MAP_START_WAIT_MS` (4,000). After that, a position under 5 minutes old and on Syros is `last`; anything else is `town`.
- `nextMapStart`: a `phone` answer replaces `last` or `town` until the pin is touched. Nothing replaces `phone`. `needsHelpCoords` still holds back only an untouched `town`.
- Change `app/(tabs)/spot.tsx`: on each new photo with location allowed and no current position, call `getFreshPosition`. Tie the answer to that photo, so one for an earlier photo is dropped.
- Update `spotMapStart.test.ts`, which checks the old call's exact text.
- Tests: ages of 59, 61, 299 and 301 seconds; an old position off Syros; a second photo taken elsewhere; a late answer before and after the pin is moved; a late answer for a discarded photo.

### Task 6. The button and the full-screen map

- Create `components/SpotMap.tsx`. It wraps `LocationPicker` with **Use where I am now**, an expand button, and the full-screen view with Done.
- Props: `latitude`, `longitude`, `onChange`, `onUseHere(): Promise<'ok' | 'off' | 'notFound'>`, `pinColor`, `style`.
- `onUseHere` lives in `spot.tsx`. If location was never asked for, it calls `askAndLocate()` first, because the tap is the spotter asking. Then it calls `getFreshPosition` and makes the result a `phone` start, even if the pin had been moved.
- `off` shows how to turn location on: Open Settings on a phone, the existing `mapLocOffWeb` line on the website. `notFound` shows `mapLocNotFound`. The pin stays put in both.
- The website picker's own button for when the map can't load uses `getFreshPosition` too, so it stays in step.
- Only one map is mounted at a time. Opening and closing full screen carries the pin across, and Done keeps it.
- Tests: the pin survives opening and closing; a failed lookup leaves the pin alone; a double tap makes one lookup; the phone's back button closes full screen.

### Task 7. "Did you see the cat here?"

- Add to `lib/mapStart.ts`: `shouldAskPlace(start: ReadyMapStart | null, touched: boolean): boolean`, true only for an untouched `town` start.
- Create `components/PlaceCheckSheet.tsx` with three buttons: Move the pin, Use where I am now, and Yes, it was here.
- It shows before anything is sent or saved, online and offline. Yes sets the pin as touched and sends. Use where I am now moves the pin, closes the sheet and waits for another tap on Check for matches. Move the pin closes the sheet. If the pin still hasn't moved at the next tap, it asks again.
- Tests: nothing is sent or queued before an answer; Yes sends once; after Yes a late position doesn't move the pin, and "This cat needs help" carries it.

## 3. Pull request 3: your photo, full screen (SYC-870)

**What you get:** tap your photo anywhere in a new spot to open and zoom it, the two cats side by side on the match screen, and your photo inside the ear question.

### Task 8. Zoom in the full-screen view

- Create `components/ZoomablePhoto.tsx` with props `children` and `resetKey`. Pinch, double-tap, drag, and + and − buttons. Scale runs from 1 to 5, and the photo can't be dragged off the screen.
- Build it from the official gesture-handler guide, with the gesture root inside the pop-up, which Android needs.
- Change `components/PhotoViewer.tsx` to take `photos: ViewerPhoto[]` and `initialIndex`. `ViewerPhoto` is `{ key: string; label: string; url?: string; uri?: string; base64?: string }`. `date` and `byline` become optional. More than one photo shows Previous and Next.
- Move its existing callers, `SightingPhotos.tsx` and `app/cat/[id].tsx`, to the new props. The report link keeps working.
- Put the sums in `lib/photoZoom.ts`: `clampScale(n: number): number` and `clampOffset(offset, scale, box)`.
- Tests: the sums, the buttons by keyboard, Escape closes, and zoom resets on the next photo. Pinch itself is checked in the simulator.
- Skills: source-driven-development, vercel-react-native-skills.

### Task 9. Keep every photo of the spot until you leave

- Change `lib/pendingPhotos.ts`:
  - `reviewPhotoKey(sightingId: number, role?: 'first' | 'face' | 'body')`. The cover keeps `review-<id>`; the others add the role.
  - `keepReviewPhotos(sightingId, photos: { role?, uri, base64? }[]): Promise<void>`
  - `listReviewPhotos(sightingId): Promise<{ role?, uri: string }[]>`
  - `deleteReviewPhoto(sightingId)` removes all four.
- Change `spot.tsx`: an online spot saves its other photos as well as its cover.
- Change `app/review.tsx`, `finishAndInvalidate`: copy a queued spot's photos first, then `remove(localId)`. If a copy fails, still remove, and show no photo. Delete the copies when the screen closes after a result.
- The "not a cat" and already-handled endings delete straight away, as now.
- "Delete my data" and the seven-day clean-up already match on `review-`. Prove that with a test for the new names.
- Tests, on native and web stores: the photo is there after finishing and gone after leaving, for a spot sent at once and one sent later; the queued item is gone as soon as the spot is finished; a failed copy doesn't stop the finish.

### Task 10. Open your photo from every screen, and compare side by side

- Create `components/OpenablePhoto.tsx`: a photo with the expand mark that opens `PhotoViewer`. Use it on New spot, the match screen, "We couldn't check this photo", naming a new cat, and the result screen.
- Match screen: each suggestion shows your photo and the cat's photo, equal in size. The large copy at the top goes. The name, match percentage, reason and button stay.
- `SightingQuestions` gains `yourPhoto?: React.ReactNode`, shown under the clipped-ear example, on New cat registered and Sighting confirmed. The ear question isn't asked every time, so when it's missing the photo sits above the questions instead.
- Tests: each of those screens opens the viewer; three suggestions give three pairs; with no stored photo, no empty frame shows.

## 4. Rules for every task

- Test first. Run the new test, see it fail, write the code, see it pass, then commit. **Commit after each task**, and note what's done and what's next in `CHECKPOINT.md`, which stays out of the pull request.
- No new packages and no database change.
- New wording goes in English, Greek and French in `lib/i18n.ts`. Use "spotter" and "cat guardian". Greek for cats avoids assuming the cat's sex.
- One session owns `lib/i18n.ts` at a time. Pull request [#382](https://github.com/fairshake-au/syros-cat-spotter/pull/382) (Greek cat-name wording) is an open draft that changes the same file. Whichever merges second brings main in and keeps both sets of wording.
- Each pull request starts from fresh `origin/main`, opens as a draft, and is marked ready once. A skipped check isn't a pass.
- The repo is public: no live cat photos, places or device codes in code, tests or screenshots.
- Test cat names use letters only. Run the app and api-server suites with the local esbuild workaround, and the type check without a pipe.
- Look at every changed screen at 390px and desktop width, in all three languages, and in the iPhone simulator for the map and photos.

### What is most likely to go wrong

- A position for an earlier photo lands on the next one. Task 5 pins it.
- A finished spot comes back, or its photo is never deleted. Task 9 pins both.
- The square is tapped before the numbers load. Task 2 pins it.
- A second tap sends the spot twice while the question is open. Task 7 pins it.
- Pinch does nothing on Android because the pop-up sits outside the gesture root. No automatic test can see this; Samuel's next test build does.

## 5. Model delegation

| Work | Model | Why | How it's checked |
|---|---|---|---|
| Tasks 1, 2, 3, 6, 7, 10 | Sonnet | Clear rules, ordinary screens | Tests and type check, then a review of each task by a second Sonnet agent |
| Tasks 5 and 9 | Sonnet | The rules are written out above | As above, plus breaking the code on purpose to see the named tests fail, because these faults would be silent |
| Tasks 4 and 8 | Sonnet | Follows the official guides | As above, plus a try in the simulator |
| Review of each whole pull request | Opus | Finds problems between tasks, such as location and photo timing | `/go-pr` review |
| Running the build | Sonnet | Handing out tasks and waiting is routine | You switch this session with `/model sonnet` |

Builders run one at a time, because all three pull requests touch the translation file and two touch New spot.

## 6. After each merge

- The ticket goes to Done with its pull request noted, and the next pull request starts.
- The website part goes live once you pull main in Replit and it's published. The app part reaches phones with the next test build.
- **Unchecked:** pinch zoom and position accuracy on a real iPhone and Android phone. Samuel checks these in that build.
