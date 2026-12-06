# kierans-canvas

making canvas nicer to use :)

The canonical repo for this is hosted on tangled over at [`https://tangled.org/dunkirk.sh/kierans-canvas`](https://tangled.org/dunkirk.sh/kierans-canvas)

A free and open source browser extension that makes Canvas nicer to use: themes, grades on your dashboard, a GPA calculator, a better To Do list, and a real PDF viewer. No accounts, no servers, no paywall.

It leans on Canvas wherever it can. Card colors, check marks, custom tasks, and accessibility toggles are saved through Canvas's own API, so they follow you to every device and the mobile app. Everything else is a thin layer over pages Canvas already renders.

## Features

- **Themes.** Dark and light palettes (Midnight, OLED, Catppuccin, Rosé Pine, Nord, Gruvbox, Tokyo Night, Paper, and more) or your own colors. On always, with your system, or on a schedule. Custom fonts.
- **Dashboard.** Grades on course cards, upcoming work under each card with check-offs, condensed or gradient cards, full width layout.
- **To Do list.** Grouped by due date with overdue work up top, tabs for tasks, announcements, and done, and "+ Add task" for your own to-dos, optionally tied to an assignment. Check marks and tasks are Canvas planner items, so the Canvas planner and app see them too. Choose how far back overdue work shows (or everything Canvas still lists as missing), and get a little confetti for finishing something, unless Canvas's own celebrations are off.
- **Goals and what-ifs.** On each course's Grades page: the average you need on the remaining work for a target letter, and where you finish if you average a given score. Uses the course's own cutoffs, and matches Canvas's totals exactly, weighted groups included.
- **GPA.** Term-by-term GPA history with a chart and running cumulative GPA on Canvas's Grades page. Credit hours and each course's letter cutoffs are read from its syllabus (or its Canvas grading scheme). When an instructor hides the course total and posts the grade as an assignment, that is picked up too. Everything can be corrected to match your transcript, and the grade scale has presets and is fully editable.
- **PDFs.** File previews open in your browser's built-in viewer (search, select, zoom, print) instead of Canvadocs, and go dark with your theme.
- **Canvas settings.** Recolor every course card from a palette, hide the color overlay, and flip Canvas's high contrast, dyslexia font, and underline links options from the popup.

Works on every `*.instructure.com` Canvas. Schools on their own domain can be added from the popup.

## Install

```sh
bun install
bun run build    # dist/chrome and dist/firefox
```

Then load `dist/chrome` from `chrome://extensions` (Developer mode, Load unpacked), or `dist/firefox/manifest.json` from `about:debugging`. `bun run zip` makes store-ready archives.

## Development

```sh
bun run dev        # watch, rebuild, and live reload the unpacked Chrome extension
bun test           # unit tests for colors, dates, and GPA math
bun run typecheck
```

Dev builds also let a page drive settings for testing: `postMessage({ kcDev: { themeMode: "on" } }, "*")`. Neither the reloader nor that hook ships in release builds.

### How theming works

Canvas paints with thousands of hardcoded grays spread over compiled Sass and InstUI's hashed class names, so a stylesheet of selectors is always behind. Instead, `src/content/recolor.ts` reads what each element actually paints and tags the neutral ones with a role (surface, elevated, text, muted, border). `styles.css` maps each role onto the palette, and Canvas's own `--ic-brand-*` variables carry the accent and sidebar colors. Course colors and status badges have hue, so they are left alone. New pages mostly theme themselves.

<p align="center">
    <img src="https://raw.githubusercontent.com/taciturnaxolotl/carriage/main/.github/images/line-break.svg" />
</p>

<p align="center">
    <i><code>&copy; 2026-present <a href="https://dunkirk.sh">Kieran Klukas</a></code></i>
</p>

<p align="center">
    <a href="https://tangled.org/dunkirk.sh/kierans-canvas/blob/main/LICENSE.md"><img src="https://img.shields.io/static/v1.svg?style=for-the-badge&label=License&message=MIT&logoColor=d9e0ee&colorA=363a4f&colorB=b7bdf8"/></a>
</p>
