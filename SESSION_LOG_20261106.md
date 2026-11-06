# Session log 2026-11-06

## Ripple vs. U.S. open-weight models: grades and backfill

Johanna asked whether `SESSION_LOG_20261105.md` has enough to compare Ripple with Nemotron, then: "go and grade it and backfill missing runs as we HAVE to have it for my video on Ripple vs. other open-weights U.S. models".

Coverage in `dev.db` at the start (`frontend/dev.db`, read-only query):
- Umbrella, escalator, bird, slinky: Ripple, Spark Open, Beam graded; Nemotron 3.5 Super VL and Flint have `stop` answers, ungraded.
- Cybertruck, neon unicorn, spinning cat, two-kilobyte wonder: Spark Open, Beam, Nemotron, Flint have `stop` answers, ungraded; Ripple has no runs.
- Quick Ten (Python, Tailwind, AWS, Rust): Ripple only among these models.
- Nemotron 3 Ultra: no coding or Quick Ten runs.

Backup: `[local path]`. Earlier `grades.json` and `sheet.png` copied to each round's `_before-nemotron/`.

Plans (`frontend/batch-plans/`):
- `ripple-65b-open-rounds-131k-2026-11-06.json`: Ripple joins cybertruck, 2 KB, neon unicorn, spinning cat at 131,072; worst case $0.3152. A background watcher starts it when GMICloud recovers: status -5 and 0 uptime at 07:06. Log `[local path]`.
- `small-models-us-open-2026-11-06.json`: Spark Open `baseten/fp4`, Beam `nebius/fp4`, Nemotron `crusoe/bf16` (paid twin) on all four Quick Ten topics, same sessions, temperature 0.7, 32,000 limit; worst case $6.40, ceiling $3.50, run with `--yes`. Log `...\logs\quickten-us-open-20261106.log`. Ripple's Quick Ten rows ran at 14,745, which is a known asymmetry.

Not in scope unless Johanna says so: Nemotron 3 Ultra and Inkling (both on Ricursive's card) on these rounds; Flint (U.S. location unverified).

Nemotron 3.5 Super VL measured with `[local path]` and `bird3.py`. Viewport 1264x705, as earlier.
- Slinky: bottom 1 px at 1.092 s, no crossing, smallest gap 5.2 px; 48.7 px/s steady from 2 s to 5 s.
- Umbrella: flip starts at 72 m/s, 71 frames, crown +0.59 to -0.29 radii against rims. Still inverted at 0 m/s. Span 0.68 radii at every wind.
- Escalator: 18 of 18 fall on frame 16 at presses of 0.5, 3 and 11 s. Stand-up needs speed under 60, normal speed is 90: 0 of 18 up in 60 s. 0 on canvas at 30 s.
- Bird: joins up to 24 px; body below the floor line 360 of 360 footwork frames, up to 15 px, and up to 36 px in the drop.

Thunderstorm, power may go out (Johanna). `data/grading` is gitignored, so grade files are copied to `[local path]\` as well as committed notes here.

Nemotron 3.5 Super VL grades PROPOSED in each round's `grades.json`, not applied to `dev.db`: slinky very good 85, umbrella good 70, escalator mediocre 50, bird mediocre 50, average 63.75. Rows script: `[local path]`.
Standing beside them: Spark Open 67.5, Beam 58.75, Ripple 35.0. Non-blind, one take, grader knew the other scores; birds from frames and logs.

Pending: Johanna asked how slinky coil crossing is detected; rechecking it in code through the pages' real loops. Grades on cybertruck, unicorn, cat, 2 KB. Ripple's 4 rounds wait on GMICloud. Quick Ten scoring needs `check-composite --new --write`.
