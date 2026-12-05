# CS3280A Final Prototype

A responsive, dependency-free web implementation of the [SmartData Figma prototype](https://www.figma.com/design/t4Hz0ljptZgoKoKmxncXAU/GD5---SmartData-Prototype?node-id=0-1). It explores a coach-facing interface for team and athlete insights.

## Run locally

Open `index.html` in a modern browser, or serve the folder with `python3 -m http.server 8000` and visit <http://localhost:8000>. No installation or build step is required.

## Prototype scope

Sign in with any email and password, or choose the single sign-on button. Both enter the demo; there is no authentication service. Navigate through team selection, dashboard, roster, flags, team and player trends, analysis, search, and the agent overlay. Search, filters, notes, and plan actions work locally; notes and plan changes persist in the browser. The agent returns predefined demo responses and does not call an AI service. All data is illustrative and should not be used for real athlete decisions.

The Figma file links every player to Amelia Hall's example profile and every trend in each category to a shared detail screen. The app identifies those shared examples when displaying them. Both team choices follow the original prototype's shared dashboard and roster data.

## Figma connection map

- Login → team selection; team selection → dashboard, menu, agent, or login.
- Dashboard → roster, flags, team trends, team trend detail, player profile, search, menu, and agent.
- Team trends → team trend detail; flags and roster → player profile.
- Player profile → player trends, player trend detail, and analysis; analysis → player trend detail and agent.
- Player trends → player trend detail; trend details return to their respective trend lists.
- Menu → dashboard, teams, roster, flags, team trends, agent, and login; search → player profile or roster; agent → flags.

Page 2 of the Figma file is empty. Some visible controls in the design have no prototype connection; the app supplies local demo behavior where practical.
