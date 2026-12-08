# Window Seat

A phone-app mock-up for choosing a bullet-train seat by what you'll see from it.
It's one self-contained file: open `index.html` in a browser.

1. **Seat map:** a top-down plan of car 7. Navy seats are free and grey ones are booked. Tap a free seat.
2. **Window view:** the camera drops into the seat and the window plays the Tokyo to Shin-Osaka run.
   Drag the scrubber, or tap the time pill to play or pause. The mountain marker shows when Fuji passes.
   The chips show how much window the seat has, minutes from departure to Fuji, and how long the clear view lasts.
   The sun button says which side gets the glare. ↻ moves you across the car.
3. **Trip sheet:** "Keep" adds a ticket card and a snapshot of the seat's best view.
   Date, departure time and direction re-seed the booked seats. Late trains pass Fuji after dark.

The timetable is sample data. The video never shows the ends of the car, so they are built from its materials: `scenery/floor.jpg` is the row image with the seats replaced by tiled aisle floor, finished with a bulkhead and sliding door drawn in its colours. The trip screen backdrop (`scenery/trip.jpg`) and the Fuji ticket photo (`scenery/fuji-thumb.jpg`) are cleaned stills from the reference clip, with the train extended behind the sheet. The seat map is built from tiles cut from the reference clip (`scenery/seats.jpg` has a free and a taken seat for each column, with the labels painted out; `scenery/row.jpg` is one row of walls, windows and aisle). The cabin is a cleaned still from the reference clip (`scenery/cabin.jpg`), and the window scenery is footage cut from the same clip (`scenery/s0-s3.jpg`, 77 frames at 15 fps, 20 per sheet), mapped to journey minutes and blended between frames. Sea-side seats see it mirrored, and eastbound trips play it backward. If the sheets fail to load, it falls back to scenery drawn in code.
