/* Everything the widget draws lives in its shadow root and is styled from
   here. The host resets every inherited property, so the app's CSS (a global
   `* {}` reset, a Tailwind preflight, a dark theme) can't reach in. */

/** The card's one width, hovering or pinned. */
const CARD_W = 320

export const CSS = /* css */ `
:host {
  all: initial !important;
  display: block !important;
  position: fixed !important;
  inset: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  max-width: none !important;
  max-height: none !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  background: transparent !important;
  overflow: visible !important;
  pointer-events: none !important;
  z-index: 2147483647 !important;
  color-scheme: dark;

  --ix-bg: #18181B;
  --ix-bg-2: rgba(255, 255, 255, 0.06);
  --ix-line: rgba(255, 255, 255, 0.08);
  --ix-text: #F4F4F5;
  --ix-dim: rgba(244, 244, 245, 0.55);
  --ix-faint: rgba(244, 244, 245, 0.38);
  --ix-accent: #FF3D8A;
  --ix-accent-ink: #E0186F;
  --ix-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08) inset, 0 12px 32px rgba(0, 0, 0, 0.32);
  --ix-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif;
  --ix-mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace;
  /* Motion. Things arrive on a long, soft ease-out and leave on a short ease-in:
     arriving is information, leaving is getting out of the way. */
  --ix-ease: cubic-bezier(0.22, 1, 0.36, 1);
  --ix-ease-in: cubic-bezier(0.4, 0, 1, 1);
  --ix-ease-io: cubic-bezier(0.65, 0, 0.35, 1);
  --ix-spring: cubic-bezier(0.34, 1.56, 0.64, 1);

  /* syntax colours for the CSS card */
  --ix-c-prop: #FF8AB8;
  --ix-c-num: #F5C77E;
  --ix-c-token: #7DD3FC;
  --ix-c-kw: #C4B5FD;
  --ix-c-hex: #E9E9EB;
  --ix-c-punct: rgba(244, 244, 245, 0.4);
}
:host::backdrop { display: none !important; }

*, *::before, *::after { box-sizing: border-box; }
:where(button, input, textarea) { font: inherit; color: inherit; margin: 0; }
button { appearance: none; background: none; border: 0; padding: 0; cursor: pointer; }
[hidden] { display: none !important; }

.ix { font-family: var(--ix-sans); font-size: 12px; line-height: 1.4; color: var(--ix-text); -webkit-font-smoothing: antialiased; }

/* ---------- toolbar: the circle that grows into the pill ----------
   Opening: the pill stretches out of the circle while the glyph turns away,
   then the buttons arrive one by one from the corner.
   Closing: the buttons let go together, then the pill draws back in and the
   glyph returns. Closing is quicker than opening. */
/* Where the pill sits (toolbar.ts sets the distances; dragged, it can be anywhere).
   Kept on screen if the window shrinks. */
.ix {
  --ix-bar-x: min(var(--ix-bar-dx, 20px), calc(100vw - 52px));
  --ix-bar-y: min(var(--ix-bar-dy, 20px), calc(100vh - 52px));
}
.bar {
  position: fixed; right: var(--ix-bar-x); bottom: var(--ix-bar-y); height: 40px; width: 40px;
  border-radius: 20px; background: var(--ix-bg); overflow: hidden; pointer-events: auto; touch-action: none;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.07) inset, 0 8px 24px rgba(0, 0, 0, 0.24), 0 1px 3px rgba(0, 0, 0, 0.2);
  transition: width 260ms var(--ix-ease-io) 70ms, transform 180ms var(--ix-ease), box-shadow 200ms ease;
}
.bar[data-open] { width: var(--ix-open-w, 108px); transition: width 380ms var(--ix-ease), transform 180ms var(--ix-ease), box-shadow 200ms ease; }
.bar:not([data-open]):hover { transform: scale(1.06); }
.bar:not([data-open]):active { transform: scale(0.94); transition-duration: 90ms; }
/* Frozen: a quiet pink ring around the whole pill, so you know the page is held. */
.bar[data-frozen] { box-shadow: 0 0 0 1.5px rgba(255, 61, 138, 0.75) inset, 0 8px 24px rgba(0, 0, 0, 0.24), 0 0 0 4px rgba(255, 61, 138, 0.14); }
/* Picked up: it lifts a little and follows the pointer. */
.ix .bar[data-dragging] { transform: scale(1.08); cursor: grabbing; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.07) inset, 0 16px 36px rgba(0, 0, 0, 0.32), 0 2px 6px rgba(0, 0, 0, 0.2); }
/* On the left half of the screen it opens to the right; on the top half its lines sit below it. */
.ix[data-bar-h="left"] .bar { right: auto; left: var(--ix-bar-x); }
.ix[data-bar-v="top"] .bar { bottom: auto; top: var(--ix-bar-y); }
.ix[data-bar-h="left"] .bar .logo { right: auto; left: 0; }
.ix[data-bar-h="left"] .bar .row { right: auto; left: 4px; }

.bar .logo {
  position: absolute; right: 0; top: 0; width: 40px; height: 40px; border-radius: 20px;
  display: flex; align-items: center; justify-content: center; color: #fff;
  transition: opacity 200ms ease 170ms, transform 360ms var(--ix-ease) 130ms;
}
.bar[data-open] .logo {
  opacity: 0; transform: rotate(-90deg) scale(0.55); pointer-events: none;
  transition: opacity 120ms ease, transform 260ms var(--ix-ease);
}

.bar .row {
  position: absolute; right: 4px; top: 4px; height: 32px;
  display: flex; align-items: center; gap: 2px; pointer-events: none;
}
.bar[data-open] .row { pointer-events: auto; }

.bar .btn {
  position: relative; width: 32px; height: 32px; flex-shrink: 0; border-radius: 16px;
  display: flex; align-items: center; justify-content: center; color: rgba(255, 255, 255, 0.78);
  opacity: 0; transform: translateX(8px) scale(0.86);
  transition: opacity 110ms var(--ix-ease-in), transform 160ms var(--ix-ease-in), background 140ms ease, color 140ms ease;
}
.bar[data-open] .btn {
  opacity: 1; transform: none;
  transition: opacity 220ms ease, transform 420ms var(--ix-ease), background 140ms ease, color 140ms ease;
  transition-delay: calc(90ms + var(--i, 0) * 45ms), calc(90ms + var(--i, 0) * 45ms), 0ms, 0ms;
}
.ix[data-bar-h="left"] .bar .btn { transform: translateX(-8px) scale(0.86); }
.ix[data-bar-h="left"] .bar[data-open] .btn { transform: none; transition-delay: calc(90ms + var(--j, 0) * 45ms), calc(90ms + var(--j, 0) * 45ms), 0ms, 0ms; }
.ix[data-bar-h="left"] .bar[data-open] .btn:active { transform: scale(0.9); }
.bar .btn:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
.bar .btn[hidden] { display: none; }
.bar .btn:active { transform: scale(0.9); transition-duration: 80ms; }
.bar .btn[aria-pressed="true"] { background: rgba(255, 61, 138, 0.26); color: #fff; }
/* Asking before it clears: the button holds a warm fill until you click again or wait. */
.bar .btn[data-armed] { background: rgba(255, 92, 92, 0.24); color: #FFB4B4; }
.bar .btn[data-armed] svg { animation: ix-nudge 320ms var(--ix-ease); }
@keyframes ix-nudge { 0%, 100% { transform: none; } 30% { transform: rotate(-12deg); } 65% { transform: rotate(8deg); } }
.bar .btn[aria-pressed="true"] svg { animation: ix-spin-in 420ms var(--ix-ease); }
@keyframes ix-spin-in { from { transform: rotate(-60deg) scale(0.7); } to { transform: none; } }

/* ---------- frozen: a clear sheet over the page catches the real pointer ---------- */
.frost { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; background: transparent; }
/* The same, over just one frame from another site (see cover in app.ts). */
.frost.shield { inset: auto; }

/* ---------- the outline that follows the element under the pointer ---------- */
.outline {
  position: fixed; left: 0; top: 0; pointer-events: none; will-change: transform, width, height;
  border: 1.5px solid var(--ix-accent); border-radius: 3px;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.5);
  transition: opacity 120ms ease, border-radius 180ms var(--ix-ease);
}
.outline[data-state="enter"] { opacity: 0; }
.outline[data-state="out"] { opacity: 0; transition-duration: 90ms; }
/* Its movement is eased frame by frame in outline.ts; only the corner rounding is a transition. */
.outline[data-through] { border-style: dashed; opacity: 0.6; }

/* ---------- the CSS card ---------- */
.card {
  position: fixed; left: 0; top: 0; pointer-events: none;
  /* One width for every card, hovering or writing: long values shorten inside it. */
  width: min(${CARD_W}px, calc(100vw - 16px));
  padding: 9px 11px 10px; border-radius: 11px; background: var(--ix-bg); box-shadow: var(--ix-shadow);
  transform-origin: var(--ix-origin, top left);
  transition: opacity 160ms ease, transform 220ms var(--ix-ease), box-shadow 200ms ease;
}
.card[data-state="enter"] { opacity: 0; transform: translateY(var(--ix-rise, 4px)) scale(0.985); }
.card[data-state="out"] { opacity: 0; transform: translateY(2px) scale(0.98); transition: opacity 110ms var(--ix-ease-in), transform 140ms var(--ix-ease-in); }
.card[data-pinned] { pointer-events: auto; box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.2) inset, 0 16px 40px rgba(0, 0, 0, 0.36); }
/* Sent: the card bows out toward its marker. */
.card[data-state="out"][data-sent] { transform: scale(0.94); transition: opacity 180ms var(--ix-ease-in), transform 220ms var(--ix-ease-in); }

/* Height that animates: a one-row grid going from 0fr to 1fr. */
.reveal { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 220ms var(--ix-ease), opacity 160ms ease; }
.reveal[data-open] { grid-template-rows: 1fr; opacity: 1; }
.reveal > .inner { min-height: 0; overflow: hidden; }
.reveal.quick { transition-duration: 180ms, 120ms; }
.card-head {
  display: flex; align-items: center; gap: 8px; padding-bottom: 6px; margin-bottom: 4px;
  border-bottom: 1px solid var(--ix-line); white-space: nowrap;
}
.card-head .label { flex: 0 1 auto; min-width: 0; font: 650 11.5px/1.2 var(--ix-mono); color: var(--ix-text); overflow: hidden; text-overflow: ellipsis; }
/* A long component name gives way before the label does. */
.card-head .comp { flex: 0 3 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font: 500 11px/1.2 var(--ix-sans); color: var(--ix-dim); }
.card-head .size { flex: none; margin-left: auto; padding-left: 8px; font: 500 10.5px/1 var(--ix-mono); color: var(--ix-dim); }
.css { font: 11px/1.75 var(--ix-mono); color: var(--ix-text); }
.decl { display: flex; align-items: baseline; white-space: nowrap; min-width: 0; }
.decl > .c-prop, .decl > .c-punct, .decl > .more { flex: none; }
/* A flex row drops a trailing space, so the gap after the colon is kept here. */
.decl > .c-punct { white-space: pre; }
/* The written value gives way first; the resolved value after it stays. */
.decl > .val { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.decl > .more { margin-left: 5px; color: var(--ix-faint); }
.decl > .res { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; }
.decl.empty { color: var(--ix-dim); font-family: var(--ix-sans); }
/* Set by CSS Inspeck couldn't read: the rendered value, a shade quieter, with a dotted underline that says "see the tip". */
.decl.unread > .val { opacity: 0.8; text-decoration: underline dotted rgba(244, 244, 245, 0.35); text-underline-offset: 3px; }
.c-prop { color: var(--ix-c-prop); }
.c-num { color: var(--ix-c-num); }
.c-token { color: var(--ix-c-token); }
/* A token: its name in a quiet sky chip. Anything without a chip was typed in. */
.tok {
  display: inline-block; padding: 0 5px; border-radius: 4px; line-height: 16px;
  color: var(--ix-c-token); background: rgba(125, 211, 252, 0.13);
}
.c-kw { color: var(--ix-c-kw); }
.c-hex { color: var(--ix-c-hex); }
.c-approx { margin-right: 1px; color: var(--ix-dim); cursor: help; }
.c-fn, .c-punct { color: var(--ix-c-punct); }
.res { margin-left: 12px; color: var(--ix-faint); }
/* Starting with a colour chip, it gives back the chip's 2px of room, so the gap looks the same. */
.res:has(> .sw:first-child) { margin-left: 10px; }
/* A colour chip that reads even when the colour is as dark as the card: a
   ring around it, and a hairline inside so a near-black fill still looks filled.
   The ring sits 1px outside the chip, so the chip keeps 2px of room on its left (1px, at a fractional
   position, still shaved it): the value it starts is cut off at its edges (an ellipsis). */
.sw {
  display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin: 0 6px 0 2px; vertical-align: -1px;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16), 0 0 0 1px rgba(255, 255, 255, 0.42);
}

/* pinned: tools, the fold line, the note */
.card .tools { display: flex; gap: 2px; margin-left: 4px; animation: ix-fade-in 200ms ease 60ms both; }
@keyframes ix-fade-in { from { opacity: 0; transform: translateX(-3px); } to { opacity: 1; transform: none; } }
.tool {
  width: 22px; height: 22px; border-radius: 6px; color: var(--ix-dim);
  display: flex; align-items: center; justify-content: center;
}
.tool:hover { background: var(--ix-bg-2); color: var(--ix-text); }
/* pinned, the head folds the CSS: a chevron that turns, and the whole row answers */
.card[data-pinned] .card-head { cursor: pointer; }
.card[data-pinned] .card-head:hover .chev, .card[data-pinned] .card-head:hover .label { color: #fff; }
.chev {
  display: flex; flex: none; margin-right: -3px; color: var(--ix-dim);
  transform: rotate(90deg); transition: transform 220ms var(--ix-ease), color 120ms ease;
  animation: ix-chev-in 260ms var(--ix-ease) both;
}
.card[data-folded] .chev { transform: rotate(0deg); }
@keyframes ix-chev-in { from { opacity: 0; margin-left: -13px; } to { opacity: 1; margin-left: 0; } }
/* Spacing lives on the child, never on .inner: padding there would survive the collapse. */
.note-wrap .note { margin-top: 8px; }
.note {
  /* The text starts at the top; the mic and send stay at the bottom right. */
  display: flex; align-items: flex-start; gap: 8px; padding: 6px 6px 6px 11px;
  border-radius: 9px; background: rgba(255, 255, 255, 0.05);
  box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.12) inset; color: var(--ix-dim);
  transition: box-shadow 140ms ease;
}
.note:focus-within { box-shadow: 0 0 0 1.5px var(--ix-accent) inset; }
/* A long note scrolls without a scrollbar; soft fades at the edges say there's more (see edges() in card.ts). */
.note-input { scrollbar-width: none; }
.note-input::-webkit-scrollbar { display: none; }
.note-input[data-fade="top"], .voice-text[data-fade="top"] { -webkit-mask-image: linear-gradient(to bottom, transparent, #000 12px); mask-image: linear-gradient(to bottom, transparent, #000 12px); }
.note-input[data-fade="bottom"], .voice-text[data-fade="bottom"] { -webkit-mask-image: linear-gradient(to top, transparent, #000 12px); mask-image: linear-gradient(to top, transparent, #000 12px); }
.note-input[data-fade="both"], .voice-text[data-fade="both"] { -webkit-mask-image: linear-gradient(to bottom, transparent, #000 12px, #000 calc(100% - 12px), transparent); mask-image: linear-gradient(to bottom, transparent, #000 12px, #000 calc(100% - 12px), transparent); }
.note-input {
  margin-top: 2px; flex: 1; min-width: 220px; height: 20px; resize: none; border: 0; outline: 0; background: transparent; padding: 0;
  font: 12.5px/20px var(--ix-sans); color: var(--ix-text); overflow-y: auto;
}
.note-input::placeholder { color: var(--ix-faint); }
.send {
  align-self: flex-end; width: 24px; height: 24px; flex-shrink: 0; border-radius: 7px; background: rgba(255, 255, 255, 0.1);
  color: var(--ix-dim); display: flex; align-items: center; justify-content: center;
  transition: background 160ms ease, color 160ms ease, transform 120ms var(--ix-ease);
}
.send[data-ready] { background: var(--ix-accent-ink); color: #fff; }
.send[data-ready]:hover { filter: brightness(1.1); }
.send:active:not(:disabled) { transform: scale(0.9); }
.send:disabled { cursor: default; }

/* ---------- voice: everything happens inside the mic ----------
   Idle, it's a quiet button like send. Getting ready (only past 250 ms) its
   glyph slowly fades in and out. Listening, it turns pink and the glyph gives
   way to three level bars that rise in a stagger, one ring goes out once,
   and send keeps quiet: one pink thing at a time. Stopping, the bars fold
   back and the pink passes to send, which means Enter saves. An error is a
   short shake and one line. Nothing else on the card moves. */
.note-field { position: relative; flex: 1; min-width: 220px; display: flex; }
.note-field .note-input { min-width: 0; }
.mic {
  position: relative; align-self: flex-end; width: 24px; height: 24px; flex-shrink: 0; border-radius: 7px;
  display: grid; place-items: center; background: rgba(255, 255, 255, 0.07); color: var(--ix-dim);
  transition: background 180ms ease, color 180ms ease, transform 120ms var(--ix-ease);
}
.mic > * { grid-area: 1 / 1; display: flex; }
.mic:hover { background: rgba(255, 255, 255, 0.13); color: var(--ix-text); }
.mic:active { transform: scale(0.9); }
.mic .glyph { transition: transform 220ms var(--ix-spring), opacity 140ms ease; }
.mic .bars { align-items: center; gap: 2px; height: 12px; }
.mic .bars i { display: block; width: 2px; height: 12px; border-radius: 1px; background: #fff; transform: scaleY(0); transition: transform 180ms var(--ix-ease); }
.mic .bars i:nth-child(2) { transition-delay: 30ms; }
.mic .bars i:nth-child(3) { transition-delay: 60ms; }
.mic[data-state="slow"] .glyph { animation: ix-wait 1.1s ease-in-out infinite alternate; }
@keyframes ix-wait { from { opacity: 0.85; } to { opacity: 0.3; } }
.mic[data-state="on"] { background: var(--ix-accent); color: #fff; }
.mic[data-state="on"] .glyph { transform: scale(0.4); opacity: 0; }
.mic[data-state="on"] .bars i { transform: scaleY(var(--h, 0.25)); transition: transform 90ms linear; }
.mic::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: 0 0 0 1.5px var(--ix-accent); opacity: 0; pointer-events: none; }
.mic[data-ping]::after { animation: ix-ping 520ms var(--ix-ease); }
@keyframes ix-ping { from { opacity: 0.7; transform: scale(1); } to { opacity: 0; transform: scale(1.55); } }
.mic[data-shake] { animation: ix-shake 280ms ease; }
@keyframes ix-shake { 25% { transform: translateX(-2px); } 75% { transform: translateX(2px); } }
/* While it listens, send keeps quiet even with words in the box. */
.note[data-voice] .send[data-ready] { background: rgba(255, 255, 255, 0.1); color: var(--ix-dim); }
/* The words, on a layer exactly over the text box (same font, same box), while they arrive. */
.voice-text {
  display: none; position: absolute; inset: 2px 0 0; overflow: hidden; pointer-events: none;
  font: 12.5px/20px var(--ix-sans); color: var(--ix-text); white-space: pre-wrap; overflow-wrap: break-word;
}
.note[data-voice] .voice-text { display: block; }
.note[data-voice] .note-input { color: transparent; caret-color: transparent; }
/* Each new word fades in where it stands, from a soft focus to sharp, in turn (--d sets its place on the
   reveal timeline); nothing moves. Words still settling sit a touch lighter and firm up slowly. */
/* The mic's tip, above it, like the pill's. */
.card-tip {
  position: absolute; z-index: 3; pointer-events: none; padding: 5px 8px; border-radius: 7px; white-space: nowrap;
  background: #2A2A30; color: var(--ix-text); font: 500 11px/1 var(--ix-sans);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08) inset, var(--ix-shadow);
  opacity: 0; transform: translateY(calc(-100% - 6px)) translateY(2px); transition: opacity 120ms ease, transform 120ms ease;
}
.card-tip[data-show] { opacity: 1; transform: translateY(calc(-100% - 6px)); }
.card-tip[data-below] { transform: translateY(6px) translateY(-2px); }
.card-tip[data-below][data-show] { transform: translateY(6px); }
/* A declaration, in full: as code, wrapping if it's long, the resolved value dimmer after it. */
.card-tip[data-code] { max-width: 300px; white-space: normal; overflow-wrap: anywhere; font: 500 11px/1.45 var(--ix-mono); padding: 6px 9px; }
.card-tip .tip-res { margin-left: 8px; color: var(--ix-dim); }
.card-tip .tip-note { display: block; margin-top: 4px; font: 500 10.5px/1.3 var(--ix-sans); color: var(--ix-faint); }
.voice-text .w { transition: color 480ms ease; }
.voice-text .w.new { animation: ix-word 320ms ease-out var(--d, 0ms) both; }
.voice-text .w.settling { color: rgba(244, 244, 245, 0.72); }
@keyframes ix-word { from { opacity: 0; filter: blur(2px); } }
.voice-text .caret {
  display: inline-block; width: 1.5px; height: 15px; margin-left: 1px; vertical-align: -3px; background: var(--ix-text);
  animation: ix-caret-in 1ms linear var(--d, 0ms) both, ix-blink 1.06s steps(1) var(--d, 0ms) infinite;
}
@keyframes ix-caret-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes ix-blink { 50% { opacity: 0; } }
.status {
  display: flex; align-items: center; gap: 7px; padding: 7px 9px; border-radius: 8px;
  background: var(--ix-bg-2); font: 12px/1.35 var(--ix-sans); color: var(--ix-text);
}
.status[data-kind="error"] { color: #FFB4C9; }
.status svg { animation: ix-check 360ms var(--ix-spring) both; }
@keyframes ix-check { from { transform: scale(0.4); opacity: 0; } to { transform: none; opacity: 1; } }
.status-wrap .status { margin-top: 8px; }
.link { display: flex; align-items: center; gap: 5px; padding: 4px 6px; border-radius: 6px; font: 500 11px/1 var(--ix-sans); color: var(--ix-dim); }
.link:hover { color: var(--ix-text); background: var(--ix-bg-2); }
@keyframes ix-pulse { 0%, 100% { transform: none } 30% { transform: translateX(-4px) } 60% { transform: translateX(3px) } }
.card[data-pulse] { animation: ix-pulse 260ms ease; }

/* ---------- markers and their preview ---------- */
.marker {
  position: fixed; left: 0; top: 0; width: 22px; height: 22px; pointer-events: auto;
  /* A pin: round, with the bottom-left corner drawn to a point on the element. */
  border-radius: 11px 11px 11px 2px; transform-origin: 1px 21px;
  background: #17171C; color: #fff; font: 700 11.5px/1 var(--ix-sans);
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 0 0 1.5px #fff, 0 2px 6px rgba(0, 0, 0, 0.28);
  transition: transform 180ms var(--ix-ease), opacity 200ms ease, box-shadow 180ms ease;
}
.marker:hover { transform: scale(1.14); box-shadow: 0 0 0 1.5px #fff, 0 4px 12px rgba(0, 0, 0, 0.3); }
.marker:active { transform: scale(0.96); transition-duration: 80ms; }
/* A new note: the marker pops into place. */
.marker[data-born] { animation: ix-pop 460ms var(--ix-spring) both; }
/* It grows out of its point, so it reads as coming from the element. */
@keyframes ix-pop { 0% { transform: scale(0); opacity: 0; } 50% { opacity: 1; } 100% { transform: none; } }
.ghost {
  position: fixed; pointer-events: none; border-radius: 4px;
  box-shadow: 0 0 0 1px rgba(23, 23, 28, 0.55), 0 0 0 3px rgba(255, 255, 255, 0.5);
  transition: opacity 140ms ease;
}
.ghost[data-state="enter"], .ghost[data-state="out"] { opacity: 0; }
.marker[data-gone] { transform: scale(0.4); opacity: 0; transition: transform 200ms var(--ix-ease-in), opacity 160ms ease; }
.marker[data-nested]::after {
  content: ''; position: absolute; right: -4px; bottom: -4px; width: 8px; height: 8px; border-radius: 4px;
  background: var(--ix-accent); box-shadow: 0 0 0 1.5px #fff;
}
.marker[data-lost] { opacity: 0.45; box-shadow: 0 0 0 1.5px #fff, 0 0 0 3px rgba(23, 23, 28, 0.25); }
.preview {
  position: fixed; left: 0; top: 0; width: max-content; max-width: 280px; pointer-events: none;
  padding: 8px 10px; border-radius: 10px; background: var(--ix-bg); box-shadow: var(--ix-shadow);
  transition: opacity 140ms ease, transform 200ms var(--ix-ease);
}
.preview[data-state="enter"] { opacity: 0; transform: translateY(3px) scale(0.98); }
.preview[data-state="out"] { opacity: 0; transition-duration: 90ms; }
.preview-head { font: 600 10.5px/1.3 var(--ix-sans); color: var(--ix-dim); margin-bottom: 3px; }
.preview-head span { font-family: var(--ix-mono); font-weight: 500; }
.preview-text {
  font: 12px/1.45 var(--ix-sans); color: var(--ix-text); white-space: pre-wrap; overflow-wrap: anywhere;
  /* A long note: its first lines, then a fade; the whole of it opens with a click. */
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; overflow: hidden;
}
.preview-lost { margin-top: 5px; font: 11px/1.3 var(--ix-sans); color: var(--ix-faint); }

/* ---------- hold Shift: spacing ---------- */
.spacing { position: fixed; inset: 0; pointer-events: none; transition: opacity 140ms ease; }
.spacing[data-state="enter"] { opacity: 0; }
.spacing[data-state="out"] { opacity: 0; transition-duration: 90ms; }
.band { position: fixed; }
.band.padding { background: rgba(255, 61, 138, 0.2); }
.band.margin { background: rgba(245, 199, 126, 0.28); }
.band.gap { background: rgba(125, 211, 252, 0.32); }
.sp-label {
  position: fixed; transform: translate(-50%, -50%); padding: 1px 5px; border-radius: 4px;
  /* Every number Shift shows, spacing or distance, is one pink chip. */
  background: var(--ix-accent); color: #fff; font: 600 10px/1.4 var(--ix-mono); white-space: nowrap;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
}
/* dragging across a section */
.marquee-layer { position: fixed; inset: 0; pointer-events: none; transition: opacity 140ms ease; }
.marquee-layer[data-state="enter"], .marquee-layer[data-state="out"] { opacity: 0; }
.marquee { position: fixed; border: 1px solid var(--ix-accent); background: rgba(255, 61, 138, 0.06); border-radius: 2px; }
.marquee[data-held] { border-style: dashed; background: transparent; border-radius: 5px; }
.member {
  position: fixed; border: 1.5px solid var(--ix-accent); border-radius: 3px;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.5);
}
.marquee-count {
  position: fixed; transform: translate(4px, 4px); padding: 1px 5px; border-radius: 4px;
  background: var(--ix-accent); color: #fff; font: 600 10px/1.4 var(--ix-mono);
}
/* distance between two elements */
.anchor-box { position: fixed; box-shadow: 0 0 0 1.5px var(--ix-accent); border-radius: 2px; }
.ruler { position: fixed; background: var(--ix-accent); }
.ruler.h { height: 1px; }
.ruler.v { width: 1px; }
.ruler::before, .ruler::after { content: ''; position: absolute; background: var(--ix-accent); }
.ruler.h::before, .ruler.h::after { top: -3px; width: 1px; height: 7px; }
.ruler.h::before { left: 0; } .ruler.h::after { right: 0; }
.ruler.v::before, .ruler.v::after { left: -3px; height: 1px; width: 7px; }
.ruler.v::before { top: 0; } .ruler.v::after { bottom: 0; }
.guide { position: fixed; }
.guide.h { height: 0; border-top: 1px dashed var(--ix-accent); }
.guide.v { width: 0; border-left: 1px dashed var(--ix-accent); }

/* a line above the pill while something lasts: frozen, or counting down to it */
.bar-status {
  position: fixed; right: var(--ix-bar-x); bottom: calc(var(--ix-bar-y) + 50px); pointer-events: none; padding: 6px 10px; border-radius: 8px;
  background: var(--ix-bg); color: var(--ix-text); font: 500 11.5px/1 var(--ix-sans); white-space: nowrap;
  box-shadow: 0 0 0 1px rgba(255, 61, 138, 0.45), var(--ix-shadow);
  transition: opacity 160ms ease, transform 200ms var(--ix-ease);
}
.bar-status[data-state="enter"] { opacity: 0; transform: translateY(4px); }
.bar-status[data-state="out"] { opacity: 0; transition-duration: 120ms; }

/* The pill and what belongs to it (Settings, the tour, the Frozen line, its tips) sit above a note card,
   which is drawn later and would otherwise cover them. */
.bar, .settings, .tour, .bar-status { z-index: 5; }
/* Inside a frame of a page that runs Inspeck: no pill of its own; the page's pill is the one. */
.ix[data-quiet] :is(.bar, .tip, .bar-status, .settings, .tour) { display: none !important; }
.tip { z-index: 6; }

/* the first-run tour: one card above the pill, a step at a time */
.tour {
  position: fixed; right: var(--ix-bar-x); bottom: calc(var(--ix-bar-y) + 50px); width: 248px; padding: 12px 13px 11px; border-radius: 11px;
  background: var(--ix-bg); color: var(--ix-text); box-shadow: var(--ix-shadow); font-family: var(--ix-sans);
  pointer-events: auto; transition: opacity 180ms ease, transform 240ms var(--ix-ease);
}
.ix[data-bar-h="left"] :is(.bar-status, .tour, .settings) { right: auto; left: var(--ix-bar-x); }
.ix[data-bar-v="top"] :is(.bar-status, .tour, .settings) { bottom: auto; top: calc(var(--ix-bar-y) + 50px); }
.tour[data-state="enter"] { opacity: 0; transform: translateY(6px); }
.tour[data-state="out"] { opacity: 0; transform: translateY(4px); transition-duration: 140ms; }
.tour-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.tour-dots { display: flex; gap: 4px; }
.tour-dot { width: 5px; height: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.2); transition: width 200ms var(--ix-ease), background 200ms ease; }
.tour-dot.on { width: 12px; background: var(--ix-accent); }
.tour-link:hover { color: var(--ix-text); }
.tour-link { font: 500 11px/1 var(--ix-sans); color: var(--ix-faint); padding: 2px 0; }
.tour-body { animation: ix-fade-in 200ms ease both; }
.tour-title { margin: 0 0 5px; font: 600 14px/1.2 var(--ix-sans); color: #fff; }
.tour-line { margin: 0; font: 12.5px/1.55 var(--ix-sans); color: var(--ix-dim); }
.tour-k { font: 500 11px/1 var(--ix-mono); padding: 2px 6px; border-radius: 5px; background: rgba(255, 61, 138, 0.16); color: #FF8AB8; white-space: nowrap; }
.tour-foot { display: flex; justify-content: flex-end; margin-top: 11px; }
.tour-next {
  font: 600 11.5px/1 var(--ix-sans); padding: 7px 12px; border-radius: 7px; background: var(--ix-accent); color: #fff;
  transition: background 120ms ease, transform 120ms var(--ix-ease);
}
.tour-next:hover { background: var(--ix-accent-ink); }
.tour-next:active { transform: scale(0.96); }

/* Settings: a small panel from the pill, one segmented choice per row */
.settings {
  position: fixed; right: var(--ix-bar-x); bottom: calc(var(--ix-bar-y) + 50px); width: 252px; padding: 14px 14px 16px; border-radius: 12px;
  background: var(--ix-bg); color: var(--ix-text); box-shadow: var(--ix-shadow); font-family: var(--ix-sans);
  pointer-events: auto; transition: opacity 160ms ease, transform 220ms var(--ix-ease);
  box-sizing: border-box; max-height: calc(100vh - var(--ix-bar-y) - 62px); overflow: hidden auto; scrollbar-width: none;
}
.settings::-webkit-scrollbar { display: none; }
.settings[data-state="enter"] { opacity: 0; transform: translateY(5px) scale(0.98); }
.settings[data-state="out"] { opacity: 0; transform: translateY(3px); transition-duration: 120ms; }
/* The Frozen line sits where the panel opens: it steps aside while the panel is up. */
.ix:has(.settings:not([hidden]):not([data-state="out"])) .bar-status { opacity: 0; }
/* An on/off row: the label, and a switch at the end. */
.switch {
  position: relative; flex: none; width: 30px; height: 18px; border-radius: 9px; background: rgba(255, 255, 255, 0.14);
  transition: background 160ms ease;
}
.switch .knob {
  position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 7px; background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); transition: transform 200ms var(--ix-ease);
}
.switch[aria-checked="true"] { background: var(--ix-accent); }
.switch[aria-checked="true"] .knob { transform: translateX(12px); }
/* A newer Inspeck is out: how to get it, under its switch. */
/* With Auto-send on: what to send in the Claude chat, opening under the switch. */
.listen-wrap { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 260ms var(--ix-ease), opacity 200ms ease; }
.listen-wrap[data-open] { grid-template-rows: 1fr; opacity: 1; }
.listen { min-height: 0; overflow: hidden; }
.listen-line { margin: 10px 0 7px; font: 500 10.5px/1.45 var(--ix-sans); color: var(--ix-dim); white-space: normal; }
.listen-ok { display: flex; align-items: center; gap: 6px; margin-bottom: 0; color: #7EE2A8; }
.listen-ok[hidden], .listen > div[hidden] { display: none; }
.listen-msg {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 6px 6px 10px; border-radius: 7px;
  background: rgba(255, 61, 138, 0.08); box-shadow: inset 0 0 0 1px rgba(255, 61, 138, 0.28);
  font: 500 11.5px/1.2 var(--ix-sans); color: #fff; user-select: text;
}
.listen-copy {
  flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 5px; color: var(--ix-dim);
  transition: background 140ms ease, color 140ms ease;
}
.listen-copy:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
.listen-copy[data-copied] { color: #7EE2A8; }
.listen-copy[data-copied] svg { animation: ix-check 320ms var(--ix-ease) both; }

/* The explanation spans the row, above it, so it never runs off the panel's edge. */

/* Changing page in Settings: the old page drifts out and fades quickly while the new one drifts in a beat
   later and settles slowly, so the two cross rather than swap. Both share one grid cell while they cross;
   the panel's height goes from the old page's to the new one's in the same time, then fits its page. */
.settings { --ix-page: cubic-bezier(0.32, 0.72, 0, 1); display: grid; transition: opacity 160ms ease, transform 220ms var(--ix-ease), height 320ms var(--ix-page); }
.settings[style*="height"] { overflow: hidden; }
.set-view { grid-area: 1 / 1; min-width: 0; align-self: start; }
.set-view[data-off] { display: none; }
.set-view[data-out] { pointer-events: none; }
.set-view[data-out="forward"] { animation: ix-page-out-left 180ms cubic-bezier(0.4, 0, 1, 1) both; }
.set-view[data-out="back"] { animation: ix-page-out-right 180ms cubic-bezier(0.4, 0, 1, 1) both; }
.set-view[data-in="forward"] { animation: ix-page-in-right 320ms var(--ix-page) 50ms both; }
.set-view[data-in="back"] { animation: ix-page-in-left 320ms var(--ix-page) 50ms both; }
@keyframes ix-page-out-left { to { opacity: 0; transform: translateX(-18px); filter: blur(1px); } }
@keyframes ix-page-out-right { to { opacity: 0; transform: translateX(18px); filter: blur(1px); } }
@keyframes ix-page-in-right { from { opacity: 0; transform: translateX(22px); } }
@keyframes ix-page-in-left { from { opacity: 0; transform: translateX(-22px); } }
/* The way there: a row under a hairline, the whole row the button */
/* and back: the page's title is the button, its chevron pointing home */
.set-back { display: inline-flex; align-items: center; gap: 3px; margin: -3px 0 13px -5px; padding: 3px 7px 3px 3px; border-radius: 6px; font: 600 12.5px/1 var(--ix-sans); color: #fff; transition: background 140ms ease; }
.set-back:hover { background: rgba(255, 255, 255, 0.05); }
.set-back-icon { display: inline-flex; color: var(--ix-faint); transform: rotate(180deg); transition: transform 180ms var(--ix-ease), color 140ms ease; }
.set-back:hover .set-back-icon { color: var(--ix-text); transform: rotate(180deg) translateX(2px); }

/* A key, drawn as a keycap: a little lighter on top, a dark edge below. Pressed, it sinks and turns pink. */
.cap {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 18px; height: 18px; padding: 0 5px;
  border-radius: 5px; font: 600 10.5px/1 var(--ix-sans); color: rgba(244, 244, 245, 0.8);
  background: linear-gradient(180deg, #2D2D32, #232327);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 1px 0 rgba(0, 0, 0, 0.55);
  transition: transform 80ms ease, box-shadow 140ms ease, color 140ms ease, background 140ms ease;
}
/* A letter in the sans is a bare stroke (I reads as |): letters take the mono, whose I has its bars. */
.cap.letter { font: 600 11px/1 var(--ix-mono); }
.cap[data-down] {
  transform: translateY(1px); color: #fff; background: linear-gradient(180deg, #3B2531, #2D1C25);
  box-shadow: inset 0 0 0 1px rgba(255, 61, 138, 0.65), 0 0 0 rgba(0, 0, 0, 0);
}
/* One list: what it does on the left, how on the right. */
.sc-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; height: 27px; }
.sc-label { font: 500 11.5px/1 var(--ix-sans); color: rgba(244, 244, 245, 0.84); white-space: nowrap; }
.sc-keys { display: inline-flex; align-items: center; gap: 3px; flex: none; }
.sc-hold { margin-right: 3px; font: 500 10.5px/1 var(--ix-sans); color: var(--ix-faint); }
/* Done with the pointer: a word, not a keycap. */
.sc-pointer { font: 500 10.5px/1 var(--ix-sans); color: var(--ix-dim); }

/* A keycap inside a line of text sits on it, a size down. */
.bar-status .cap { min-width: 16px; height: 16px; padding: 0 4px; margin: 0 2px; font-size: 10px; color: #fff; vertical-align: middle; }

/* small label that appears above a toolbar button on hover */
.tip {
  position: fixed; pointer-events: none; padding: 5px 8px; border-radius: 7px;
  background: var(--ix-bg); color: var(--ix-text); font: 500 11px/1 var(--ix-sans);
  box-shadow: var(--ix-shadow); white-space: nowrap; display: flex; gap: 6px; align-items: center;
  opacity: 0; transform: translateY(2px); transition: opacity 120ms ease, transform 120ms ease;
}
.tip[data-show] { opacity: 1; transform: none; }
.kbd { padding: 1px 5px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.24); font: 600 10px/1.3 var(--ix-sans); color: var(--ix-dim); }

/* ================= Round 8 design =================
   One surface (Agentation's: flat #1A1A1A, an 8% white ring, a soft shadow), three text sizes (13/20, 12/16,
   11/16), icons at 12, 16 and 20, heights of 16, 20, 24, 28, 32 and 40, radii of 4, 6, 8, 16 and round.
   Pink only for what is on or needs you. These rules come after the older ones on purpose and win over them. */
:host {
  --ix-bg: #1A1A1A;
  --ix-text: rgba(255, 255, 255, 0.92);
  --ix-dim: rgba(255, 255, 255, 0.62);
  --ix-faint: rgba(255, 255, 255, 0.42);
  --ix-line: rgba(255, 255, 255, 0.08);
  --ix-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08), 0 4px 24px rgba(0, 0, 0, 0.3);
  --ix-c-prop: rgba(255, 255, 255, 0.42);
  --ix-c-kw: #F5C77E;
  --ix-c-hex: #F5C77E;
  --ix-c-punct: rgba(255, 255, 255, 0.42);
  --ix-ok: #8FD9A8;
  --ix-bad: #F87171;
}
.ix { font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }

/* toolbar */
.bar { background: var(--ix-bg); box-shadow: var(--ix-shadow); }
.bar .logo { color: var(--ix-text); }
.bar .btn { color: var(--ix-dim); }
.bar .btn:hover { background: rgba(255, 255, 255, 0.08); color: var(--ix-text); }
.bar .btn:active { transform: scale(0.92); }
.bar .btn[aria-pressed="true"] { background: rgba(255, 255, 255, 0.12); color: #FF7AB0; }
.bar .btn[data-armed] { background: rgba(255, 61, 138, 0.2); color: #FF7AB0; }
.bar .btn[data-action="close"] { margin-left: 9px; }
.bar .btn[data-action="close"]::before { content: ''; position: absolute; left: -5px; top: 8px; width: 1px; height: 16px; background: rgba(255, 255, 255, 0.12); }
.tip { padding: 0 8px; height: 24px; border-radius: 8px; font: 400 12px/16px var(--ix-sans); gap: 8px; }
.tip:has(.kbd) { padding-right: 4px; }
.kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border: 0; border-radius: 4px; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2); font: 400 11px/16px var(--ix-sans); color: var(--ix-dim); }
.bar-status { padding: 0 8px; height: 24px; display: flex; align-items: center; border-radius: 999px; font: 400 12px/16px var(--ix-sans); box-shadow: var(--ix-shadow); }
.bar-status .cap { min-width: 16px; height: 16px; font-size: 11px; border-radius: 4px; background: none; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2); color: var(--ix-dim); }

/* the CSS card */
/* Above the element's outline, so a tip on the card's top line never has the outline drawn through it. */
.card { z-index: 4; padding: 12px; border-radius: 16px; background: var(--ix-bg); box-shadow: var(--ix-shadow); }
.card[data-pinned] { box-shadow: var(--ix-shadow); }
.card-head { gap: 8px; height: 28px; padding: 0; margin: 0; border: 0; }
.card-head .label { font: 400 12px/16px var(--ix-sans); color: var(--ix-dim); }
.card-head .label[data-dim] { color: var(--ix-faint); }
.card-head .size { display: inline-flex; align-items: center; gap: 6px; padding-left: 8px; font: 400 11px/16px var(--ix-sans); color: var(--ix-dim); }
.card-head .size svg { color: var(--ix-faint); }
.card-head .pin-n { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 20px; height: 20px; border-radius: 999px; background: var(--ix-accent); color: #fff; font: 600 11px/1 var(--ix-sans); }
/* The number trimmed to its capital height, so it sits in the exact centre (a line box leaves it a pixel low). */
.ini { display: block; text-box: trim-both cap alphabetic; }
@supports not (text-box: trim-both cap alphabetic) { .ini { translate: 0 -1px; } }
.card .tools { margin-left: 8px; gap: 4px; }
.tool { width: 28px; height: 28px; border-radius: 999px; color: var(--ix-faint); }
.tool:hover { background: rgba(255, 255, 255, 0.08); color: var(--ix-text); }
/* The chevron is on every card now, hovering or written in: it no longer slides in, which made it jump when a
   click turned the hover card into a note. Only its turn (folding the CSS) moves. */
.chev { margin-right: 0; color: var(--ix-faint); animation: none; }
.card[data-pinned] .card-head:hover .chev, .card[data-pinned] .card-head:hover .label { color: var(--ix-text); }
.css { margin-top: 4px; font: 400 13px/20px var(--ix-sans); color: #F5C77E; }
.decl { align-items: center; min-height: 28px; }
.decl > .c-prop { width: 96px; font: 400 12px/16px var(--ix-sans); color: var(--ix-c-prop); }
.decl > .c-punct { display: none; }
/* Plain inline text (a flex box would drop the spaces between its parts: 1px solid, flex · column).
   When a row is too long, what it comes to gives way first; the value as written keeps its room. */
.decl > .val { color: #F5C77E; flex: 0 0 auto; max-width: calc(100% - 96px); }
.decl > .res { flex: 0 1 auto; min-width: 0; max-width: none; }
.val .tok, .val .pv { vertical-align: middle; }
.val .sw { vertical-align: -1px; }
.decl > .val .c-fn, .decl > .val .c-punct { color: var(--ix-faint); }
.decl > .more { margin-left: 6px; }
.decl.empty { font: 400 12px/16px var(--ix-sans); color: var(--ix-faint); }
.res { margin-left: 6px; color: var(--ix-faint); }
.res:has(> .sw:first-child) { margin-left: 6px; }
/* The system font sits a little low in its line: an 18px line with 2px under it centres the name in the box. */
.tok { display: inline-flex; align-items: center; height: 20px; padding: 0 6px 2px; border-radius: 8px; color: #7DD3FC; background: rgba(125, 211, 252, 0.08); box-shadow: inset 0 0 0 1px rgba(125, 211, 252, 0.4); line-height: 18px; }
.sw { width: 12px; height: 12px; border-radius: 4px; margin: 0 6px 0 0; vertical-align: -2px; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.28); }
.pv { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.pv svg { color: var(--ix-faint); flex: none; }
.pv + .pv { margin-left: 12px; }

/* the note box and its footer */
.note-wrap .note { margin-top: 12px; }
.note { display: block; padding: 8px 12px; border-radius: 8px; background: rgba(255, 255, 255, 0.05); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1); }
.note:focus-within { box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.32); }
.note-field { min-width: 0; }
.note-input { margin-top: 0; min-width: 0; font: 400 13px/20px var(--ix-sans); caret-color: var(--ix-accent); }
.note-input::placeholder { color: var(--ix-faint); }
.voice-text { inset: 0; font: 400 13px/20px var(--ix-sans); }
.voice-text .caret { width: 1px; height: 16px; background: var(--ix-accent); }
.note-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 28px; margin-top: 8px; }
.note-foot .end { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.listening { display: none; align-items: center; gap: 8px; padding-left: 4px; font: 400 12px/16px var(--ix-sans); color: var(--ix-dim); }
.listening i { width: 6px; height: 6px; border-radius: 999px; background: var(--ix-accent); box-shadow: 0 0 0 4px rgba(255, 61, 138, 0.2); }
.card[data-listening] .listening { display: inline-flex; }
.card[data-listening] .note-foot .link { display: none; }
.send { align-self: center; width: 28px; height: 28px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.3); }
.send[data-ready] { background: var(--ix-accent); color: #fff; }
.card[data-voice] .send[data-ready] { background: var(--ix-accent); color: #fff; }
.mic { align-self: center; width: 28px; height: 28px; border-radius: 999px; background: transparent; color: var(--ix-faint); }
.mic:hover { background: rgba(255, 255, 255, 0.08); color: var(--ix-text); }
.mic[data-state="on"] { background: rgba(255, 255, 255, 0.12); color: var(--ix-text); }
.mic::after { box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.4); }
.card[data-voice] .voice-text { display: block; }
.card[data-voice] .note-input { color: transparent; caret-color: transparent; }
.card-tip { display: flex; align-items: center; height: 24px; padding: 0 8px; border-radius: 8px; background: var(--ix-bg); font: 400 12px/16px var(--ix-sans); box-shadow: var(--ix-shadow); }
.card-tip[data-code] { display: block; height: auto; }
.card-tip[data-code] { font: 400 12px/16px var(--ix-mono); padding: 8px 12px; }
.status { display: flex; align-items: flex-start; gap: 8px; padding: 0; border-radius: 0; background: none; font: 400 12px/16px var(--ix-sans); color: var(--ix-dim); }
.status[data-kind="error"] { color: var(--ix-dim); }
.status[data-kind="error"]::before { content: ''; flex: none; width: 6px; height: 6px; margin-top: 5px; border-radius: 999px; background: var(--ix-accent); }
.status[data-kind="ok"] { align-items: center; gap: 6px; color: var(--ix-ok); }
.status-wrap .status { margin-top: 8px; }
.link { height: 28px; gap: 6px; padding: 0 10px 0 8px; margin-left: 0; border-radius: 999px; font: 400 12px/16px var(--ix-sans); color: var(--ix-dim); }
.link svg { color: var(--ix-faint); }
.link:hover { background: rgba(255, 255, 255, 0.08); color: var(--ix-text); }

/* pins and their preview */
.marker { width: 20px; height: 20px; border-radius: 999px; background: var(--ix-accent); color: #fff; font: 600 11px/1 var(--ix-sans); box-shadow: 0 0 0 2px #fff, 0 2px 6px rgba(0, 0, 0, 0.22); transform-origin: center; }
.marker:hover { box-shadow: 0 0 0 2px #fff, 0 0 0 6px rgba(255, 61, 138, 0.25); }
.preview { padding: 8px 12px; border-radius: 8px; max-width: 240px; background: var(--ix-bg); box-shadow: var(--ix-shadow); }
.preview-head { font: 400 11px/16px var(--ix-sans); color: var(--ix-faint); }
.preview-text { font: 400 12px/16px var(--ix-sans); color: var(--ix-text); }
.preview-lost { font: 400 12px/16px var(--ix-sans); color: var(--ix-dim); }

/* settings: the two features first, then a line, then the quiet rows */
.settings { width: 264px; padding: 10px 8px; border-radius: 16px; background: var(--ix-bg); box-shadow: var(--ix-shadow); }
.set-row2 { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; height: 48px; padding: 0 8px; border-radius: 8px; text-align: left; }
.set-row2 .tx { display: flex; flex-direction: column; min-width: 0; }
.set-row2 .t { font: 400 13px/20px var(--ix-sans); color: var(--ix-text); }
.set-row2 .s { font: 400 12px/16px var(--ix-sans); color: var(--ix-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.set-row1 { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; height: 32px; padding: 0 8px; border-radius: 8px; font: 400 13px/20px var(--ix-sans); color: var(--ix-text); text-align: left; }
button.set-row1:hover, button.set-row2:hover { background: rgba(255, 255, 255, 0.05); }
.set-end { display: inline-flex; align-items: center; gap: 4px; color: var(--ix-faint); }
.set-line { height: 1px; margin: 6px 0; background: var(--ix-line); }
/* A picker's menu may reach past the panel's edge: while one is open the panel doesn't clip. */
.settings[data-menu] { overflow: visible; }
.preview-head span { font-family: var(--ix-sans); }
.set-row2.set-toggle { border-top: 0; padding: 0 8px; }
.set-row1.set-nav, .set-row2.set-nav { margin: 0; width: 100%; font: inherit; }
.set-row1.set-nav { font: 400 13px/20px var(--ix-sans); }
.listen-wrap .listen { padding-top: 0; }
.pick { display: inline-flex; align-items: center; gap: 2px; height: 24px; margin-right: -4px; padding: 0 4px 0 8px; border-radius: 6px; font: 400 13px/20px var(--ix-sans); color: var(--ix-dim); }
.pick svg { color: var(--ix-faint); }
.pick:hover, .pick[aria-expanded="true"] { background: rgba(255, 255, 255, 0.08); }
.set-menu { position: absolute; right: 4px; top: calc(100% - 2px); z-index: 2; width: 112px; padding: 4px; border-radius: 8px; background: var(--ix-bg); box-shadow: var(--ix-shadow); }
.set-menu .seg-opt { display: flex; align-items: center; justify-content: space-between; width: 100%; height: 28px; padding: 0 8px; border-radius: 4px; background: none; box-shadow: none; font: 400 13px/20px var(--ix-sans); color: var(--ix-dim); text-align: left; }
.set-menu .seg-opt:hover { background: rgba(255, 255, 255, 0.05); color: var(--ix-text); }
.set-menu .seg-opt[aria-checked="true"] { background: rgba(255, 255, 255, 0.08); color: var(--ix-text); box-shadow: none; }
.set-menu .seg-opt svg { display: none; }
.set-menu .seg-opt[aria-checked="true"] svg { display: block; }
.switch { width: 24px; height: 16px; border-radius: 999px; background: rgba(255, 255, 255, 0.16); }
.switch .knob { width: 12px; height: 12px; }
.switch[aria-checked="true"] .knob { transform: translateX(8px); }
.listen-line { margin: 0; padding: 0 8px 8px; font: 400 12px/16px var(--ix-sans); color: var(--ix-dim); }
.listen-ok { color: var(--ix-ok); }
.listen-msg { margin: 0 8px 8px; padding: 8px 8px 8px 12px; border-radius: 8px; background: rgba(255, 255, 255, 0.05); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1); font: 400 13px/20px var(--ix-sans); color: var(--ix-text); }
.listen-copy { width: 24px; height: 24px; border-radius: 999px; color: var(--ix-faint); }
.listen-copy[data-copied] { color: var(--ix-ok); }
.set-back { margin: 0 0 2px; padding: 0 8px; height: 32px; width: 100%; gap: 6px; border-radius: 8px; font: 600 13px/20px var(--ix-sans); color: var(--ix-text); }
.set-back-icon { color: var(--ix-faint); }
.sc-list { padding: 0; }
.sc-row { height: 32px; padding: 0 8px; gap: 12px; }
.sc-label { font: 400 13px/20px var(--ix-sans); color: var(--ix-text); }
.sc-hold, .sc-pointer { font: 400 13px/20px var(--ix-sans); color: var(--ix-dim); margin-right: 4px; }
.sc-keys { gap: 4px; }
.sc-or { margin: 0 2px; font: 400 12px/16px var(--ix-sans); color: var(--ix-faint); }
.cap { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 4px; background: rgba(255, 255, 255, 0.08); box-shadow: none; font: 400 11px/16px var(--ix-sans); color: var(--ix-text); }
.cap.letter { font: 400 11px/16px var(--ix-sans); }
.cap[data-down] { background: rgba(255, 61, 138, 0.2); box-shadow: inset 0 0 0 1px rgba(255, 61, 138, 0.65); }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 1ms !important; animation-delay: 0ms !important; transition-delay: 0ms !important; }
  .bar, .bar .logo, .bar .btn, .card, .outline, .preview, .marker, .reveal { transition-duration: 120ms !important; }
  .card[data-state], .preview[data-state], .bar .btn { transform: none !important; }
  .set-view, .cap { animation: none !important; transform: none !important; }
  .settings { transition-duration: 120ms !important; }
}
`
