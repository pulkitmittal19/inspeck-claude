# Pixel checks (untracked QA tools)

Run from this folder. Notes-widget checks need the `inspeck-widget-dev` server on 4881.

- `node pixlive.mjs <chromium|firefox|webkit> out-live` then `python3 ink.py 2 circle out-live/*.png`
  crops every avatar, pin, count and icon button at 2x; ink.py prints how far the glyph's ink sits from the box centre (CSS px).
- `node pixnotes.mjs <engine> out-notes` the same for the notes widget.
- `node alignlive.mjs <engine>` / `node alignnotes.mjs <engine>` edge alignment in every state, plus values off the size grid.
- `node walk.mjs <engine> out-walk` phone + touch, long names and links, 40 pins, reduced motion, empty states.

Known non-issues: the digit "1" reads up to 0.75px left (its flag widens the ink box); 20px radii are 40px circles;
the token's 18px line height is deliberate; anything at opacity 0 mid-animation.
