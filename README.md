![spicyfood2 — Computer Vision, Data Science & Local Tools](assets/hero-viewfinder.svg)

Hey, I'm **spicyfood2**. Based in Germany, messing with computer vision, data science, and local-first tools that don't phone home. Looking for internships or working student roles in ML, CV, or data science.

![spicyfood2 CRT Breakout Mini-Arcade](assets/arcade-breakout.svg)

---

### Mini-Game 1 · Focus or Noise?

From [FramePick](https://github.com/spicyfood2/framepick) — every score is discrete 4-neighbor Laplacian variance on a `256×256` grayscale center crop. Click a frame below to test your eye against the math.

![Round 1: Frame A vs Frame B Optical Sharpness Plate](assets/game-focus-r1.svg)

<details>
<summary><kbd>Pick Frame A</kbd></summary>

**Hit.** Frame A's crisp bar transitions drive high Laplacian variance (`5,529.1` vs `113.3` on FramePick's calibration pair). Easy warm-up — now try Round 2.

</details>

<details>
<summary><kbd>Pick Frame B</kbd></summary>

**Miss.** Soft blurred edges flatten second-derivative intensity jumps (`113.3` vs `5,529.1`). Try Frame A — or jump to Round 2 where the math gets weird.

</details>

![Round 2: Clean Sharp vs Noisy Blur Counterexample](assets/game-focus-r2.svg)

<details>
<summary><kbd>Pick Frame A (Clean Sharp)</kbd></summary>

**Your eyes are right. The raw math gets fooled.** On FramePick's calibration chart, adding zero-mean sensor noise ($\sigma = 26$) to a blurred image spikes its raw Laplacian variance to **`12,510.8`** — beating the clean sharp image (`8,794.9`). That's why FramePick warns you to compare shots taken under similar lighting.

</details>

<details>
<summary><kbd>Pick Frame B (Blur + High ISO)</kbd></summary>

**Correct — on the raw metric.** High-ISO speckle looks like steep pixel-to-pixel edges to a 4-neighbor Laplacian, inflating a visibly blurry frame to **`12,510.8`** vs **`8,794.9`** for the sharp original. Inspect the full counterexample in [FramePick](https://github.com/spicyfood2/framepick#counterexample-when-the-score-can-mislead).

</details>

---

### Mini-Game 2 · Dead Battery? (Python 3.13 Import Minefield)

Imagine a folder containing `app.py` and a local file `pipes.py`. Which import below gets flagged **`HIGH`** by [Upgrade Atlas](https://github.com/spicyfood2/upgrade-atlas) on Python 3.13?

```python
import imghdr   # (1)
import pipes    # (2)  note: local pipes.py sits in this directory
import tomllib  # (3)
```

<details>
<summary><kbd>(1) import imghdr</kbd></summary>

**`HIGH` — Caught.** `imghdr` is one of the 19 standard-library modules removed in Python 3.13 under PEP 594. `upgrade-atlas scan` exits with code `2` and links straight to the file, line, and PEP 594 anchor.

</details>

<details>
<summary><kbd>(2) import pipes</kbd></summary>

**`MEDIUM (local_shadowing)`.** `pipes` was removed in Python 3.13, but because `pipes.py` exists inside the scanned tree and `upgrade-atlas` never executes target code, it flags it at medium confidence with a `local_shadowing` warning instead of guessing `sys.path`.

</details>

<details>
<summary><kbd>(3) import tomllib</kbd></summary>

**`CLEAN` (exit `0`).** `tomllib` was added in Python 3.11 and survives untouched in 3.13.

</details>

---

### Repos

- **[upgrade-atlas](https://github.com/spicyfood2/upgrade-atlas)** — Static AST checker for Python 3.13's 19 PEP 594 stdlib removals with a SQLite catalog, `--format json`, and a local read-only FastAPI/OpenAPI server. ([sample report](https://github.com/spicyfood2/upgrade-atlas/blob/main/examples/sample_report.html) · [schema](https://github.com/spicyfood2/upgrade-atlas/blob/main/docs/schema.sql) · [tests](https://github.com/spicyfood2/upgrade-atlas/tree/main/tests))
- **[framepick](https://github.com/spicyfood2/framepick)** — Offline, zero-permission Android app in Kotlin comparing photo sharpness with Welford Laplacian variance, rotation-safe `ComparisonViewModel`, and Swap A/B. ([emulator demo](https://github.com/spicyfood2/framepick/blob/main/docs/assets/framepick-emulator-demo.png) · [build guide](https://github.com/spicyfood2/framepick#quickstart--build-from-source) · [Android CI](https://github.com/spicyfood2/framepick/actions/workflows/ci.yml))
- **[newhome-for-youtube](https://github.com/spicyfood2/newhome-for-youtube)** — Local-first Chrome MV3 extension in TypeScript that hides repeat YouTube Home cards on later visits without shifting the grid mid-scroll. ([demo](https://github.com/spicyfood2/newhome-for-youtube/blob/main/docs/assets/demo.gif) · [source](https://github.com/spicyfood2/newhome-for-youtube/tree/main/src) · [tests](https://github.com/spicyfood2/newhome-for-youtube/tree/main/tests) · [privacy](https://spicyfood2.github.io/newhome-for-youtube/privacy.html))
- **[dinov2-aerial-imagery](https://github.com/spicyfood2/dinov2-aerial-imagery)** — In-progress aerial imagery experiments with DINOv2 (code and results still unpublished). ([status](https://github.com/spicyfood2/dinov2-aerial-imagery#readme))

Python · SQL · TypeScript · Kotlin · Rust · TensorFlow · Pandas · NumPy · SQLite · Pydantic · FastAPI · WXT · Playwright · Android SDK

---

### Background & Languages

![spicyfood2 Experience and Education Track Record](assets/cv-timeline.svg)

![Share of code by bytes across qualifying public repositories owned by spicyfood2](assets/languages.svg)

*Language breakdown refreshed weekly via [`activity.mjs`](activity.mjs) from GitHub's public APIs (excludes forks, archives, templates, mirrors, and this profile repo).*
