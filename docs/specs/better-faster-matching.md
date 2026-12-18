---
ticket: SYC-873
kind: spec
title: Better, faster photo matching
revision: Draft 1
stage: reviewed
date: 2026-12-18
source: docs/specs/better-faster-matching.md
page: https://claude.ai/artifact/2BppvHb1VoVbhwQfFHZ6kY
summary: >
  When a spotter sends a photo, the app suggests which known cat it might be. Today that check takes
  about 24 seconds and often suggests a different cat with a similar coat, at 70 to 97%. This spec
  first builds a test from real spots, then changes how the check looks at the cats and how it says
  how sure it is, and keeps only the changes that beat today's check on that test.
---

# Better, faster photo matching

## 0. What you are asked to decide

Seven choices, all yours (your words on SYC-873, 18 Dec: "this is all for me to decide"). D1 sets the bar every change must pass. D3 to D6 each name something the test will try: picking it means it is tried, and kept only if it passes D1.

### D1. How much better must the new check be before it goes live?

- **(Recommended)** On the held-back half of the test, the check must show a wrong cat at most half as often as today's check, show the right cat at least as often as today, and answer in under 8 seconds on the server with 10 cats nearby (today 14.7 s).
  - Good: Clear numbers, measured against today's check on the same photos, so "better" can't be argued.
  - Risk: With few spots of a cat seen twice, "at least as often" rests on small counts (see §5), so a gain of one or two cats could be luck. The time is measured in Replit, which may differ from the live app.
  - Also changes: If nothing passes, nothing ships, and the spec comes back to you with what the test found.
- Any change that does better than today on both wrong and right cats goes live, however small the gain, with no time limit.
  - Good: Every real gain ships.
  - Risk: A one-photo gain may be luck, and a slower check could ship.
  - Also changes: The 8-second target is dropped.
- A fixed bar: at most 1 wrong suggestion in every 10 spots of a new cat, and the right cat shown in at least 8 of every 10 spots of a known cat, whatever today scores.
  - Good: Says plainly what "good" means for a spotter.
  - Risk: May be out of reach with this model and these photos, so nothing ships for a long time.
  - Also changes: The same as the first option if nothing passes.

### D2. How does a suggestion say how sure the app is?

- **(Recommended)** Words instead of a percentage. "Looks like the same cat" when the check judges it the same cat, and "Could be this cat" when it can't tell. A cat it judges different is never shown.
  - Good: A spotter is no longer told "92% match" for a different cat, and "Could be" invites a careful look.
  - Risk: Spotters lose a number to compare suggestions by. A "Could be" cat is shown with its name although the check isn't sure. DECISIONS.md Part 2h says a low-confidence cat must not be sent with its name, so this option reads "can't tell" as confident enough to show.
  - Also changes: The 0.4 cut-off you chose to keep on 3 Oct is replaced by the check's verdict. Phones that haven't updated still show a percentage (§4). New words go in English, Greek and French.
- Words, but only "Looks like the same cat". A cat the check can't call is not shown.
  - Good: Only cats the check is sure of are named, which keeps Part 2h exactly as written.
  - Risk: More spotters land on "new cat" for a cat that is already known, so duplicates grow and the team has more to join up.
  - Also changes: The same as the first option, with one wording instead of two.
- Keep the percentage, worked out as now, and raise the cut-off to whatever the test shows works best.
  - Good: No change to the screen or the translations.
  - Risk: Wrong and right cats overlapped from 70% up on 17 Dec, so a higher cut-off may hide right cats as well as wrong ones.
  - Also changes: Your 3 Oct choice is updated with the new figure.

### D3. Should the check compare close-ups of the cats?

- **(Recommended)** Close-ups of the known cats only. Each known cat's photo gets a close-up made once, ahead of time, so the spotter's wait doesn't grow. The new photo is sent whole.
  - Good: Each known cat fills its picture instead of being a few dozen dots in a street scene, and close-ups send faster.
  - Risk: The new photo can still show a small cat. A bad cut (tail missing, the wrong animal) makes that cat's compare worse.
  - Also changes: A close-up is stored with each cat photo, team-only, never shown in the app. It follows every rule for its photo: a hidden photo's close-up is never used, and removing a photo removes its close-up in the same step.
- Close-ups of both. The new photo's close-up is made while the spotter waits.
  - Good: Both sides compared at their best.
  - Risk: One more AI step for the new photo. A one-photo AI call took about 4 seconds on 17 Dec, so this could cost several seconds unless D5's lower thinking level makes it quicker.
  - Also changes: The same as the first option.
- No close-ups: whole photos, as today.
  - Good: Nothing new stored.
  - Risk: The likeliest cause of wrong cats stays.
  - Also changes: Nothing else.

