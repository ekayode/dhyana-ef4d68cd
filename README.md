# dhyana Studios

A daily meditation app, installable from the home screen. (It began as "Seven Pools".) Practices: The Rising (`signature`, the signature sit: up through all seven chakras, root to crown, in one sit), the seven chakras (one pool per weekday, from Aang's seven chakras with Guru Pathik), Yoga Nidra, Mindful meditation (id `kriya`, following Isha Kriya), Metta, a Vipassana-style body scan, So Hum and Trataka. Each practice has its own cycle (for example 90 days of Mindful meditation) and tracks the days you've sat. Every sit earns karma points (more for streaks, weekly goals and trying new practices) and counts toward 25 badges for streaks, months of practice, totals and exploring. Both are worked out from the sit history each time, so they match the calendar; the rules are `KARMA`, `LEVELS` and `BADGES` in `app.js`.

## Files

- `content/days.json`: the seven chakras (days, breaths, questions, seals).
- `content/daily.json`: the Today tab's quotes and intentions, one per day in a fixed rotation. Add or edit entries freely.
- `content/practices.json` and `content/practices/<id>.json`: every other practice. Each file holds its facts, cycles, the steps for Guided and No guidance, and every spoken line. An optional `pace` (`pause`, `stretch`, `gap`, `slower`) slows a practice's delivery: the app lengthens the pauses inside each recording as it loads and spaces lines evenly; Yoga Nidra uses it. Steps marked `flex` stretch or shrink when someone picks a different time (5 min to 2 hours); the rest keep their length. A new practice is a new file plus its id in `practices.json` and in `PRACTICES` in `sw.js`.
- Easy start (top of Home): choose a preferred 5, 10, or 20 minutes, then tap a feeling or "Surprise me". The app picks a suitable sit for the time of day and displays its actual length; breathwork stays at 5 minutes or its lower limit, and the app avoids repeating the most recent pick where alternatives exist. The choices are `EASY` in `app.js`, by feeling and part of the day.
- `app.js`: screens, session timing, bells, breath tones and voice cues. Guided openings are time-aware and use the existing recorded voice where available. See `lib/guru-context.js` and [the engineering handoff](HANDOFF.md).
- `images/studio.jpg`: crop of Dhyana’s Sound room mood study.
- `styles.css`, `index.html`, `brand.css`: layout and shared brand.
- `manifest.webmanifest`, `sw.js`, `icons/`: what makes it installable and work offline. `swift tools/icon.swift` redraws the icon on macOS.
- `content/breathwork.json`: the Breathwork library, 28 exercises that each run as a whole sit. Each has its `pattern` of phases as `[type, seconds, label]` (type is `in`, `out`, `hold`, `holdout`, `pump` or `free`; a `left` or `right` label also picks the nostril cue), written details, the goals it suits (`tags`), its technique (`tech`), where it works (`where`) and an optional `max` number of minutes. The Filters sheet is `BW_FILTERS` in `app.js`. Each also has an `intro`, the guru's spoken introduction (what it is, what it helps, how to do it), played before the breathing when guidance is on. The breath cues reuse the ones already recorded, so a new exercise needs only its intro recorded (`node tools/voice.mjs record <voiceId>` picks it up).
- `audio/`: the voice recordings (ElevenLabs, designed voice "Guru Pathik", model Eleven v4), listed in `audio/clips.json`.
- `tools/voice.mjs`: records the spoken lines. Run it with no arguments for help.

## Changing what the voice says

Edit the `say` and `common` lines in `content/days.json`, or the `say` (and `days[].say`) lines in a practice file, then re-record. Only changed lines are re-recorded:

```bash
node tools/voice.mjs record DJEpQQM0TKKRXElYuZUn
```

### Variety

Any line `x` can have variants `x__2`, `x__3`… next to it in the same file. Each sit picks one, only from recorded ones once recordings exist, and avoids the ones used in the last few sits, so a second or third sit on the same day sounds different. On top of that, decided afresh each sit (shared lines are in `common` in `content/days.json`):

- `tod_<morning|midday|afternoon|evening|night>*`: selected by device-local time and daily temperament. Morning uses the daily intention; afternoon/evening/night use an appropriate recorded reflection, not a morning task. A repeat morning sit can leave the daily intention on screen.
- `posture*`: the full posture or hands instruction at the start, and `posture_soft*` (`posture_lying*` for Yoga Nidra) as a nudge a few minutes in; either, both or neither. Practices that teach their own posture (`"posture": "taught"`, and the chakras) only get the later nudge.
- `in_d`, `in_e`, `out_d`, `out_e`: breath cues where the guru breathes audibly (`[inhales slowly]`, `[exhales slowly]`, `[sighs]` are Eleven v4 audio tags), used now and then among the plain ones.
- `bye_<time of day>*`: selected at the end of each guided session, even if the period changed during it.

### Silence and check-ins

The guru talks for at most about a quarter of each section and stays quiet for the rest. A step with `"tend": [keys]` also gets a few unscheduled check-ins spread through its silences: the practice's own imagery or reflection (its `tend` keys, e.g. `brow_see`), `back*` (return to the breath), `body*` / `posture_soft*` (shoulders, jaw, neck, spine, hands; `body_lying*` / `posture_lying*` for Yoga Nidra), and `comfort*` (adjust if something aches). They keep at least 20 seconds of quiet around every line (more in longer steps), never push a step's speech past 25%, thin out as a long sit goes on, are each said at most once a sit, and are only used once recorded. A line written `"~key"` is a second thought: dropped when a short session leaves no room for it, and about half the time swapped for a check-in when the step is already full. Yoga Nidra and the teaching steps (posture, learning the mantra, the counted Aaah) keep their own pacing.

Every practice has a short beginner breathing step (`warmup`, or its own breath step) before the main practice.

The full script is about 16,500 characters (chakras about 3,900, the other practices about 12,500). Lines without a recording fall back to the device's own voice.

After changing any file, bump `VERSION` in `sw.js` so phones pick up the update.

## Engineering handoff

See [HANDOFF.md](HANDOFF.md) for the architecture, local testing, iOS packaging, and the proposed incremental module boundaries. Run `npm test` for the guru-context tests.

## Run locally

```bash
python3 -m http.server 8765
```

Then open http://127.0.0.1:8765.

## Install on iPhone

Host the folder on any HTTPS static host (GitHub Pages, Netlify, Cloudflare Pages). Open the URL in Safari, tap Share, then Add to Home Screen.

## Moving to native later

`content/days.json` is the source of truth and can be bundled straight into a SwiftUI app. Port these pieces:

- `SEGS` in `app.js`: the six-step template (durations, spoken lines).
- `tick()` / `phaseIdx()`: the pacing loop for breath patterns.
- `bell()` / `tone()`: synthesized sine tones (AVAudioEngine), and `say()` (AVSpeechSynthesizer).

What native adds: audio and timing that keep running with the phone locked (background audio mode).


## The Practice Circle

Open **Progress → The Practice Circle** or the menu shortcut. Weekly, monthly and yearly top-10 rankings use meditation minutes (not breathwork), logged yoga sessions and unique active days across logged practice types. All scores are self-reported. Sauna is not a competitive category. The existing manual Practice Together partner commitment is unchanged.

Sharing is private by default. Public sharing publishes a chosen display name and period-level aggregates to the community. Circle-only sharing publishes the same aggregates only to joined invite-only circles; private mode removes shared scores and names when the server confirms the save. Create and join circles with a private invitation code; owners can rotate their code or close their circle. Users can leave circles or delete their online profile without deleting local history.

The separate service is https://dhyana-practice-circle.delicatejay9.chatgpt.site. The client uses an anonymous, randomly generated per-device credential stored outside the ordinary practice-history backup; it is not linked to a sign-in account. Clearing browser data or switching devices will not recover the online profile. No raw practice history is sent. The leaderboard is internet-dependent and reports unavailable rather than displaying fabricated or stale standings.

## Next iOS build and account sync

The next native build includes Practice Circle (PR #3) via shared web assets. Run `npm ci`, `npm test` and `npm run ios:sync` before building/signing in Xcode. Packaging validates referenced local assets and confirms the native bundle matches source, including both Practice Circle modules; `npm run ios:verify` can recheck the Capacitor copy. Native iOS verification and distribution still require an authorized Apple/Xcode build; the web release does not update installed apps.

Cross-device progress and circle membership are mandatory for the user-account release, not available in the current anonymous device-specific implementation. See [account sync architecture and release checks](docs/account-progress-sync.md) and [tracking issue #4](https://github.com/ekayode/dhyana-ef4d68cd/issues/4). Private sync and public sharing remain separate choices.
