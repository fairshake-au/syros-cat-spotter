# SYC-873 findings: why matching is slow and suggests the wrong cat

18 Dec 2026. Read from the code on main (4e001bad1) and the live figures already on SYC-873 (spots #58 to #81, read-only, 17 Dec). Production was not called for this. The AI keys exist only in Replit, so no model call was timed here; anything marked **estimate** comes from the code and the model provider's published image rules, not a measurement.

## How a check works today

1. The phone shrinks the first photo to 2048 px on its long side (1280 px on mobile data), and face or body photos to 2048 px, then sends them all in one request (`lib/prepareExtraPhoto.ts`, `app/(tabs)/spot.tsx` around line 1125).
2. The server checks each photo one at a time with sharp, re-saves it as a JPEG of at most 2048 px, and stores it in the database (`lib/spotPhotos.ts`, `lib/imageValidation.ts`).
3. It picks up to 10 live cats within 500 m, nearest first (`lib/candidateSelection.ts`).
4. It reads each of those cats' single main photo from the database, **one query at a time** (`routes/sightings.ts` lines 343 to 357).
5. It sends one request to the vision model (`gpt-5.6-terra` through Replit's OpenAI proxy) with the spot's photos and all the cats' photos, up to 13 images, at up to 2048 px each (`lib/matching.ts` matchCatPhoto).
6. The model returns a 0 to 1 "likelihood" for every cat. The server keeps the top 3 at 0.1 or more, and shows those at 0.4 or more as "97% match" tags (`components/MatchSuggestions.tsx`).

## Where the 24 seconds goes

| Part | Live figure (17 Dec) | What the code says |
|---|---|---|
| Phone waits, 10 cats nearby | 24.0 s | |
| Server, 10 cats nearby | 14.7 s | Server clock starts after the upload has arrived |
| Server, no cats nearby | 4.0 s | Still makes one model call, with only the spot's photo |
| Phone minus server | about 9 s (10 cats), 1.8 s (no cats) | Upload, shrinking on mobile data, reply |

- **The model call is most of the server's time.** With no cats it still takes about 4 s, and each extra cat adds about 1 s (from 4.0 s to 14.7 s for 10 cats). The database reads and photo checks can't account for 10 s.
- **The model is asked to think without a limit.** `callVision` sets no thinking level and allows 8,192 words of reply. `gpt-5.6-terra` is a thinking model, so it reasons privately before answering, and longer with more cats to compare. The usage log (`lib/aiUsage.ts`) records only total reply words, not thinking, so how much time thinking takes is unknown. **Estimate:** the biggest single cost.
- **Photos are sent bigger than the model uses.** Under OpenAI's published rules for detailed images, a photo is scaled to fit 2048 px and then to 768 px on its short side, so a 2048 × 1536 photo is seen at 1024 × 768. Sending it at 2048 px adds bytes for no detail (**estimate**, the rule is for OpenAI's earlier vision models; whether `gpt-5.6-terra` follows it is unchecked). Thirteen photos at roughly 0.5 to 0.9 MB each is about 6 to 12 MB of base64 per check from the server to the model.
- **The cats' photos are read one by one.** Ten round trips to the database, each carrying a whole photo. **Estimate:** under 1.5 s in all.
- **The 9 s on the phone's side** is the upload of 1 to 3 MB of photos, plus shrinking on mobile data. The gap is 9 s with 10 cats and 1.8 s without, but the upload is the same size either way, so the two groups were probably sent on different connections (unchecked). The phone's average covers only checks that reported a time.

## Why the wrong cat comes back confident

1. **The cat is often small in the photo.** Both the spot's photo and each known cat's main photo are whole scenes. At the 1024 × 768 the model sees, a cat across the street is a few dozen pixels.
2. **One photo per known cat**, its main photo, which may be old, far away or in different light.
3. **The question invites a high number.** The prompt asks for "the likelihood (0.0-1.0) that it is the SAME individual" and the answer puts the number before the one-sentence reason. Nothing asks the model to list differences, and "can't tell" isn't an allowed answer. A number from a language model isn't a measured probability: the 9 turned-down suggestions scored 0.70 to 0.97, the 2 accepted ones 0.97 and 0.99.
4. **The model has to count images to know which cat is which.** The text says "image 4 = cat id 12 ("Name")" for all cats in one line before any image; the images then follow with no label each. With up to 13 images, an off-by-one would attach one cat's score to its neighbour. Unchecked whether this happens, but nothing guards against it.
5. **Similar coats are common.** Most of the 9 wrong suggestions are clearly different cats with a similar coat. A colour reading already exists for each cat (`coatReading/reader.ts`, used by the picker's colour filter), but matching doesn't use it.
6. **Wrong pins pick the wrong 10 cats.** Fixed in part on 18 Dec by SYC-871 (a fresh, precise position for each photo).

The 0.4 cut-off can't fix this alone: wrong and right suggestions overlap from 0.70 up.

## Standing choices that bind the fix

- Up to the 10 nearest cats within 500 m, exact positions (DECISIONS.md Part 2h, 30 Sep 2026).
- Keep 0.4 and look again with about 100 resolved sightings (Samuel, 3 Oct 2026; comment in `routes/sightings.ts`).
- A cat under the cut-off is never returned to the phone at all, and suggestions are never ordered by distance (DECISIONS.md Part 2h, §6.3 point 3).
- A check is cut off after 30 s; a failed check says so and offers Check again (SYC-503 D3, 21 Oct 2026).
- The match screen shows the two photos side by side (D2, 17 Dec 2026).
- The matcher and the colour reader share one model name (`lib/visionModel.ts`); changing it changes the colour reader's version too.
- SYC-866 part B rewrites the cat question in this same model call (spec approved 18 Nov 2026), and its test script is the base this ticket's test set extends.
- No questions for Syros Cats: "this is all for me to decide" (Samuel, 18 Dec 2026).