### D4. How many photos of each known cat does the check look at?

- **(Recommended)** Up to two: its main photo and its newest clear spot, as close-ups. "Clear" means the check said a cat was in it, it isn't hidden or removed, and the spot is still filed under that cat.
  - Good: A second look catches a cat whose main photo is old, dark or far away.
  - Risk: Up to 20 known-cat pictures instead of 10, which is slower unless D3, D5 or D6 make up for it.
  - Also changes: The test tries one and two, and keeps two only if it passes D1's time limit.
- One, as today.
  - Good: Fastest.
  - Risk: A bad main photo still means a bad compare.
  - Also changes: Nothing else.
- Up to three.
  - Good: The best chance of seeing the cat from the right side.
  - Risk: Up to 30 pictures, very likely over 8 seconds.
  - Also changes: The same as two.

### D5. May the check think less and see smaller photos?

- **(Recommended)** Yes, if the test shows it costs nothing. The model thinks privately before it answers; today it may think as long as it likes, and is sent photos at 2048 pixels. The test tries a lower thinking level and smaller photos (the 640-pixel versions the app already keeps, and 1024 pixels), and keeps the fastest that still passes D1.
  - Good: Likely the biggest saving of time.
  - Risk: Thinking less may make the check worse in ways a small test misses.
  - Also changes: Nothing for the colour reader, which shares the model but has its own call.
- No. Keep thinking and photo size as they are.
  - Good: No risk to accuracy from speed changes.
  - Risk: The check stays at around 15 seconds on the server, unless D3 or D6 help.
  - Also changes: D1's 8-second limit would probably fail, and you'd be asked again.
- Always use the lowest thinking level and the 640-pixel photos.
  - Good: The fastest check.
  - Risk: Ships a speed change the test may show makes matching worse.
  - Also changes: D1's accuracy bar no longer applies to this change.

### D6. Should the check narrow the 10 nearby cats down before comparing?

- **(Recommended)** Yes, by fingerprint. The server already makes a "fingerprint" of each cat photo for the team's Find from a photo. It picks the 5 nearby cats whose fingerprints look closest, and only those go to the AI.
  - Good: Half the pictures, so a faster check, with no new AI step (the fingerprint runs on our own server).
  - Risk: If the right cat's fingerprint isn't among the closest 5, it is never compared, and the spotter has to find it with "Find it yourself". The test measures how often.
  - Also changes: The cats left out still count as compared in the team's record, so a hand pick of one is counted as the check's miss, not a distance miss.
- Yes, by coat colour. A cat whose stored colour clearly differs from the new photo's is left out.
  - Good: Fewer cats to compare.
  - Risk: Most wrong suggestions had a similar coat, so this saves time but not mistakes. A colour misread at night hides the right cat. The new photo's colour must be read first, one more AI step.
  - Also changes: The same record rule as above.
- No. All 10 nearby cats are compared, as today.
  - Good: The right cat is never left out before the compare.
  - Risk: The slowest check.
  - Also changes: Nothing else.

### D7. Should the phone start sending the photo before the spotter presses the button?

- **(Recommended)** Not in this change. About 9 of the 24 seconds pass on the phone's side (shrinking the photo on mobile data, the upload, the reply), but how much is the upload isn't known yet. It goes to its own ticket (SYC-883), decided once the new log (§3) shows how much of those 9 seconds is the upload.
  - Good: This change stays about the check itself, and the 9 seconds are measured before anything is built.
  - Risk: The phone's share of the wait stays until SYC-883 is built.
  - Also changes: Nothing else.
- Yes, in this change. The photo starts uploading as soon as it is taken, while the spotter places the pin. The check runs when they press the button.
  - Good: The upload no longer adds to the wait.
  - Risk: A bigger change to the send and the save-for-later flow, with photos sent for spots that are then abandoned.
  - Also changes: The server keeps an unfinished upload for a short time and deletes it if no spot follows.

### Already settled, not open

- **Which cats are compared?** Up to the 10 nearest live cats within 500 m, on exact positions. (DECISIONS.md Part 2h, 30 Sep 2026.) D6 narrows these, it never adds others.
- **The 0.4 cut-off.** "Keep 0.4 for now and revisit once there's real matching data from about 100 resolved sightings." (Samuel, 3 Oct 2026, quoted in `routes/sightings.ts`.) D2 reopens it.
- **What a hidden cat reveals.** "Low-confidence candidates must not return a cat's id or name, and the response must never order or label candidates by true distance." (DECISIONS.md Part 2h, §6.3 point 3.) D2's first option reads "can't tell" as shown; the other two keep this exactly.
- **How long the spotter waits at most.** "The spotter waits at most about 30 seconds before the 'couldn't check' screen." (Samuel, 21 Oct 2026, SYC-503.) Every step of the new check shares that one 30 seconds.
- **The match screen layout.** "Each suggestion shows your photo and that cat's photo side by side, both the same size." (Samuel, on the spec page, 17 Dec 2026.)
- **The "is it a cat?" question in the same check.** Rewritten by SYC-866, spec approved 18 Nov 2026 ("D3 A otherwise good to go"). This build comes after it.
- **No questions for Syros Cats.** "It doesn't need questions for Jacky or Susan, this is all for me to decide." (Samuel, SYC-873, 18 Dec 2026.)

