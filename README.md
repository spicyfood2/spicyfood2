![Bhavye's Desk & Live Delhi Weather](assets/desk-weather.svg)

I'm **Bhavye (`spicyfood2`)**. I build local-first developer tools, mobile utilities, and research software that stay on your machine.

Python · TypeScript · Kotlin · SQL · SQLite · Pydantic · FastAPI · Textual · Qdrant · WXT · Android SDK

---

## Projects

- **[upgrade-atlas](https://github.com/spicyfood2/upgrade-atlas)** — Python 3.12 → 3.13 migration checker for the 19 PEP 594 stdlib removals. Extracts official Python docs into a normalized SQLite catalog, scans files with `ast` without executing them, flags local shadowing, and offers HTML/JSON reports plus an optional read-only FastAPI/OpenAPI 3.1 server.
- **[framepick](https://github.com/spicyfood2/framepick)** — Offline, zero-permission Android app in Kotlin (API 24–35) comparing photo sharpness via 4-neighbor discrete Laplacian variance and Welford's online algorithm on a `256×256` center crop, with shared `128×128` ROI selection, Swap A/B, and noise-caution guidance.
- **[newhome-for-youtube](https://github.com/spicyfood2/newhome-for-youtube)** — Local-first Chrome Manifest V3 extension in TypeScript (WXT) for English desktop YouTube Home that hides repeat passed-over recommendations on later loads so the grid never shifts while reading. Uses only `storage` and `https://www.youtube.com/*`.
- **[finance-ai](https://github.com/spicyfood2/finance-ai)** — Local-first financial research assistant (**NEXUS**) built with Python, Textual, Qdrant, and loopback-only Ollama. Runs deterministic calculations (ratios, WACC, NPV, PV, stressed pricing) before invoking a model, with session-isolated PDF/XLSX RAG, citation grounding checks, and live-data safeguards.

---

## Metrics

![Profile Metrics Overview](assets/metrics-overview.svg)

![Share of code by bytes across qualifying public repositories owned by spicyfood2](assets/languages.svg)

*Desk weather and metrics SVGs refresh every 3 hours via [`activity.mjs`](activity.mjs).*
