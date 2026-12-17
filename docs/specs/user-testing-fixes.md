---
ticket: SYC-870
kind: spec
title: User-testing fixes for Home, photos and the map
revision: Draft 1
stage: approved
approved: 2026-12-17T15:32Z
date: 2026-12-17
page: https://claude.ai/artifact/G1fYPAVADfzDM7gGjkSCkn
source: docs/specs/user-testing-fixes.md
summary: >
  The three squares on Home open what they count. You can open your photo full
  screen and zoom in at every step of a new spot. The map pin uses where you are
  now, with a button to refresh it and a full-screen map.
---

## 0. What you are asked to decide

Approved by Samuel on the spec page, 17 Dec 2026, 15:32 UTC, with both recommended options.

Two things need you. The pictures for them are in §3 (D1) and §2 (D2). The first changes something you approved on 14 October for library photos and on 24 October for camera photos: that a spotter can send the pin without moving it from Ermoupoli.

### D1. What happens when the app couldn't find the spotter and they haven't moved the pin from Ermoupoli?

- **(Recommended)** The app asks once, "Did you see the cat here?", with Move the pin, Use where I am now, and Yes, it was here.
  - Good: Nobody is stuck, and a cat is no longer put in the middle of town by accident.
  - Risk: One extra tap for spotters whose cat really was there.
  - Also changes: The rule you approved becomes "can be sent once the spotter says it's right", for camera and library photos alike. After "Yes, it was here", the pin stays put.
- Nothing changes: the spotter can send the untouched pin without being asked.
  - Good: The fewest taps.
  - Risk: More cats end up in the wrong place. Five live spots sit exactly on this pin, and three of them created Seabreeze, Pickle and Comet (live data, 17 Dec; whether anyone left it there on purpose is unchecked).
  - Also changes: The photo check keeps comparing those spots with cats near the town centre, wherever the cat really was.
- The spotter must move the pin before they can check for matches.
  - Good: An untouched pin is never sent.
  - Risk: A spotter who really is at that spot has to nudge the map for no reason, and may not see why the button is off.
  - Also changes: This ends the rule that the button is always available once the map shows.

### D2. How should the match screen show the two cats?

- **(Recommended)** Each suggestion shows your photo and that cat's photo side by side, both the same size.
  - Good: You compare the two cats without scrolling, and two suggestions fit on most phones. The app never shows more than three.
  - Risk: Each photo is about half the screen wide, so fine detail needs a tap to open it.
  - Also changes: The large copy of your photo at the top goes, because it is now in every suggestion.
- Your photo stays at the top, and each suggestion shows one photo across the full width.
  - Good: The biggest photos before you tap anything.
  - Risk: With two or three suggestions, your own photo scrolls off the screen while you compare.
  - Also changes: The screen gets longer, and "None of these" moves further down.

### Already settled, not open

- **D1: What happens when the app couldn't find the spotter and they haven't moved the pin from Ermoupoli?** "The app asks once, "Did you see the cat here?", with Move the pin, Use where I am now, and Yes, it was here." (Samuel, on the spec page, 17 Dec 2026.)
- **D2: How should the match screen show the two cats?** "Each suggestion shows your photo and that cat's photo side by side, both the same size." (Samuel, on the spec page, 17 Dec 2026.)
- **Where do the squares go?** Spotted and First finds go to "the cat-alogue to a list of all of my spots/first finds respectively", and Badges to "the badges screen". (Samuel, 17 Dec 2026.)
- **Does the map get a button and a full-screen view?** "At a minimum it needs an extra button", and "users need to be able to expand the map to full screen". (Samuel, 17 Dec 2026.)
- **When does the app ask for location?** "Location is asked at the first camera photo, explained first." Nothing here asks earlier. (DECISIONS.md, 24 Oct 2026.)
- **Is a full spec needed?** No: "Write the one-pager". (Samuel, 17 Dec 2026.)

## 1. Home squares (SYC-869)

![Home, and the cat-alogue after tapping Spotted. Names and numbers are examples.](user-testing-fixes/home.jpg)

- Each square becomes a button with a small arrow.
- The cat-alogue gets two new filters, **Spotted** and **First finds**, after All. The squares open it with the right one chosen, and anyone can tap them there too.
- The lists show cats, so a cat you spotted three times appears once. That is what the numbers on Home already count.
- Once both have loaded, the number on the square equals the length of its list. Today First finds still counts a cat that was later merged into another, so that count will leave merged cats out. Badges already earned don't change.
- With no first finds yet, the list says so in one friendly line.
- If the app can't load your numbers, the squares still open the cat-alogue, showing all cats.

