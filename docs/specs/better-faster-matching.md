---
ticket: SYC-873
kind: spec
title: Better, faster photo matching
revision: Draft 1
stage: draft
date: 2026-12-18
source: docs/specs/better-faster-matching.md
summary: >
  When a spotter sends a photo, the app suggests which known cat it might be. Today that check takes
  about 24 seconds and often suggests a different cat with a similar coat, at 70 to 97%. This spec
  first builds a test from real spots, then changes how the check looks at the cats and how it says
  how sure it is, and keeps only the changes that beat today's check on that test.
---

# Better, faster photo matching

## 0. What you are asked to decide

Six choices, all yours (your words on SYC-873, 18 Dec: "this is all for me to decide"). D1 sets the bar every other change must pass, so it matters most. D3 to D6 each name something the test will try; picking one means it is tried and kept only if it passes.

### D1. How much better must the new check be before it goes live?

- **(Recommended)** On the held-back half of the test, the check must show a wrong cat at most half as often as today's check does, show the right cat at least as often as today, and answer in under 8 seconds on the server with 10 cats nearby (today 14.7 s).
  - Good: Clear numbers, measured against today's check on the same photos, so "better" can't be argued.
  - Risk: With few photos of the same cat twice, "at least as often" rests on small counts (see §4). A real gain of one or two cats could be noise.
  - Also changes: If nothing passes, nothing ships, and the spec comes back to you with what the test found.
- Any change that does better than today on both wrong and right cats goes live, however small the gain, with no time limit.
  - Good: Every real gain ships.
  - Risk: A one-photo gain may be luck, and a slower check could ship.
  - Also changes: The 8-second target is dropped.
- A fixed bar: at most 1 wrong suggestion in every 10 spots of a new cat, and the right cat shown in at least 8 of 10 spots of a known cat, whatever today scores.
  - Good: Says plainly what "good" means for a spotter.
  - Risk: May be out of reach with this model and these photos, so nothing ships for a long time.
  - Also changes: The same as the first option if nothing passes.

### D2. How does a suggestion say how sure the app is?

- **(Recommended)** Words instead of a percentage. "Looks like the same cat" when the check judges it the same cat, "Could be this cat" when it can't tell. A cat it judges different is never shown.
  - Good: A spotter is no longer told "92% match" for a different cat. "Could be" invites a careful look.
  - Risk: Spotters lose a number to compare two suggestions by. More spots may go to "None of these" if the check says "can't tell" often.
  - Also changes: The 0.4 cut-off you chose to keep on 3 Oct is replaced by the check's own verdict. The team's match record still keeps a score for each cat, so the launch measures keep working. New words go in English, Greek and French.
- Keep the percentage, worked out as now, and raise the cut-off to whatever the test shows works best.
  - Good: No change to the screen or the translations.
  - Risk: The test on SYC-873 found wrong and right cats overlapping from 70% up, so a new cut-off may hide right cats as well as wrong ones.
  - Also changes: Your 3 Oct choice is updated with the new figure.
- Words and the percentage together.
  - Good: Both kinds of spotter get what they like.
  - Risk: Two signals can disagree on screen ("Could be" at 88%), which is confusing.
  - Also changes: Same as the first option, plus the tag keeps its number.

### D3. Should the check compare close-ups of the cats?

- **(Recommended)** Yes. The check first finds the cat in each photo and cuts out a close-up, and compares close-ups. Each known cat's close-up is made once and kept, so only the new photo's close-up adds to the wait.
  - Good: The cat fills the picture the check sees, instead of being a few dozen dots in a street scene. Smaller pictures also send faster.
  - Risk: Finding the cat is one more short step for the new photo (about 1 to 2 seconds, estimate). If it cuts badly (a tail cut off, the wrong animal), the compare is worse.
  - Also changes: A new stored close-up per cat photo, kept and removed with that photo (removing a photo removes its close-up). The close-ups are team-only and never shown in the app.
- Use the face and body photos spotters already add when they exist, and no cutting.
  - Good: No new step and nothing new stored.
  - Risk: Most spots and most known cats have only one photo, so most checks don't change.
  - Also changes: Nothing else.
- No close-ups: whole photos, as today.
  - Good: The simplest.
  - Risk: The likeliest cause of wrong cats stays.
  - Also changes: Nothing else.

### D4. How many photos of each known cat does the check look at?