## 1. What's wrong today

From live spots #58 to #81 (read-only, 17 Dec, on SYC-873) and the code on main. Full detail: `docs/specs/photo-matching-findings.md`.

- **Wrong cats.** 11 checks showed a suggestion. Spotters accepted 2 (99% and 97%) and turned down 9 (70% to 97%). Most of the 9 are clearly different cats with a similar coat.
- **Slow.** With 10 cats nearby the phone waited 24.0 s and the server took 14.7 s. With none, 5.8 s and 4.0 s.
- **Why, from the code:**
  - One AI call does the comparing. The server takes about 4 s with no cats and about 1 s more per cat, so that call is very likely most of its time (inferred from those figures; the call itself isn't timed in the record today).
  - The model thinks without a limit, and the thinking isn't logged.
  - Every photo goes at up to 2048 px, although under OpenAI's published image rules the model looks at about 1024 (unchecked for this model).
  - Both sides are whole scenes, often with a small cat, and each known cat has one photo.
  - The question asks for a likelihood number, number first, with no request for differences and no "can't tell".
  - The model has to count up to 13 unlabelled pictures to know which cat is which.
  - The 10 cats' photos are read from the database one at a time.

## 2. What the spotter sees

- Under D2's first option, each suggestion's tag reads "Looks like the same cat" or "Could be this cat" instead of "92% match". The same-cat ones come first.
- The grey line under each suggestion keeps one short sentence from the check, naming what matches (for example "Same white patch on the nose"). The list of differences the check writes is for the team's record only.
- Nothing else on the screen changes.

## 3. Safe fixes, made first

These change nothing a spotter sees and can't make matching worse, so they don't need the test.

- Read the 10 cats' photos in one database query, not ten.
- Record, for every check, how long the AI took, how much it thought, and which version of the check answered, in the server log and the team's match record (inside the record's existing list of suggestions where it fits).
- **Unchecked:** whether Replit's AI proxy accepts a thinking level and reports thinking time. Claude checks in Replit before the test; if it doesn't, D5 is only about photo size.
- Count, in the launch measures, checks where a suggestion was shown and the spotter turned it down (chose a new cat or picked another). Today the measures can't tell this apart, so a rise after release would go unseen.

## 4. How it works behind the screen

