# dhyana Studios — Mide engineering handoff

## Run and verify

- Web preview: `python3 -m http.server 8765` (project root), then open `http://127.0.0.1:8765`.
- Pure logic and recorded-clip coverage: `npm test` (Node's built-in test runner, no dependencies).
- iOS: `npm ci`, `npm run ios:sync`, then open `ios/App/App.xcodeproj` in Xcode and build/sign for device. The native splash assets and web fallback use the same bundled font. The iOS build is not automatically updated by a web deployment.
- Deploy static web source using the existing GitHub Pages or Netlify configuration. `sw.js` caches the app shell and version must change whenever shipped web files change. `tools/www.mjs` copies the same web modules for Capacitor.

## Map of the code

| Path | Responsibility |
| --- | --- |
| `index.html`, `styles.css`, `brand.css` | Screens, layout and the shared House/Studios wordmark. |
| `lib/guru-context.js` | Pure local-time / mood selection, existing-voice clip IDs and late-day safeguards. |
| `app.js` | Session controller, UI, persistence, audio playback and timing. Calls the pure guru module, rather than embedding time-specific rules in the controller. |
| `content/` | Daily themes, practice scripts and session setups. |
| `audio/clips.json`, `audio/` | Recorded dialogue manifest and files. Existing voice only; don't change IDs or edit content without matching recordings. |
| `scenes.js`, `music.js` | Existing visual scenes and sound behavior. |
| `tests/guru-context.test.cjs` | Time boundaries, temperament distribution, recorded IDs, recent-clip selection, night overrides. |
| `tools/www.mjs`, `sw.js` | Capacitor packaging and offline web cache. |
| `ios/` | Native wrapper, launch assets and Xcode project. |

## Guru behavior

Local time is evaluated at beginning and end: morning 05:00–10:59, midday 11:00–13:59, afternoon 14:00–17:59, evening 18:00–20:59, night 21:00–04:59. Morning uses the original daily intention where applicable. Later sessions use recorded time-aware reflections, and evening/night replace known future-facing chakra/metta/kriya closing lines. The teacher's temperament is stable per local day (65% joyful, 20% neutral, 15% encouraging, on average), with non-repeating picks when alternatives exist. Mood is expressed through selection of the existing recordings, not a synthetic voice change. Guidance/voice preferences still apply, including silent sessions. The Today quote remains the same daily quote.

## Workflow and next steps

- Review and test a feature branch; merge to `main` only when ready. Keep existing production web and iOS packaging architecture instead of introducing a framework during handoff.
- Avoid a wholesale `app.js` rewrite. Next bounded extractions: progress/persistence, session scheduling, voice/audio queue, then view rendering. Retain localStorage keys to protect existing member history.
- Add a browser integration test for Begin/Pause/Resume/End, guided vs silent, breathwork, and background/resume on iPhone. Verify the native launch at multiple device sizes. These require a full checkout and iOS tooling; Node unit tests are not an iPhone playback test.
- No backend/auth changes or new services in this update. House is the separate private booking prototype; do not merge its data or identities into Studios without design review.
- Repository is currently public. Before handing off any new sensitive configuration, review repo visibility, API keys, and access. Never commit credentials or member records. Existing voice generation is documented in `README.md`; use the owner's configured voice workflow if new dialogue is commissioned.