## 2. Your photo, full screen (SYC-870)

![New spot, and the photo opened and zoomed in](user-testing-fixes/photo.jpg)

- One full-screen photo view is used everywhere. Pinch, double-tap or the + and − buttons zoom in, and you drag to move around. On the website the buttons also work from the keyboard.
- It opens from your photo on New spot, on the match screen, on "We couldn't check this photo", while naming a new cat, and on the result screen. It also opens from each suggested cat's photo. Photos on a cat's own page get the same zoom.
- If you added face or body photos, you can step through all of them.
- **New cat registered** shows your photo inside the ear question, under the existing example of a clipped ear. The "Sighting confirmed" screen does the same.
- Today the app deletes your photo from the phone as soon as the spot is finished. It will keep a copy until you leave that screen. If the app closes first, the clean-up that already exists deletes the copy after seven days.

![The two layouts. The match percentages are examples.](user-testing-fixes/match.jpg)

![New cat registered. The clipped-ear example is left out of this drawing.](user-testing-fixes/newcat.jpg)

## 3. The map (SYC-871)

![The map's new buttons, and the map full screen](user-testing-fixes/map.jpg)

- **A fresh position for each photo.** A position counts as current for one minute. After that the app looks again when you take a photo. The map waits up to 4 seconds, as it does now when it has no position.
- If nothing arrives in time, the map starts at your last position if it is under 5 minutes old and on Syros, and otherwise in Ermoupoli. A position that arrives late still moves the pin, unless you have already moved it.
- The app asks the phone for its more precise position. Today it asks for one that is only good to about 100 m.
- **Use where I am now** sits on the map and always looks up a new position and moves the pin there, even if you had moved it. If location is off, it says so and how to turn it on.
- **Full-screen map:** the same pin and button, with more room. Done keeps the pin where you left it.

![The question, shown over the New spot screen](user-testing-fixes/check.jpg)

## 4. Not in this piece

- Framing cat-alogue photos around the cat (SYC-872), and better, faster matching (SYC-873). Each gets its own spec.
- Owners saying "this is my cat" on the new-cat screen (SYC-868), which you said can come later.
- Moving the live cats that are in the wrong place. That waits for you to say where you saw them.

## 5. Added beyond what you asked for

- The question about an unmoved Ermoupoli pin (D1).
- The more precise position from the phone.
- Stepping through the face and body photos in the full-screen view.
- The same zoom on a cat's own page.

## 6. How it gets built and checked

- Three pull requests, one after another because they share the translation file: Home squares, then the map, then photos. New wording goes in English, Greek and French.
- No new packages and no database change. The only server change is the First finds count.
- Automatic tests cover: list length matches the square, including a merged cat; a second photo taken elsewhere gets the new position; a late position never moves a pin the spotter moved; your photo is still there on the result screen, then gone after you leave, for spots sent at once and spots sent later; and a second tap on the same square sets the filter again.
- Each screen is checked at phone and desktop width. Pinch zoom and location are also checked in the iPhone simulator.

**Unchecked:** pinch zoom and position accuracy on a real iPhone and a real Android phone. Samuel checks these in the next test build.

### Notes for the builder

- First finds are the cats whose `discovererSpotterCode` equals the profile's `spotterCode`. Cats added by the Syros Cats desk have none, so they never appear.
- The fresh position is a separate value with its own time. Don't clear the shared `coords`: Home and the cat-alogue reload the whole list when it changes.
- `nextMapStart` never replaces a start that came from the phone. A start from the last position needs its own origin, which a late fix can replace until the pin is moved or confirmed.
- The button must not accept a cached position. Website and apps use one shared way to look it up, including the website's existing button for when the map can't load.
- "Yes, it was here" counts as the spotter placing the pin, for matching and for "This cat needs help".
- On finishing, copy a queued spot's photo to the `review-<sightingId>` key that online spots already use, then remove the queued item as now. Delete the copy on leaving. Keeping the queued item instead could bring a finished spot back.
- The cat-alogue tab stays open in the background, so tapping the same square twice must set the filter both times.

## 7. Skills for this build

- **ponytail** (starts itself): keeps each change small.
- **vercel-react-native-skills** (starts itself): rules for phone-app screens and gestures.
- **source-driven-development** (starts itself): pinch zoom inside a pop-up is new to this app, so it is built from the official guide.
- **silent-failure-hunter** and **pr-test-analyzer** also match, but `/go-pr` doesn't run them here because this repo isn't set up for them.
