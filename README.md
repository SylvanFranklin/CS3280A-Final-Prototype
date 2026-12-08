# CS3280A Final Prototype

A responsive, dependency-free web implementation of the [SmartData Figma prototype](https://www.figma.com/design/t4Hz0ljptZgoKoKmxncXAU/GD5---SmartData-Prototype?node-id=0-1). It explores a coach-facing interface for team and athlete insights.

## Run locally

Open `index.html` in a modern browser, or serve the folder with `python3 -m http.server 8000` and visit <http://localhost:8000>. No installation or build step is required.

## Prototype scope

Sign in with any valid email and a password of 6+ characters (or single sign-on). There is no real authentication service. All athlete data is generated sample data and should not be used for real decisions.

- **Per-athlete data.** `data.js` generates a day-by-day season (Aug 10 – Nov 3, 2026) for all 52 Varsity and JV athletes from a seed of each name: GPS workload, heart-rate zones, insole left/right balance, weekly force-plate tests, sleep, HRV, resting HR and wellness. Matches, rest days, injuries (Out/Modified) and an unsynced device are reflected in the data.
- **Computed flags.** Flags aren't hard-coded: SmartData compares each athlete's last 7 days with her own normal (Aug 10 – Sep 20) using per-metric rules. A few athletes have scripted storylines (e.g. Amelia Hall's left-leg compensation after a right hamstring strain) that push them outside that range.
- **Agent analysis.** One page per flagged athlete: the Agent's take with the flagged number, direction and confidence; the three highest-ranked possible causes, each with its number and a "See the data" link; an on-page chat that already has the athlete in context; and a plan column with recommended steps (owner, "Why this helps", re-check date), "Add all", her current restrictions and the next check-in. When an athlete keeps some data private, the cause that needs it shows as "Can't check", confidence drops and the page lists what was not used.
- **Trend pages.** Each trend has an Agent's read in plain language, suggested questions, "Copy summary" and "Download data (CSV)", and a row of related trends. A flagged trend has an "Analyze this flag" button that opens the Agent analysis. Trend cards carry a category icon and state the averaging window, so a card and its drill-down show the same number.
- **Data sharing.** Team equipment and the morning check-in are always shared. Overnight wearable data (sleep, HRV, resting HR, recovery) is opt-in per metric. Most athletes share all of it, five share none, and two flagged athletes share part: Jordan Ellis (no sleep or recovery score) and Sofia Marchetti (sleep only). See their "Sharing & athlete view" tab, trends and Agent analysis.
- **Notifications.** The bell lists data syncs, re-checks that are due and staff messages. Flags stay on the dashboard and Flags page.
- **Navigation.** The dashboard has an "All teams" back link, the team pill switches teams, and the menu button is labeled.
- **Plans and notes** are per athlete, with confirmation and undo, a plan page, session logging, and custom steps. Plans, notes, reviews and new teams save in the browser (Menu → Reset demo data clears them).
- **Agent chat** keeps the player or team context it was opened from. It answers from the sample data with simple rules; it does not call an AI service.
- **URL routing.** Every page has its own address (`#/varsity/p/amelia-hall/analysis`), so browser back, refresh and bookmarks work.

## Files

- `data.js`: sample data generator, metric definitions and flag logic
- `app.js`: pages, routing, Agent analysis and chat, plans and notes
- `styles.css`: styles