- **Each picture labelled where it appears.** A short line naming the cat goes just before each of its pictures, instead of one list at the start.
- **A new question.** For each known cat the check lists what matches and what differs (coat pattern, face, ears, tail, any marks), then gives a verdict: same cat, different cat, or can't tell, plus how sure it is from 0 to 1.
- **The score kept stays a number.** It is the check's own 0 to 1, held to 0.4 or more for "same" and "can't tell", and under 0.4 for "different". So everything that reads the score today agrees with the verdict: what is shown, a replayed answer, and "suggested" versus "picked by hand" in the team's record.
- **Phones that haven't updated.** The app has no over-the-air updates. The answer keeps its percentage, from that score, and adds the verdict. An updated app shows words; an older one still shows a percentage. The API's description of a suggestion gains the verdict.
- **Find from a photo** (the team's search) keeps today's question and its own 0.8 and 0.5 bands. Only the spotter's check changes.
- **One 30-second limit** covers the whole check, however many steps it has.
- **Going back.** One server setting switches back to today's check. Updated phones then show a percentage again, because the answer has no verdict.

## 5. The test

Built from real spots in the way SYC-866's photo test was (`scripts/photoCheckEval.ts`), and run in Replit because the AI keys are only there. Read-only: it changes nothing in the app.

- **Two kinds of case.**
  - A spot of a cat that was already known: the check should show that cat.
  - The first spot of a new cat: the check should show no cat. Today's wrong suggestions are this kind.
- **The right answer.** Where each spot is filed now, after any move or merge by the team. Where the team has confirmed or corrected a match, that settles it. Claude checks the rest by eye. Any pair Claude can't call goes to you on one sheet, as photos side by side, and those hard cases are scored and reported separately rather than left out.
- **How a check is scored.** A wrong cat shown counts as a wrong suggestion, even if the right cat is shown too. The right cat counts as shown if it is anywhere in the suggestions.
- **Replayed as it was.** Each spot is compared with the cats within 500 m when it was taken, using their photos from before it, never its own.
- **Fair.** The set is fixed by rule before the first run and split in half by cat, so no cat is in both halves. Changes are tuned on one half; the pass or fail runs once on the other. Each case runs 3 times and the worst answer counts. Today's check runs on the same set.
- **Printed:** case numbers and answers only. Never a photo, a name or a position (the repo is public).

**Unchecked:** how many spots of an already-known cat exist. Claude counts them in Replit first. If there are fewer than 20, you'll be asked to photograph a few cats you know, as you did for SYC-866.

**Unchecked:** whether the database keeps enough history (where cats were, and moves and merges by date) to replay each spot exactly as it was. Claude checks this first; where it doesn't, the test uses today's positions and says so.

## 6. How it gets built and checked

- **First:** SYC-866 part B, which rewrites the same AI call and adds its own database change, merges. This build starts from it.
- **PR 1:** the safe fixes in §3. Any database change is ordered after SYC-866's by the migration owner named in the build brief.
- **PR 2:** the test script, read-only. You pull main in Replit's Git pane; Claude runs it there and reports.
- **PR 3:** the winning changes, the close-ups (if D3), and the screen wording (if D2 changes it; translation file, one owner session). Only if the test passes D1.
- Each PR opens as a draft, with the affected tests run locally first. Code tests use a mocked model, as today. They check the labels before each picture, the close-ups and their privacy rules, photo size and thinking level, the verdict reader and the score rule, what reaches old and new phones, that a hidden cat still never appears, and that the 30 seconds covers the whole check.
- After release, the new count in §3 shows how often spotters turn suggestions down. If it rises above what the test promised, the setting in §4 switches back.

**Unchecked:** whether PR 3 lands before the post-launch hold (14 Jan 2027). It fixes a reported bug, but it is larger than polish, so it needs your word if it falls inside the hold.

## 7. Not in this change

- **Changing the 500 m or 10-cat limits.** Settled in Part 2h.
- **A different AI provider.** Only OpenAI models are offered through Replit's proxy today (unchecked whether that has changed).
- **Find from a photo's own question** (§4). It can follow once the spotter's check has proved itself.

## 8. Skills for this build

- **ponytail** (starts itself): keeps each PR the smallest change that does the job.
- **source-driven-development** (starts itself): the thinking-level and image settings are new to this app, so they are built from OpenAI's own documentation.
- **silent-failure-hunter** and **pr-test-analyzer** also match, but `/go-pr` doesn't run them here because this repo isn't set up for them.

## 9. Review record

| # | Finding | Severity | What changed |
|---|---|---|---|
| R1 | The score is read by what is shown, a replayed answer, the "suggested" label and the phone, not by the launch measures as the draft said. | Blocker | §4 keeps a number held to the verdict's side of 0.4, so every reader agrees. |
| R2 | Find from a photo also calls the check and ranks by score. | Blocker | §4: it keeps today's question and bands. |
| R3 | The close-up step was unspecified: what finds the cat, when, where it's stored, privacy rules. | Blocker | D3 rewritten: known-cat close-ups made ahead of time, following their photo's hide and remove rules; the new photo's close-up is its own option with its real cost. |
| R4 | Extra steps could each take 30 seconds, breaking the 30-second promise. | Important | §4 and Already settled: one 30 seconds for the whole check. |
| R5 | Phones without the update would show a made-up percentage; no API change; rollback overstated. | Important | §4: the answer keeps a percentage and adds the verdict; going back explained. |
| R6 | The launch measures can't see a shown-and-turned-down suggestion, so the after-release check couldn't work. | Important | §3 adds that count; §6 uses it. |
| R7 | Test design: Claude judging by eye, hard pairs dropped, halves leaking by cat, history unchecked, mixed results undefined. | Important | §5: team records first, hard pairs to you and reported, split by cat, history marked unchecked, scoring defined. |
| R8 | D2's first option clashes with Part 2h on naming low-confidence cats. | Important | Said plainly in D2, with an option that keeps Part 2h. |
| R9 | Speed options were narrowed: fingerprint shortlist, 640-pixel versions and early upload left out. | Important | D6 now offers the fingerprint; D5 includes 640 pixels; early upload is D7. |
| R10 | Unmarked facts: proxy support for thinking level, the inference about the AI's share, Replit timing. | Minor | Each marked in D1, D5 and §1. |
| R11 | Field count in PR 1, and migration order with SYC-866. | Minor | §3 and §6. |
| R12 | "Newest clear spot" undefined; a narrowed-out cat would be mislabelled a distance miss. | Minor | D4 defines it; D6 says narrowed-out cats count as compared. |
| R13 | The line under each suggestion wasn't specified. | Minor | §2. |
