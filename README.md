# CS3280A Final Prototype

A responsive, dependency-free web implementation of the [SmartData Figma prototype](https://www.figma.com/design/t4Hz0ljptZgoKoKmxncXAU/GD5---SmartData-Prototype?node-id=0-1). It explores a coach-facing interface for team and athlete insights.

## Run locally

Open `web/index.html` in a modern browser, or serve the folder with `python3 -m http.server 8090 --directory web` and visit <http://localhost:8090>. No installation or build step is required.

On the tailnet, the site and the model are at <https://mbp.tailb2728e.ts.net/> (see [Live Agent](#live-agent-qwen4)). The native iOS app is in `ios/` (see [iOS app](#ios-app)).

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
- **Agent chat** keeps the player or team context it was opened from. Qwen4 answers from a text snapshot of that athlete or team (`web/llm.js`). If the model is not reachable, simple rules answer from the sample data, and the answer says so.
- **URL routing.** Every page has its own address (`#/varsity/p/amelia-hall/analysis`), so browser back, refresh and bookmarks work.

## Live Agent (Qwen4)

Qwen4 (`Qwen4-35B-A3B-oQ4e-mtp`) runs in [oMLX](https://github.com/jundot/omlx) on the Mac "mbp". `tailscale serve` shares it on the tailnet only:

| URL | Goes to |
| --- | --- |
| `https://mbp.tailb2728e.ts.net/` | The website (`serve/server.py` on 127.0.0.1:8090, launchd, no-cache) |
| `https://mbp.tailb2728e.ts.net/v1` | oMLX, OpenAI-compatible (127.0.0.1:8000) |

`serve/setup.sh` installs the launchd job and the two `tailscale serve` routes. Run it once; they stay after a restart. The website and the iOS app both call `POST /v1/chat/completions` with streaming and `enable_thinking: false`. Each request has a system prompt and a snapshot from `contextFor()` in `web/llm.js`: flags, the Agent analysis, every metric against her normal and the team average, plan and notes. Data an athlete does not share is left out.

oMLX's memory guard is set to `aggressive` in `~/.omlx/settings.json`. With Xcode and the Simulator open, the `balanced` tier rejected prompts. The first request after oMLX starts loads the model and takes about 25 seconds.

To use another server or model in the browser, run `localStorage.setItem('smartdata-llm', JSON.stringify({ base: 'https://host/v1', model: 'name' }))`. Use `{ off: true }` to show the rule-based answers only.

## iOS app

`ios/` is a native SwiftUI version of the prototype (iOS 18+). It runs the same `data.js`, `agent.js` and `llm.js` in JavaScriptCore, so the numbers, flags and Agent analysis match the website. The screens are native SwiftUI with Swift Charts. The Agent chat streams from the same Qwen4 endpoint; set the server in the app's Settings.

```sh
cd ios && xcodegen && open SmartData.xcodeproj
```

The phone must be on the tailnet (Tailscale app) to reach the model.

## Files

- `web/data.js`: sample data generator, metric definitions and flag logic
- `web/agent.js`: Agent analysis engine
- `web/llm.js`: Qwen4 client, system prompt and context snapshot
- `web/app.js`: pages, routing, Agent analysis and chat, plans and notes
- `web/styles.css`: styles
- `serve/`: launchd job and `tailscale serve` setup
- `ios/`: SwiftUI app
