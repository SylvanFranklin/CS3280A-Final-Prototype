# CS3280A Final Prototype

A responsive, dependency-free web implementation of the [SmartData Figma prototype](https://www.figma.com/design/t4Hz0ljptZgoKoKmxncXAU/GD5---SmartData-Prototype?node-id=0-1). It explores a coach-facing interface for team and athlete insights.

## Run locally

Open `index.html` in a modern browser, or serve the folder with `python3 -m http.server 8000` and visit <http://localhost:8000>. No installation or build step is required.

## Prototype scope

Sign in with any valid email and a password of 6+ characters (or single sign-on). There is no real authentication service. All athlete data is generated sample data and should not be used for real decisions.

- **Per-athlete data.** `data.js` generates a day-by-day season (Aug 10 – Nov 3, 2026) for all 52 Varsity and JV athletes from a seed of each name: GPS workload, heart-rate zones, insole left/right balance, weekly force-plate tests, sleep, HRV, resting HR and wellness. Matches, rest days, injuries (Out/Modified) and an unsynced device are reflected in the data.
- **Computed flags.** Flags aren't hard-coded: SmartData compares each athlete's last 7 days with her own normal (Aug 10 – Sep 20) using per-metric rules. A few athletes have scripted storylines (e.g. Amelia Hall's left-leg compensation after a right hamstring strain) that push them outside that range.
- **Agent analysis.** Built from each flagged athlete's own numbers, with three "Why" findings that link to the matching trend, and recommended steps that can be added to her plan, dismissed, or given feedback.
- **Plans and notes** are per athlete, with confirmation and undo, a plan page, session logging, and custom steps. Plans, notes, reviews and new teams save in the browser (Menu → Reset demo data clears them).
- **Agent chat** keeps the player or team context it was opened from. It answers from the sample data with simple rules; it does not call an AI service.
- **URL routing.** Every page has its own address (`#/varsity/p/amelia-hall/analysis`), so browser back, refresh and bookmarks work.

## Files

- `data.js`: sample data generator, metric definitions and flag logic
- `app.js`: pages, routing, Agent analysis and chat, plans and notes
- `styles.css`: styles