- **(Recommended)** Up to two: its main photo and its newest clear spot, as close-ups.
  - Good: A second look catches a cat whose main photo is old, dark or far away.
  - Risk: Up to 20 known-cat pictures instead of 10, which slows the check unless close-ups (D3) and less thinking (D5) make up for it.
  - Also changes: The test tries one and two, and keeps two only if it passes D1's time limit.
- One, as today.
  - Good: Fastest.
  - Risk: A bad main photo still means a bad compare.
  - Also changes: Nothing else.
- Up to three.
  - Good: The best chance to see the cat from the right side.
  - Risk: Up to 30 pictures, very likely over 8 seconds.
  - Also changes: The same as two.

### D5. May the check think less and see smaller photos, if the test shows that costs nothing?

- **(Recommended)** Yes. The test tries a lower thinking level and photos of about 1024 pixels on the long side, and keeps whatever is fastest while still passing D1.
  - Good: Likely the biggest saving of time. Today the check thinks as long as it likes, and is sent photos twice the size it uses (estimate).
  - Risk: Thinking less may make the check worse in ways a small test misses.
  - Also changes: The colour reader shares the model but not these settings, so it doesn't change.
- No. Keep thinking and photo size as they are, and make only the safe speed fixes in §2.
  - Good: No risk to accuracy from speed changes.
  - Risk: The check stays at around 15 seconds on the server, unless close-ups help.
  - Also changes: D1's 8-second limit would probably fail; you'd be asked again.
- Always use the lowest thinking level and small photos.
  - Good: The fastest check.
  - Risk: Ships a speed change the test may show makes matching worse.
  - Also changes: D1's accuracy bar no longer applies to this change.

### D6. Should the check skip known cats whose coat colour is clearly different?

- **(Recommended)** No, not in this change. Most wrong suggestions had a similar coat, so skipping different colours wouldn't stop them.
  - Good: No risk of skipping the right cat because its colour was misread (at night, say).
  - Risk: The check still spends time on cats that are obviously different.
  - Also changes: Nothing else.
- Yes. A known cat whose stored colour clearly differs from the new photo's is left out before the compare.
  - Good: Fewer cats to compare, so a faster check.
  - Risk: A misread colour hides the right cat, and the spotter only finds it with "Find it yourself".
  - Also changes: The new photo's colour has to be read first, which is one more step.

### Already settled, not open

- **Which cats are compared?** Up to the 10 nearest live cats within 500 m, on exact positions. (DECISIONS.md Part 2h, 30 Sep 2026.)
- **The 0.4 cut-off.** "Keep 0.4 for now and revisit once there's real matching data from about 100 resolved sightings." (Samuel, 3 Oct 2026, quoted in `routes/sightings.ts`.) D2 reopens it.
- **What a hidden cat reveals.** A cat under the cut-off is never sent to the phone at all, and suggestions are never ordered by distance. (DECISIONS.md Part 2h, §6.3 point 3.) This stays whatever D2 decides.
- **A check that fails or takes too long.** Cut off after 30 seconds; the spotter sees "couldn't check" with Check again. (SYC-503 D3, 21 Oct 2026.)
- **The match screen layout.** "Each suggestion shows your photo and that cat's photo side by side, both the same size." (Samuel, on the spec page, 17 Dec 2026.)
- **The "is it a cat?" question in the same check.** Rewritten by SYC-866, spec approved 18 Nov 2026 ("D3 A otherwise good to go"). This build comes after it.
- **No questions for Syros Cats.** "It doesn't need questions for Jacky or Susan, this is all for me to decide." (Samuel, SYC-873, 18 Dec 2026.)

## 1. What's wrong today

From live spots #58 to #81 (read-only, 17 Dec, on SYC-873) and the code on main. Full detail: `docs/specs/photo-matching-findings.md`.

- **Wrong cats.** 11 checks showed a suggestion. Spotters accepted 2 (99% and 97%) and turned down 9 (70% to 97%). Most of the 9 are clearly different cats with a similar coat.
- **Slow.** With 10 cats nearby the phone waited 24.0 s and the server took 14.7 s. With none, 5.8 s and 4.0 s.
- **Why, from the code:**
  - One AI call does all the work, and it is most of the server's time: about 4 s with no cats, then about 1 s per cat.
  - The model thinks without a limit, and the thinking time isn't logged.
  - Every photo goes at up to 2048 px, although the model looks at about 1024 (estimate).
  - Both sides are whole scenes, often with a small cat, and each known cat has one photo.
  - The question asks for a likelihood number, number first, with no request for differences and no "can't tell".
  - The model has to count up to 13 unlabelled pictures to know which cat is which.
  - The 10 cats' photos are read from the database one at a time.

