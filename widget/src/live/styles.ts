/* The live widget's look: the notes widget's language in light. One white surface (an 8% ring and a soft shadow),
 * type at 13/20, 12/16 and 11/16, icons at 12, 16 and 20, round buttons, one avatar size (24), and pink only for
 * posting, counts and what's on. Blue is kept for links: a comment's replies, and the page it's on.
 * Every size below is one of 2/4/6/8/12/16 (space) or 16/20/24/28/32/40 (height); radii are 4, 8, 16 or round. */
import { SPACING_CSS } from '../spacing'

export const CSS = `
:host { all: initial; }
.lx {
  --k-bg: #fff; --k-t1: rgba(0,0,0,.88); --k-t2: rgba(0,0,0,.56); --k-t3: rgba(0,0,0,.4);
  --k-line: rgba(0,0,0,.08); --k-hover: rgba(0,0,0,.05); --k-row: rgba(0,0,0,.04);
  --k-well: rgba(0,0,0,.03); --k-field: rgba(0,0,0,.025);
  --k-pink: #FF3D8A; --k-pink-soft: rgba(255,61,138,.1); --k-pink-ink: #E62E78; --k-blue: #2563EB; --k-ok: #16A34A;
  /* Option's spacing, drawn by the plugin's own code (../spacing), in the same pink and mono. */
  --ix-accent: var(--k-pink); --ix-mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace;
  /* The CSS card's values and tokens: the plugin's amber and sky, deep enough to read on white. */
  --k-val: #B45309; --k-tok: #0369A1;
  --k-shadow: 0 0 0 1px rgba(0,0,0,.08), 0 4px 24px rgba(0,0,0,.12);
  --k-lift: 0 0 0 1px rgba(0,0,0,.08), 0 16px 40px rgba(0,0,0,.18);
  /* Motion, as in notes: arriving on a long soft ease-out, leaving on a short ease-in. */
  --k-ease: cubic-bezier(.22,1,.36,1); --k-ease-in: cubic-bezier(.4,0,1,1); --k-ease-io: cubic-bezier(.65,0,.35,1);
  --k-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", sans-serif;
  position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;
  font: 400 13px/20px var(--k-sans); color: var(--k-t1); -webkit-font-smoothing: antialiased; color-scheme: light;
}
.lx * { box-sizing: border-box; }
/* :where() keeps the reset at the lowest rank, so each button's own padding and look win. */
.lx :where(button) { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
.lx svg { flex: none; display: block; }
.lx [hidden] { display: none !important; }
.lx button:focus-visible { outline: 2px solid var(--k-pink); outline-offset: 1px; }
.lx input:focus-visible, .lx textarea:focus-visible { outline: 0; }

/* Shared pieces: a 28 round icon button, pills, a key cap, the avatar. */
.ib { width: 28px; height: 28px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; flex: none;
  color: var(--k-t3) !important; transition: background-color 140ms ease, color 140ms ease, transform 120ms var(--k-ease); }
.ib:hover { background: var(--k-hover); color: var(--k-t1) !important; }
.ib:active { transform: scale(.92); }
.pill { display: inline-flex; align-items: center; height: 28px; padding: 0 12px; border-radius: 999px; font-size: 12px !important; line-height: 16px !important;
  font-weight: 500 !important; white-space: nowrap; transition: background-color 140ms ease, color 140ms ease, opacity 140ms ease; }
.pill.pk { background: var(--k-pink) !important; color: #fff !important; }
.pill.pk:disabled { opacity: .4; cursor: default; }
.pill.gh { color: var(--k-t2) !important; }
.pill.gh:hover { background: var(--k-hover); color: var(--k-t1) !important; }
.lx kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 4px;
  box-shadow: inset 0 0 0 1px rgba(0,0,0,.14); font: 400 11px/16px var(--k-sans); color: var(--k-t2); }
.av { width: 24px; height: 24px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; flex: none;
  font: 600 11px/1 var(--k-sans); color: #fff; }
.av.anon { background: rgba(0,0,0,.06); color: var(--k-t3); }
/* Initials trimmed to capital height, so flex centres the letters themselves, not the font's line box (which sits
   them a pixel low). Where trimming isn't supported, the same correction by hand. */
.ini { display: block; text-box: trim-both cap alphabetic; }
@supports not (text-box: trim-both cap alphabetic) { .ini { translate: 0 -1px; } }
/* Resolved: a small green check on the avatar. */
.avr { position: relative; display: flex; flex: none; align-self: flex-start; }
.avck { position: absolute; right: -3px; bottom: -3px; width: 14px; height: 14px; border-radius: 999px; background: var(--k-ok); color: #fff;
  display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 2px var(--k-bg); }

/* The button: closed, a 40 circle with the Inspeck mark; open, a pill with All comments and Close. */
.tb { position: fixed; right: 16px; bottom: 16px; display: flex; align-items: center; height: 40px; padding: 4px; border-radius: 999px;
  background: var(--k-bg); box-shadow: var(--k-shadow); pointer-events: auto; touch-action: none; cursor: grab; user-select: none;
  transition: box-shadow 200ms ease, transform 180ms var(--k-ease); }
.tb:not([data-open]):hover { transform: scale(1.06); }
.tb:not([data-open]):active { transform: scale(.94); transition-duration: 90ms; }
.tb.dragging { cursor: grabbing; transform: scale(1.06); box-shadow: var(--k-lift); }
.tb.dragging button { pointer-events: none; }
.tb button { width: 32px; height: 32px; border-radius: 999px; display: flex; align-items: center; justify-content: center; position: relative; flex: none;
  color: var(--k-t2); transition: background-color 140ms ease, color 140ms ease, opacity 220ms ease, transform 360ms var(--k-ease); }
.tb button:hover { background: var(--k-hover); color: var(--k-t1); }
.tb button.on { background: rgba(0,0,0,.06); color: var(--k-pink); }
.tb .logo { color: var(--k-t1); margin: -4px; width: 40px; height: 40px; max-width: 40px; overflow: hidden;
  transition: max-width 260ms var(--k-ease-io) 70ms, opacity 200ms ease 170ms, transform 360ms var(--k-ease) 130ms; }
.tb .logo:hover { background: none; }
.tb .row { display: flex; align-items: center; max-width: 0; overflow: hidden; transition: max-width 260ms var(--k-ease-io); }
.tb .row button { opacity: 0; transform: translateX(8px) scale(.86); transition-delay: 0ms; }
.tb .sep { width: 1px; height: 16px; margin: 0 4px; flex: none; background: rgba(0,0,0,.1); }
.tb[data-open] .logo { max-width: 0; margin: 0; opacity: 0; transform: rotate(-90deg) scale(.55); pointer-events: none;
  transition: max-width 380ms var(--k-ease), margin 380ms var(--k-ease), opacity 120ms ease, transform 260ms var(--k-ease); }
.tb[data-open] .row { max-width: 80px; overflow: visible; transition: max-width 380ms var(--k-ease); }
.tb[data-open] .row button { opacity: 1; transform: none; transition-delay: calc(90ms + var(--i, 0) * 45ms), calc(90ms + var(--i, 0) * 45ms), 0ms, 0ms; }
.tb[data-open] .row button:active { transform: scale(.9); transition-duration: 80ms; }
/* The count: pink, on the mark when closed and on All comments when open. */
.count { position: absolute; top: -4px; right: -4px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: var(--k-pink); color: #fff;
  font: 600 11px/16px var(--k-sans); text-align: center; font-variant-numeric: tabular-nums; box-shadow: 0 0 0 2px var(--k-bg); pointer-events: none; }
.tb[data-open] .count { right: auto; left: 40px; translate: -100% 0; }

/* Tips and the first-run line: white, on the same 24 line as the notes widget, with the key. */
.tip { position: fixed; display: none; align-items: center; gap: 8px; height: 24px; padding: 0 8px; border-radius: 8px; background: var(--k-bg); box-shadow: var(--k-shadow);
  font-size: 12px; line-height: 16px; color: var(--k-t1); white-space: nowrap; pointer-events: none; }
.tip[data-show] { display: flex; animation: lx-fade 140ms ease; }
.hint { position: fixed; display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; min-height: 24px; max-width: calc(100vw - 16px); box-sizing: border-box;
  padding: 4px 10px; border-radius: 12px; background: var(--k-bg); box-shadow: var(--k-shadow);
  font-size: 12px; line-height: 16px; color: var(--k-t2); white-space: nowrap; pointer-events: none;
  transition: opacity 160ms ease, translate 260ms var(--k-ease); }
.hint i { font-style: normal; color: rgba(0,0,0,.3); }
.hint[data-state="enter"] { opacity: 0; translate: 0 4px; }
.hint[data-state="out"] { opacity: 0; transition: opacity 110ms var(--k-ease-in); }
/* A tip over the button takes the line's place for as long as it shows. */
.hint[data-under] { opacity: 0; transition-duration: 90ms; }

/* What the pointer means: the same outline the notes widget draws, in pink. */
.outline { position: fixed; left: 0; top: 0; pointer-events: none; will-change: transform, width, height;
  border: 1.5px solid var(--k-pink); border-radius: 3px; box-shadow: 0 0 0 1px rgba(255,255,255,.6);
  transition: opacity 120ms ease, border-radius 180ms var(--k-ease); }
.outline[data-state="enter"], .outline[data-state="out"] { opacity: 0; }
.outline[data-state="out"] { transition-duration: 90ms; }
.outline[data-through] { border-style: dashed; opacity: .6; }
.marquee-layer { position: fixed; inset: 0; pointer-events: none; transition: opacity 140ms ease; }
.marquee-layer[data-state="enter"], .marquee-layer[data-state="out"] { opacity: 0; }
.marquee { position: fixed; border: 1px solid var(--k-pink); background: var(--k-pink-soft); border-radius: 2px; }
.marquee[data-held] { border-style: dashed; background: transparent; border-radius: 4px; }
.member { position: fixed; border: 1.5px solid var(--k-pink); border-radius: 3px; box-shadow: 0 0 0 1px rgba(255,255,255,.6); }
.marquee-count { position: fixed; transform: translate(4px, 4px); height: 16px; padding: 0 4px; border-radius: 4px; background: var(--k-pink); color: #fff; font: 600 11px/16px var(--k-sans); }
.shield { position: fixed; pointer-events: auto; background: transparent; cursor: crosshair; }
${SPACING_CSS}

/* Pins: the author's avatar, 24, with a white ring, on the element's top-right corner. Hover shows the first line. */
.pins { position: fixed; inset: 0; pointer-events: none; }
.pin { position: fixed; left: 0; top: 0; width: 24px; height: 24px; border-radius: 999px; display: flex; align-items: center; justify-content: center; pointer-events: auto;
  font: 600 11px/1 var(--k-sans); color: #fff !important; box-shadow: 0 0 0 2px #fff, 0 2px 6px rgba(0,0,0,.22);
  transition: box-shadow 140ms ease, opacity 140ms ease, transform 180ms var(--k-ease); animation: lx-pin 260ms var(--k-ease); }
.pin:hover { transform: scale(1.08); }
.pin.on { box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--k-pink), 0 2px 6px rgba(0,0,0,.22); }
.peek { position: fixed; left: 0; top: 0; width: 184px; padding: 8px 12px; border-radius: 8px; background: var(--k-bg); box-shadow: var(--k-shadow);
  font-size: 12px; line-height: 16px; pointer-events: none; transition: opacity 140ms ease, transform 220ms var(--k-ease); }
.peek[data-state="enter"] { opacity: 0; transform: translateY(4px); }
.peek[data-state="out"] { opacity: 0; transition: opacity 90ms var(--k-ease-in); }
.peek b { font-weight: 500; color: var(--k-t1); }
.peek span { color: var(--k-t3); }
.peek p { margin: 2px 0 0; color: var(--k-t1); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }

/* The card beside a pin: the comment box, the name step, a thread. */
.card { position: fixed; left: 0; top: 0; width: 320px; max-width: calc(100vw - 16px); padding: 12px; border-radius: 16px; background: var(--k-bg); box-shadow: var(--k-shadow);
  pointer-events: auto; transform-origin: top left; transition: opacity 160ms ease, transform 220ms var(--k-ease); }
/* Placed with the translate property (comments.ts), so these transforms move it from where it is. */
.card[data-state="enter"] { opacity: 0; transform: translateY(4px) scale(.985); }
.card[data-state="out"] { opacity: 0; transform: translateY(2px) scale(.98); transition: opacity 110ms var(--k-ease-in), transform 140ms var(--k-ease-in); }
/* Anything on its way out lets the pointer through at once: a click right after Esc lands on the page, not on it. */
.card[data-state="out"], .panel[data-state="out"], .toast[data-state="out"] { pointer-events: none; }
.lx textarea, .lx input { font: 400 13px/20px var(--k-sans); color: var(--k-t1); }
.lx textarea::placeholder, .lx input::placeholder { color: var(--k-t3); }
/* A field: a faint grey fill, no line, the same while you write in it (the pink caret shows where). */
.well { display: block; border-radius: 8px; background: var(--k-field); padding: 8px 12px; cursor: text; }
/* A field with its send arrow at the end: the arrow keeps to the last line as the words grow. */
.well.say { display: flex; align-items: flex-end; gap: 8px; padding: 6px 6px 6px 12px; }
.well.say textarea { flex: 1; min-width: 0; padding: 2px 0; }
.well textarea, .well input { display: block; width: 100%; border: 0; outline: 0; resize: none; background: transparent; padding: 0; margin: 0; }
.well textarea { caret-color: var(--k-pink); }
.foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 28px; margin-top: 8px; }
.foot .end { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.send { width: 24px; height: 24px; border-radius: 999px; display: flex; align-items: center; justify-content: center; flex: none;
  background: var(--k-pink-soft) !important; color: var(--k-pink-ink) !important; transition: background-color 160ms ease, color 160ms ease, transform 120ms var(--k-ease); }
.send:active:not(:disabled) { transform: scale(.9); }
.send:disabled { background: rgba(0,0,0,.06) !important; color: rgba(0,0,0,.28) !important; cursor: default; }
.lx [data-busy] .send { background: var(--k-pink-soft) !important; color: var(--k-pink-ink) !important; }
.spin { width: 12px; height: 12px; border-radius: 999px; border: 1.25px solid rgba(255,255,255,.4); border-top-color: #fff; animation: lx-spin 700ms linear infinite; }
/* One line under the field when something needs saying: a pink dot, then the words. */
.line { display: flex; align-items: flex-start; gap: 8px; margin-top: 8px; font-size: 12px; line-height: 16px; color: var(--k-t2); animation: lx-fade 160ms ease; }
.line::before { content: ""; width: 6px; height: 6px; margin-top: 5px; border-radius: 999px; background: var(--k-pink); flex: none; }

/* The name, asked once, as its own step after Post. */
.s2-q { display: block; font-size: 13px; line-height: 20px; font-weight: 600; }
.s2-hint { margin: 2px 0 0; font-size: 12px; line-height: 16px; color: var(--k-t2); }
.s2-hint .mention { padding: 0; background: none; }
.step2 .well { margin-top: 12px; padding: 6px 12px; }
.step2 .foot .pill.gh { margin-left: -12px; }

/* A thread: name and time on one line, the words under, lined up with the name; then one reply field. */
/* A thread whose element isn't drawn here (another view, a closed menu): what it's on, in grey above it. */
/* Why what a comment is on can't be shown, and what to do: its own soft block, apart from the conversation. */
.where { display: flex; gap: 8px; margin: 0 0 12px; padding: 8px 12px; border-radius: 8px; background: var(--k-well); color: var(--k-t2);
  font-size: 12px; line-height: 16px; overflow-wrap: anywhere; }
.where[hidden] { display: none; }
.where svg { flex: none; }
.where p { margin: 0; }
.where b { display: block; font-weight: 500; color: var(--k-t1); }
.msgs { max-height: 320px; overflow: auto; margin: -4px -12px; padding: 4px 12px; overscroll-behavior: contain; }
.msg { display: flex; gap: 8px; align-items: flex-start; }
.msg + .msg { margin-top: 12px; }
.msg .body { flex: 1; min-width: 0; }
.msg .who { display: flex; align-items: center; gap: 6px; height: 24px; }
.msg .who b { font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msg .who .when, .msg .acts { flex: none; }
.when { font-size: 12px; line-height: 16px; color: var(--k-t3); }
.msg p { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
.msg p.gone { color: var(--k-t3); font-style: italic; }
.acts { margin: -2px -6px -2px auto; display: flex; align-items: center; }
.resolve.done { color: var(--k-ok) !important; }
.mention { color: var(--k-blue); background: rgba(37,99,235,.08); border-radius: 4px; padding: 0 2px; }
.reply { display: flex; align-items: flex-start; gap: 8px; margin-top: 12px; }
.reply > .av { margin-top: 6px; }
/* No name yet: it's asked here, in the reply's place, the same step as after a first comment. */
.reply.ask { display: block; margin-top: 16px; padding-top: 12px; box-shadow: inset 0 1px 0 var(--k-line); }
.reply-col { flex: 1; min-width: 0; }
/* The arrow appears once you're writing a reply, the way the comment box has it. */
.reveal { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 220ms var(--k-ease), opacity 160ms ease; }
.reveal > div { min-height: 0; overflow: hidden; }
.reveal[data-open] { grid-template-rows: 1fr; opacity: 1; }

/* Menus: the @ list, ⋯, the panel's filter and your name. They sit above the panel. */
.menu { position: fixed; z-index: 2; left: 0; top: 0; min-width: 136px; padding: 4px; border-radius: 8px; background: var(--k-bg); box-shadow: var(--k-shadow);
  pointer-events: auto; display: grid; transform-origin: top right; animation: lx-menu 160ms var(--k-ease); }
.opt { display: flex; align-items: center; gap: 8px; width: 100%; height: 28px; padding: 0 8px; border-radius: 4px; text-align: left; white-space: nowrap;
  font-size: 13px !important; line-height: 20px !important; color: var(--k-t1) !important; transition: background-color 100ms ease; }
.opt svg { color: var(--k-t3); }
.mentions .opt { padding-left: 2px; }
.opt.hi, .opt:hover { background: var(--k-hover); }

/* The toast: one pill above the button, with Undo when there's something to undo. */
.toast { position: fixed; z-index: 2; left: 50%; bottom: 72px; translate: -50% 0; display: flex; align-items: center; gap: 12px; height: 32px; padding: 0 12px;
  border-radius: 999px; background: var(--k-bg); box-shadow: var(--k-shadow); font-size: 13px; line-height: 20px; white-space: nowrap; pointer-events: auto;
  transition: opacity 160ms ease, translate 260ms var(--k-ease); }
.toast:has(button) { padding-right: 2px; }
.toast[data-state="enter"] { opacity: 0; translate: -50% 6px; }
.toast[data-state="out"] { opacity: 0; transition: opacity 110ms var(--k-ease-in); }
.toast button { color: var(--k-pink) !important; }
.toast button:hover { background: var(--k-pink-soft); color: var(--k-pink) !important; }

/* The comments panel: a plain header, one list of calm rows. */
.panel { position: fixed; top: 12px; right: 12px; width: 320px; max-width: calc(100vw - 24px); max-height: min(560px, calc(100vh - 76px)); padding: 8px;
  border-radius: 16px; background: var(--k-bg); box-shadow: var(--k-shadow); display: flex; flex-direction: column; pointer-events: auto;
  transform-origin: top right; transition: opacity 160ms ease, translate 260ms var(--k-ease), scale 260ms var(--k-ease), box-shadow 200ms ease; }
.panel[data-state="enter"] { opacity: 0; translate: 0 -4px; scale: .985; }
.panel[data-state="out"] { opacity: 0; scale: .98; transition: opacity 110ms var(--k-ease-in), scale 140ms var(--k-ease-in); }
.panel.dragging { box-shadow: var(--k-lift); transition: none; }
.p-head { display: flex; align-items: center; gap: 8px; height: 32px; flex: none; padding: 0 2px 0 8px; cursor: grab; user-select: none; touch-action: none; }
.panel.dragging .p-head { cursor: grabbing; }
.p-head h3 { margin: 0; font: 600 13px/20px var(--k-sans); color: var(--k-t1); }
.p-count { display: inline-flex; align-items: center; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--k-hover); font-size: 11px; line-height: 16px;
  color: var(--k-t2); font-variant-numeric: tabular-nums; }
.p-count:empty { display: none; }
.spacer { flex: 1; }
.p-head .tools { display: flex; align-items: center; gap: 4px; }
.lx:has(.p-menu.filter:not([hidden])) [data-action="p-filter"], .lx:has(.p-menu.me:not([hidden])) .me-btn { background: var(--k-hover); color: var(--k-t1) !important; }
.ib.on-dot { position: relative; }
.ib.on-dot::after { content: ""; position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 999px; background: var(--k-pink); box-shadow: 0 0 0 1.5px var(--k-bg); }
.me-btn { width: 28px; height: 28px; border-radius: 999px; display: flex; align-items: center; justify-content: center; transition: background-color 140ms ease; }
.me-btn:hover { background: var(--k-hover); }
.p-list { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; }
.p-row { display: flex; gap: 8px; padding: 8px; border-radius: 8px; cursor: pointer; transition: background-color 120ms ease; }
.p-row:hover, .p-row:focus-visible { background: var(--k-row); }
/* The comment whose thread is open (Figma's selected comment): a step darker than hover, and it stays. */
.p-row.on, .p-row.on:hover { background: rgba(0,0,0,.07); }
.p-row:focus-visible { outline: 2px solid var(--k-pink); outline-offset: -2px; }
.row-body { flex: 1; min-width: 0; }
.p-row .top { display: flex; align-items: center; gap: 6px; height: 24px; }
.p-row .top b { flex: 0 1 auto; min-width: 0; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.p-row .top .t { flex: none; font-size: 12px; line-height: 16px; color: var(--k-t3); white-space: nowrap; }
.p-row p { margin: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.p-row p.gone { color: var(--k-t3); font-style: italic; }
.p-row.done .top b, .p-row.done p { color: var(--k-t2); }
.unread { width: 6px; height: 6px; border-radius: 999px; background: var(--k-pink); flex: none; }
/* Where it is: at the far end of the name line, a link to its page, drawn like "2 replies". On hover the action takes its place. */
.pg { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; flex: 0 1 auto; min-width: 48px; max-width: 136px; font-size: 12px; line-height: 16px; font-weight: 500; color: var(--k-blue); }
.pg span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qa { display: none; margin: -2px -6px -2px auto; }
.p-row:hover .qa, .p-row:focus-within .qa { display: inline-flex; }
.p-row:hover .pg, .p-row:focus-within .pg { display: none; }
.p-row .qa.pill { height: 24px; padding: 0 8px; margin-right: -8px; }
.reps { display: inline-flex; align-items: center; gap: 4px; margin-top: 4px; font-size: 12px; line-height: 16px; font-weight: 500; color: var(--k-blue); }
.meta { margin-top: 4px; font-size: 12px; line-height: 16px; color: var(--k-t3); }
.empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 24px 16px 28px; text-align: center; color: var(--k-t2); }
/* The same inbox as the toolbar button that opens this panel, quieter than the words. */
.empty svg { color: var(--k-t3); }


/* Panel menus. */
.p-menu.filter { width: 176px; }
.p-menu .lab { padding: 4px 8px 2px 28px; font-size: 11px; line-height: 16px; color: var(--k-t3); }
.p-menu .sep { height: 1px; margin: 4px -4px; background: var(--k-line); }
.tick { width: 12px; display: flex; flex: none; }
.p-menu.me { width: 248px; padding: 12px; display: block; }
.me-title { font-weight: 600; }
.p-menu.me .well { margin-top: 8px; padding: 6px 12px; }
.me-tag { margin: 8px 0 0; font-size: 12px; line-height: 16px; color: var(--k-t2); }
.me-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }

/* Motion: short, eased, and off for anyone who asks for less. */
/* Animations use transform: the widget places things with the translate property, which these build on. */
@keyframes lx-shake { 15%, 85% { transform: translateX(-2px); } 30%, 70% { transform: translateX(4px); } 50% { transform: translateX(-4px); } }
@keyframes lx-pop { from { opacity: 0; transform: scale(.97); } }
@keyframes lx-new { from { opacity: 0; transform: translateY(6px); } }
@keyframes lx-tick { 45% { transform: scale(1.16); } }
@keyframes lx-fade { from { opacity: 0; } }
@keyframes lx-menu { from { opacity: 0; transform: translateY(-2px) scale(.97); } }
@keyframes lx-pin { from { opacity: 0; transform: scale(.6); } }
@keyframes lx-spin { to { transform: rotate(360deg); } }
.card[data-shake] { animation: lx-shake 360ms cubic-bezier(.36,.07,.19,.97); }
.card[data-pop] { animation: lx-pop 180ms var(--k-ease); }
.msg[data-new] { animation: lx-new 420ms var(--k-ease); }
.resolve[data-tick] svg { animation: lx-tick 260ms var(--k-ease); }
/* The CSS, the plugin's card in this layer's light colours: on top of the comment box, folded behind its head. */
.card-head { display: flex; align-items: center; gap: 8px; height: 28px; min-width: 0; white-space: nowrap; }
.card-head .label { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font: 400 12px/16px var(--k-sans); color: var(--k-t2); }
.card-head .label[data-dim] { color: var(--k-t3); }
.card-head .size { display: inline-flex; align-items: center; gap: 6px; flex: none; margin-left: auto; padding-left: 8px; font: 400 11px/16px var(--k-sans); color: var(--k-t2); }
.card-head .size svg { color: var(--k-t3); }
.chev { display: flex; flex: none; color: var(--k-t3); transform: rotate(90deg); transition: transform 220ms var(--k-ease), color 120ms ease; }
.css-sec { margin-bottom: 8px; }
.css-sec[data-folded] .chev { transform: rotate(0deg); }
.lx .css-toggle { display: block; width: 100%; text-align: left; border-radius: 6px; }
.css-toggle:hover .chev, .css-toggle:hover .label { color: var(--k-t1); }
.css-toggle:focus-visible { outline: 2px solid var(--k-pink); outline-offset: 2px; }
.css { margin-top: 4px; font: 400 13px/20px var(--k-sans); color: var(--k-val); }
.decl { display: flex; align-items: center; min-height: 28px; min-width: 0; white-space: nowrap; }
.decl > .c-prop { flex: none; width: 96px; font: 400 12px/16px var(--k-sans); color: var(--k-t2); }
.decl > .c-punct { display: none; }
.decl > .val { flex: 0 0 auto; min-width: 0; max-width: calc(100% - 96px); overflow: hidden; text-overflow: ellipsis; color: var(--k-val); }
.decl > .res { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; margin-left: 6px; color: var(--k-t3); }
.decl > .more { flex: none; margin-left: 6px; color: var(--k-t3); }
.decl.empty { font: 400 12px/16px var(--k-sans); color: var(--k-t3); }
.decl.unread > .val { opacity: .8; text-decoration: underline dotted rgba(0,0,0,.3); text-underline-offset: 3px; }
.val .tok, .val .pv { vertical-align: middle; }
.val .sw { vertical-align: -1px; }
.css .c-fn, .css .c-punct { color: var(--k-t3); }
.c-approx { margin-right: 1px; color: var(--k-t2); }
.tok { display: inline-flex; align-items: center; height: 20px; padding: 0 6px 2px; border-radius: 8px; line-height: 18px;
  color: var(--k-tok); background: rgba(3,105,161,.06); box-shadow: inset 0 0 0 1px rgba(3,105,161,.3); }
.sw { display: inline-block; width: 12px; height: 12px; border-radius: 4px; margin: 0 6px 0 0; vertical-align: -2px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.12); }
.pv { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.pv svg { color: var(--k-t3); flex: none; }
.pv + .pv { margin-left: 12px; }

@media (prefers-reduced-motion: reduce) {
  .card[data-shake], .card[data-pop], .msg[data-new], .resolve[data-tick] svg, .pin, .menu, .line, .tip[data-show] { animation: none; }
  .tb, .tb button, .tb .logo, .tb .row, .outline, .hint, .card, .toast, .panel, .peek, .p-row, .reveal { transition: none; }
}
`
