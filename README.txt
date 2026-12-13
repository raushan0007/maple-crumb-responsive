Maple & Crumb: a starter for the responsive design mission.

Maple & Crumb is a bakery whose website was built years ago for a laptop screen. You and your
AI coding agent (Claude Code, Codex, Cursor or similar) make it work on a phone, a tablet and a laptop.
The Screen Console shows the site at any width, outlines in red whatever gets cut off, and checks
the site against the design decisions you make. Its Next step box always says what to do now.

Start it (or ask your agent to start it), then open the link it prints in Chrome:
  npm start            (or: node tools/server.js)
It opens http://localhost:4817/console/ unless that port is busy. Leave it running while you work.

Files:
- site/            The bakery website. This is what you and your agent change.
- original/        The website as it was when you started, so the console can show before and after.
                   Don't change it.
- design.json      Your design decisions. You set them in the console's Your design tab, or here.
- console/         The Screen Console. Its latest results are saved in console/state.json.
- tools/server.js  Serves the site and the console, and saves your design.
- tools/status.js  Prints the console's latest results for your agent: npm run status
- AGENTS.md        Instructions your coding agent reads: it builds your design and fixes the checks you
                   ask it to, but leaves the design decisions to you. CLAUDE.md points Claude Code to it.

design.json, if you'd rather edit it by hand:
  "phoneLinks":   for each link, "visible" (always on screen), "menu" (in the ☰ menu)
                  or "hidden" (left off phones). Laptops always show every link.
  "visibleLinksPosition": "top" or "bottom", for where the always-visible links sit on phones.
  "breakpoint":   the width in pixels where the full row of links takes over, like 900.
  "menuCard":     for Description, Allergens, Size, Price and Baked on: "card" (shown on the card),
                  "tap" (behind a tap) or "hidden" (left off phones). Item is always on the card.
  "why":          a sentence or two on why you chose this.

Requirements: Node.js 18 or newer (your coding agent can install it) and Chrome. No packages, no API keys.

To share your work, drag the whole maple-crumb-starter folder onto Netlify Drop
(https://app.netlify.com/drop). The link opens the console in read-only mode, with the checks
running live, and your site is at /site/index.html on the same link.
