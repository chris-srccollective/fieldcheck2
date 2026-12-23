# Brushline scoring: Class + Confidence (score version 2)

Two numbers on every scored buck, original to Brushline and not affiliated
with any record-book scoring system. No other system's name, chart, or
equivalence is used anywhere in the app.

## Class Score — gross inches of antler

```
Class = inside spread + left side + right side
side  = main beam + tine lengths + mass circumferences   (estimated)
```

**Class 120 = about 60 gross inches per side** (half the spread counted to
each side). Bigger number, bigger rack.

Each side is estimated from its point count, scaled slightly by frame size
(spread), in `sideInches()` in `src/engine/score.ts`:

| Component | Estimate (inches) |
|---|---|
| Main beam | 6 + 3.2 × points, capped at 24 |
| Tines | (points − 1) tines averaging 2.4 + 0.6 × points each |
| Mass | four circumferences totalling 9 + 1.6 × points, capped at 18 |

Spread comes from a tape measurement when there is one, else the photo
spread-vs-ears call (narrower ≈ 11.5", about equal ≈ 13", wider ≈ 15"), else
an estimate from frame/points. One hidden side mirrors the visible side.

Sanity anchors (verified in `tests/score.test.ts`):

| Buck | Class |
|---|---|
| Spike (1+1, narrower than ears) | ~50 |
| Fork horn (2+2) | ~66 |
| Young 6-point (3+3) | ~87 |
| Solid 8-point, wider than ears (4+4, 15") | ~112 |
| 10-point (5+5, 16") | ~137 |
| Big 12-point (6+6, 19" spread) | ~165 |

Labels (absolute bands, not county-relative): Starter <85, Young 85–109,
Solid 110–134, Mature 135–154, Trophy 155+. The score itself stays absolute
so it compares across groups; making the *labels* county-relative ("a 120 is
a stud here, average there") is a possible future refinement once there is
enough data — not built.

## Confidence Score — how much to trust the Class number

0–100%, derived in `confidencePctFor()`:

- Tape-measured spread + counted points: **96%**. Measured points, no tape: 86%.
- Photo: starts at 90%, minus estimated points (−10) or unclear points (−22),
  medium spread call (−7) or low (−18), head turned (−16), ears down (−9),
  unknown spread (−8), one side hidden (−8). The caller's high/medium/low
  tier caps the result (92/79/64) so a shaky photo never reads as sure.
- Clear head-on counted photo ≈ 90%. Angled, ears-down, estimated ≈ 50s.

The ± range on Class comes from Confidence: margin = (100 − Confidence) ×
0.4, clamped to 3–24 inches.

Display format everywhere: `Class 112 · Confidence 90% (108–116, solid buck)`.

## Legacy scores (version 1)

Before v0.8.0 the score was a 0–100 grade. Local trail-cam/log scores are
recomputed from stored inputs, so they convert automatically. Group entries
in Supabase keep their legacy `brushline_score`; migration
`supabase/migrations/0003_two_score.sql` adds `class_score` +
`confidence_score` and backfills them with the same piecewise conversion as
`legacyScoreToClass()` (anchors: 40→65, 50→82, 65→105, 71→114, 75→122,
85→143, 90→156, 100→185; confidence tier high/medium/low → 88/72/55%).
New shares write `score_version = 2` with Class + Confidence and leave the
legacy column null. Ranking uses Class, falling back to the converted legacy
grade for any entry that predates the backfill.
