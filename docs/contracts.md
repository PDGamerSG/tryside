# Module contracts

Types live in `src/contracts.ts`. Units are metres in 3D, centimetres for tape measurements, seconds for time. Y is up, the body faces +Z.

## Measuring

Six girth zones: `bust`, `waist`, `hip`, `thigh`, `upperarm`, `neck`. A garment measurement is the full circumference of the garment laid out, not the body size it is meant for. Ease is garment girth minus body girth.

## Garment template (`public/garments/<id>.json`)

A clean single-layer mesh that lies on the neutral body in the bind pose. Each edge stores how much of its length runs around the body (`du`) and how much runs along it (`dv`). For a chosen size the solver scales `du` by garment girth divided by template girth in that edge's zone, and `dv` by the length ratio. That gives the size its true rest shape. Tops and dresses also carry `seam`, the pattern's own girth at each height, so girth changes evenly between tapes as it does along a straight side seam. Trousers may have a second file for a `cut`, such as `trousers-slim-f`.

## Body motion

The solver never sees a GLB. It receives a `BodyMotion`: collision vertex positions and normals per frame, already posed and already shaped to the shopper. The garment's starting pose for each frame is also supplied, so pinned vertices have somewhere to go. `arms` marks arm and hand skin, so that cloth on the trunk never catches on it.

## Strain

Strain is how far a garment would have to stretch to go round the moving body: body girth, plus a small allowance for cloth thickness, divided by garment girth, minus one. It comes from `src/body/demand.ts`, not from the cloth solver. Contact forces in a real-time solver are too noisy to decide a purchase, and this number can be checked by hand.

A top's hem is loose at the hip, so it slides up instead of stretching. Only the standing hip girth counts there.

Each fabric has a `comfortStretch`, the strain at which it starts to feel tight, and a `maxStretch`, where it would not physically go further.

## Rating

Per size and per move: `good`, `snug`, `tight`, or `fail`, plus ride-up in centimetres. The recommendation carries a confidence level and may be `unsure`.
