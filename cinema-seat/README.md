# Best Seat — cinema seat preview

The same flow as `window-seat/`, applied to booking a movie hall ticket:

1. **Show**: film, hall, date and showtime, plus a ticket sheet.
2. **Hall plan**: a top-down auditorium with curved rows, aisles and price tiers (Front, Gold, Recliner). Grey seats are taken.
3. **View from the seat**: tap a seat and the camera drops into it. A small 3D model of the hall (screen, walls, stepped rows, heads of people in taken seats) is projected from that seat's eye position. The screen plays a short film drawn in code, and the timeline marks the big scene (the aurora). The card shows the screen's viewing angle, the distance and how good the sound is there. The bulb turns the house lights on; the swap button tries the mirror seat.
4. **Keep** the seat for a ticket card with a stamp and a snapshot of your view of the big scene.

Switch between Hall 1 (16 m screen, 12 rows) and Hall 3 (10.5 m, 9 rows) with the arrows next to the title.

A single self-contained `index.html` with no assets. Open it in a browser.
