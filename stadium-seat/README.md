# Stadium Seat — pick a seat, see the view

A football stadium built entirely in code with three.js, and a page where you
pick the stand, the block, the row and the seat. The camera flies down to it
in one continuous shot, and the ticket shows the view from that seat with an
upgrade into a VIP skybox.

Built from the five-step stadium blueprint (stadium in code → camera-locked
views → clips → choice in post → pick your seat). Steps 1 and 5 are real here;
the AI photo and video passes (steps 2–4) are replaced by the live 3D view, so
nothing needs an image model or a render farm.

## Run it

```bash
cd stadium-seat
npm install
npm run dev
```

`npm run build` writes a static site to `dist/` (relative paths, so it works
from any folder or static host).

## What is in the stadium

| | |
| --- | --- |
| Bowl | Superellipse around a 105 × 68 m pitch, three tiers (30 / 24 / 38 rows), concrete steps and radial aisles |
| Seats | 103,946 seats drawn as **one InstancedMesh**; each one knows its tier, block, row, number, price and whether it is sold |
| Blocks | 100 blocks numbered by tier (101–128, 201–232, 301–340), grouped into North / East / South / West stands with gates N1–W4 |
| Skyboxes | 24 glass boxes between the middle and upper tiers on the long sides, 8 seats each |
| Roof | White membrane ring with radial trusses, compression rings and outer columns; it fades when you look at the upper tier |
| Park | Plaza, gravel ring path, radial paths, a pond and ~1,300 trees; late-afternoon sun with shadows |

## How the page works

1. **Overview**: the camera drops straight down from the sky. Hover a stand to see its lowest price and seats left; click to go in.
2. **Stand → block**: blocks light up orange with their price range.
3. **Block → seat**: sold seats in the block turn grey; hover a seat for row, number, price and gate.
4. **Seat**: the camera flies to eye height in that seat. Drag to look around. The ticket carries a snapshot of the view.
5. **Upgrade**: flies to the skyboxes (booked ones have grey glass). Pick one and the camera goes inside; the VIP ticket shows the view from the box.

Breadcrumbs and `Esc` step back a level. **▶ Tour** plays the whole descent on its own.

On a phone, a tap previews (stand, block, seat or box, with its price) in a
sheet at the bottom, and its button goes in; tapping the same thing again does
too. Drag to orbit or look around, pinch to zoom. Tall screens get a wider
field of view so the same width stays in shot, the ticket drops its snapshot
(the live view is right behind it), and rendering uses a lower pixel ratio and
no shadows (the shadow pass would draw the whole scene a second time each
frame). Small screens also draw a lighter seat (the back as a box
and the cushion as one top face: 28 vertices instead of 48) and about 500 trees
kept near the stadium instead of about 1,300 across the whole park. The bowl, facade and LED
rings use 240 segments around instead of 480 (within 1.3 cm of the true curve),
and the roof 336 instead of 720. When the camera is far enough
away that a seat would be under about 3 pixels tall (the opening overview), the
seats are swapped for one slanted strip per row in the row's average colour:
about 42k vertices instead of 2.9 million. Highlights still show on the strips,
and the real seats come back as you zoom in.

Picking does not raycast 100k instances: each tier has an invisible sloped
shell, and the hit point is turned back into tier, row and block with the
inverse of the outline (`ringCoords`), then snapped to the nearest seat.

Prices, sold-out seats and the event are generated, not real data.

## Files

- `src/stadium.js`: geometry and seat data (bowl, seats, skyboxes, roof, pitch, park)
- `src/textures.js`: canvas textures (pitch markings, concrete, facade, LED boards, screen, park ground)
- `src/main.js`: renderer, camera flights, picking, the stand → block → seat flow, tickets, tour
- `src/style.css`: overlay UI
