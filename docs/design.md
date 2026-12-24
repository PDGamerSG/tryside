# Tryside design

## Problem

Online apparel is returned far more often than in-store apparel, and size or fit is the most common reason. Try-on images answer "does it suit me?". Size charts answer "does it match my tape measure?". Neither answers "can I sit down in it?".

## Users

- **Shopper:** choosing between two sizes and wants to know which one still works when they move.
- **Store:** wants fewer fit returns and a product-page widget that needs no 3D scans.

## Experience

1. Pick a garment, or upload a garment photo with its size chart.
2. Enter height and body measurements. Optionally add a photo, with consent.
3. A test dummy with those proportions wears the garment and performs five moves.
4. Rings printed on the garment show its strain, with slow-motion replay of the worst moment and a second size beside the first.
5. Every size gets a rating per move, a recommendation, or a plain "not sure".
6. Meanwhile Clothsy generates the photorealistic image, which is checked against the product photo.

## Architecture

| Unit | Responsibility | Depends on |
|---|---|---|
| `tools/blender` | Generates the rigged human, body-shape targets, moves and garment templates as GLB | Blender, MPFB |
| `src/sim` | Cloth drape and hem ride-up. Pure TypeScript, no DOM, runs in a worker and in Node | nothing |
| `src/cloth` | Pins modelled garments to the simulated sheet | nothing |
| `src/body` | Shapes the body to tape measurements, plays the moves with the hands clear of that body's hips, measures how girth changes | the generated models |
| `src/fit` | Turns strain into ratings, a size recommendation and a confidence level | `src/body` girths, `src/sim` ride-up |
| `src/server/clothsy` | Upload, create, poll, idempotency, credit guard | Clothsy API |
| `src/server/garment` | Reads garment type, fabric and size chart from a photo | Claude API |
| `src/server/graph` | Links garments, sizes, fabrics, bodies and outcomes | Neo4j, with an in-memory fallback |
| `src/server/voice` | Speech in and out for Indian languages | Sarvam |
| `src/app` | Pages, API routes, embeddable widget | all of the above |

## Rules

- Ratings are estimates. They come from how much the moving body grows, compared with each size, and not from the cloth simulation. The interface says so, and shows "not sure" when inputs are missing or no size moves well. When two good sizes are nearly equal it names one and says it is close.
- One garment photo cannot give an exact 3D garment. The photo sets colour, print and category on a matching template. Photorealism comes from Clothsy.
- API keys stay on the server. Photos are held in memory for a short time and never saved to disk. Consent is required before upload.
- Every generated image is labelled as AI-generated.
- With no key, the app says that a feature is off. It never shows a fake result as a real one.

## Testing

- Rating: a larger size is never rated tighter than a smaller one, for every catalogue garment and move.
- Solver: known-answer tests on tubes, and drape checks on real garments.
- Clothsy client: contract tests against a local stub built from the documented responses, then live runs with a real key.
- App: browser run of the full path on desktop and phone sizes.

## Look

- **The ring is the brand.** Anything round on the page is a ring, and a ring always means stretch. Everything else is square: buttons, fields, sliders.
- **Colour:** chambray blue for the studio, navy ink, white panels. Red appears only where a size pulls or is too small. On the blue it is a darker red, so it stays easy to see.
- **Type:** Anybody for headings, because its width can stretch, and Instrument Sans for the rest. On the home page the words "sit down" widen with the measured stretch.
- **The dummy** is a mannequin, not a copy of the shopper, so that eyes go to the garment and nobody has to look at a copy of themselves. A 3D person is one click away.
- We moved away from yellow, black and a quartered disc because Euro NCAP, the car safety programme, uses them.
