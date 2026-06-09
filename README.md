# Greyhound · Collateral Intelligence

A real-time ABS (Asset-Backed Securities) monitoring dashboard that simulates live collateral performance, covenant testing, and secondary-market pricing across three asset classes: GPU compute, utility-scale solar, and onshore wind.

![Greyhound dashboard](assets/logo.png)

---

## What it does

Greyhound lets you load a structured finance deal and watch it evolve tick-by-tick:

- **Covenant monitoring** — OC ratio, IC ratio, DSCR, and utilisation tested live against thresholds
- **Waterfall engine** — cash flows allocated across tranches (Class A / B / C / Equity) with trigger waterfall switching
- **Secondary pricing** — dynamic NAV and spread pricing updated every simulation step
- **Obligor credit model** — rating migrations, default hazard, and concentration limits (HHI)
- **Interactive map** — facility locations with live health overlays (Leaflet)
- **AI deal parser** — paste a term sheet and the app extracts structure automatically

Three demo deals are pre-loaded: **GPUABS 2025-1**, **HELIOS SOLAR 2025-1**, and **AEOLUS WIND 2025-1**.

---

## Running locally

No build step required. Just serve the project root over HTTP:

```bash
# Option 1 — Python (built into macOS / Linux)
python3 -m http.server 8080

# Option 2 — Node
npx serve .

# Option 3 — VS Code Live Server extension
# Right-click index.html → "Open with Live Server"
```

Then open `http://localhost:8080` in your browser.

> The app uses Babel in-browser to compile JSX, so it must be served over HTTP — opening `index.html` directly as a `file://` URL will not work.

---

## Project structure

```
greyhound/
├── index.html          # Entry point — CDN deps, mounts the app
├── src/
│   └── app.jsx         # All React components + simulation engine
├── styles/
│   └── main.css        # App styles + Leaflet overrides
├── data/
│   └── mockData.js     # Deal registry and credit model tables
└── assets/
    ├── logo.png
    └── leaflet/        # Leaflet map control icons
```

---

## Tech stack

| Library | Purpose |
|---|---|
| React 18 | UI components |
| Babel Standalone | In-browser JSX compilation |
| Leaflet 1.9.4 | Interactive facility map |
| Google Fonts | Space Grotesk · Space Mono · Inter |

No bundler, no framework, no build pipeline — pure HTML/CSS/JS.

---

## How the simulation works

Click **Run** to start the simulation. Each tick represents one day:

1. Market prices drift stochastically; obligor ratings can migrate or default
2. Each facility's utilisation, revenue, and health are recalculated
3. Pool-level metrics (OC, IC, DSCR) are computed and tested against covenants
4. Triggers fire if thresholds are breached, switching the cash flow waterfall
5. Secondary NAV and tranche spreads update to reflect the new risk state

The **Structure** tab lets you paste a real term sheet and have the AI extract tranches, covenants, and deal terms automatically.
