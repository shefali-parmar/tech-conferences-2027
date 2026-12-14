# Tech conferences 2027 map

An interactive world map of 40 in-person tech conferences in 2027, from CES in
Las Vegas to AI Expo Africa in Johannesburg. Built with TypeScript, Vite and d3,
to run as a Claude artifact.

## What it does

- **Map:** one pin per host city, with a count when a city hosts several events.
  Drag to pan, pinch or scroll to zoom, or use the +, − and ⟲ buttons.
- **Details:** tap a pin (or press Enter on it) to see each event's dates, topic,
  description, official website and the page the data came from.
- **List:** every conference in date order. Tapping a row zooms to its city.
- **Filters:** search by name, city or country; pick a month; toggle topics
  (AI, Cloud, Security, Web/JS, Dev tools, General). Map and list stay in sync.
- Light and dark mode follow the system setting. On phones the layout stacks
  and every control is at least 44px.

## Where the data comes from

The list was gathered on 12 December 2026 with Tavily's search tools (the
`tavily-list` skill). It is a snapshot, not live data: artifacts can't call
outside services, so the data is bundled into the page.

- `lists/Tech conferences 2027.md`: the full table, with the inclusion rule,
  sources, merges, what was left out and the known gaps.
- `src/data/conferences.json`: the same 40 rows that the app reads.

Rules for the list: in person, a tech topic, and 2027 dates plus a host city
stated on the page. The search stopped at the limit of 40, so it is not
every 2027 conference. Pin coordinates are city centres added by hand, not
venue locations. Grace Hopper Celebration India and AAMAS have no website link
because no page opened showed their official address.

## Design notes

- The world outline comes from the `world-atlas` npm package (Natural Earth,
  1:110m) and is bundled into the build. Map tiles would be remote images,
  which artifacts block.
- Topic is shown as **text labels, not pin colours**. The dataviz palette
  checker showed that six colours on a map can't all be told apart under colour
  blindness, so pins use one blue, with orange for the selected city.
- All conference text is set with `textContent`, never as HTML.
- No database or localStorage: the app saves nothing.

## Run it

```bash
npm install
npm run dev      # http://localhost:5177
npm run build    # type check + production build into dist/
```

In Claude Code's browser pane, start the `tavily-map` server from
`.claude/launch.json`.

## Deploy

The site is hosted on GitHub Pages. `.github/workflows/deploy.yml` builds it
and publishes `dist/` on every push to `main`. In the repo's
Settings → Pages, Source must be set to **GitHub Actions**.

## Update the data

Ask Claude to run the `tavily-list` skill again for "tech conferences 2027"
(excluding the names already listed), then add the new rows to both the list
file and `conferences.json`, and rebuild.