## 2. Safe fixes, made first

These change nothing a spotter sees and can't make matching worse, so they don't need the test to pass.

- Read the 10 cats' photos in one database query, not ten.
- Log, for every check, how long the model took and how much it thought, in the server log and the team-only match record, with which version of the check answered. Today only the whole server time is kept.

## 3. Changes the test decides

Each is tried on the test (§4) and kept only if the check with it passes D1.

- **Each picture labelled where it appears.** A short line naming the cat goes just before each of its pictures, instead of one list at the start. Tried in every version, since it only removes a way to mix cats up.
- **A new question.** For each known cat the check first lists what differs and what matches (coat pattern, face, ears, tail, any marks), then gives a verdict: same cat, different cat, or can't tell. Under D2's recommended option the verdict decides what the spotter sees. The score kept in the team's record comes from the verdict.
- **Close-ups** (D3), **two photos per known cat** (D4), **less thinking and smaller photos** (D5), **colour skip** (D6), as decided.

## 4. The test

Built from real spots, in the way SYC-866's photo test was (`scripts/photoCheckEval.ts`), and run in Replit because the AI keys are only there. Read-only: it changes nothing in the app.

- **What counts as the right answer.** Where each spot is filed now, after any move or merge by the team, and checked by Claude by eye. A pair that rests only on a spotter accepting a suggestion, with nothing else to back it, is checked by eye like the rest. Pairs even a person can't call are left out, as in SYC-866.
- **Two kinds of case.**
  - A spot of a cat that was already known: the check should show that cat.
  - The first spot of a new cat: the check should show no cat at all. Today's wrong suggestions are this kind.
- **Replayed as it was.** Each spot is compared with the cats that were within 500 m when it was taken, using their photos from before it, never its own.
- **Fair.** The set is fixed by rule before the first run. Half is held back; changes are tuned on the other half, and the pass or fail is run once on the held-back half. Each case runs 3 times and the worst answer counts. Today's check runs on the same set.
- **Printed:** case numbers and answers only. Never a photo, a name or a position (the repo is public).

**Unchecked:** how many spots of an already-known cat exist. Claude counts them in Replit first. If there are fewer than 20, you'll be asked to photograph a few cats you know, as you did for SYC-866.

## 5. How it gets built and checked

- **First:** SYC-866 part B, which rewrites the same AI call, merges. This build starts from it.
- **PR 1:** the safe fixes in §2. Adds two columns to the team's match record (database migration, one owner session named in the build brief).
- **PR 2:** the test script, read-only. You pull main in Replit's Git pane; Claude runs it there and reports.
- **PR 3:** the winning changes, and the screen wording if D2 changes it (translation file: one owner session). Only if the test passes D1.
- Each PR opens as a draft, with the affected tests run locally first. Code tests use a mocked model, as today: they check the request's shape (labels before pictures, close-ups, photo size, thinking level), the verdict reader, what reaches the phone, and that a hidden cat still never appears.
- After release, the launch measures and the new log show the live wrong-cat rate and wait. If either is worse than the test promised, the old check comes back with one setting.

**Unchecked:** whether PR 3 lands before the post-launch hold (14 Jan 2027). It fixes a reported bug, but it is larger than polish, so it needs your word if it falls inside the hold.

## 6. Not in this change

- **Sending the photo while the spotter places the pin**, to cut the upload out of the wait. It changes the send and the save-for-later flow, so it waits for the new log to show how much of the 9 s on the phone is upload. Filed as its own ticket.
- **Changing the 500 m or 10-cat limits.** Settled in Part 2h.
- **A different AI provider.** Only OpenAI models are available through Replit's proxy today (unchecked whether that has changed).

## 7. Skills for this build

- **ponytail** (starts itself): keeps each PR the smallest change that does the job.
- **source-driven-development** (starts itself): the thinking-level and image-size settings are new to this app, so they are built from OpenAI's own documentation.
- **silent-failure-hunter** and **pr-test-analyzer** also match, but `/go-pr` doesn't run them here because this repo isn't set up for them.
