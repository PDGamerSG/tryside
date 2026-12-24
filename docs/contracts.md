# Module contracts

Types live in `src/contracts.ts`. Units are metres in 3D, centimetres for tape measurements, seconds for time. Y is up, the body faces +Z.

## Measuring

Six girth zones: `bust`, `waist`, `hip`, `thigh`, `upperarm`, `neck`. A garment measurement is the full circumference of the garment laid out, not the body size it is meant for. Ease is garment girth minus body girth.

## Garment template (`public/garments/<id>.json`)

A clean single-layer mesh that lies on the neutral body in the bind pose. Each edge stores how much of its length runs around the body (`du`) and how much runs along it (`dv`). For a chosen size the solver scales `du` by garment girth divided by template girth in that edge's zone, and `dv` by the length ratio. That gives the size its true rest shape.

## Body motion

The solver never sees a GLB. It receives a `BodyMotion`: collision vertex positions and normals per frame, already posed and already shaped to the shopper. The garment's starting pose for each frame is also supplied, so pinned vertices have somewhere to go.

## Strain

Strain is measured only along `du`, the direction in which a garment gets too tight. A value of 0.08 means the cloth is stretched 8% past its resting girth. Each fabric has a `comfortStretch`, the strain at which it starts to feel tight, and a `maxStretch`, where it would not physically go further.

## Rating

Per size and per move: `good`, `snug`, `tight`, or `fail`, plus ride-up in centimetres. The recommendation carries a confidence level and may be `unsure`.
