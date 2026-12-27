// How the reader behaves, decided away from the JSX so it can be tested.
//
// Reading direction is the reason this file exists. A manga run reads right to
// left, which inverts what a tap on the left of the screen means, what the
// right arrow does, and which way a swipe turns -- and every one of those is a
// separate line in a component, which is how a reader ends up turning pages
// backwards in one gesture and forwards in another. Here it is one decision,
// made once, with a test for every combination.

import { profileStorage } from "./profiles.js";
export const READING_DIRECTIONS = { ltr: "ltr", rtl: "rtl" };

/** Right to left for manga, left to right for everything else; a run may say otherwise. */
export function readingDirection(medium, override) {
  if (override === READING_DIRECTIONS.rtl || override === READING_DIRECTIONS.ltr) return override;
  return medium === "manga" ? READING_DIRECTIONS.rtl : READING_DIRECTIONS.ltr;
}

/**
 * What a key press means, in reading order.
 *
 * The arrows follow the screen: the right arrow moves right, which is forward
 * in a comic and *backward* in manga. Space and the page keys follow the
 * story instead, because that is what a thumb on a page-down key means in
 * either. This split is what Tachiyomi and Panels do, and it is what hands
 * expect; do not "fix" it to one or the other without changing the tests
 * below, which exist to say it was deliberate.
 */
export function actionForKey(key, direction) {
  const forward = direction === READING_DIRECTIONS.rtl ? "ArrowLeft" : "ArrowRight";
  const back = direction === READING_DIRECTIONS.rtl ? "ArrowRight" : "ArrowLeft";
  if (key === forward) return "next";
  if (key === back) return "previous";
  if ([" ", "Spacebar", "PageDown", "Enter"].includes(key)) return "next";
  if (["PageUp", "Backspace"].includes(key)) return "previous";
  if (key === "Home") return "first";
  if (key === "End") return "last";
  return null;
}

/** Where a tap lands: the outer thirds turn pages, the middle shows the chrome. */
export function tapAction(x, width, direction) {
  if (!width) return "chrome";
  const edge = width * 0.3;
  if (x > width - edge) return direction === READING_DIRECTIONS.rtl ? "previous" : "next";
  if (x < edge) return direction === READING_DIRECTIONS.rtl ? "next" : "previous";
  return "chrome";
}

/**
 * Which way a swipe turns.
 *
 * Dragging the page to the left is the same gesture as tapping the right
 * edge: forward in a comic, back in manga. It was wired the other way round
 * once -- a leftward swipe read as a tap on the *left* -- and turned every
 * phone swipe backwards.
 */
export function swipeAction(dx, direction) {
  if (!dx) return null;
  return tapAction(dx < 0 ? 1 : 0, 1, direction);
}

/**
 * Whether a finger's travel was a swipe -- a quick, mostly sideways flick --
 * rather than a drag to look around or a pull down to close. The one rule
 * for page view and panel view, so a flick means the same thing in both.
 */
export function isSwipe(dx, dy, elapsed) {
  return Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) && elapsed < 800;
}

/** How long a touch in panel view stays undecided between a flick and a look around. */
export const FLICK_WINDOW_MS = 250;

/**
 * Whether a finger still moving reads as a flick: enough sideways travel,
 * quickly, before it could be a drag. Decided mid-gesture, so the step
 * fires under the finger rather than after it lifts.
 */
export function isFlick(dx, dy, elapsed) {
  return elapsed < FLICK_WINDOW_MS && Math.abs(dx) > 36 && Math.abs(dx) > 1.5 * Math.abs(dy);
}

/**
 * A swipe read when the finger lifts, in panel view: a flick was decided
 * within its window, but a swipe at an ordinary speed became a look around
 * and left the panel sitting wherever the finger stopped. A clear sideways
 * travel that was quick enough is a swipe whenever it ends (2026-10-07).
 */
export function releasedSwipe(dx, dy, elapsed) {
  return elapsed < 600 && Math.abs(dx) > 80 && Math.abs(dx) > 1.5 * Math.abs(dy);
}

/**
 * A swipe down that means "close the reader": clearly down, not a turn
 * that drifted. 150 across and 130 down used to close the comic.
 */
export function verticalClose(dx, dy) {
  return dy > 120 && dy > 2 * Math.abs(dx);
}

/**
 * Where the page sits when two fingers move together: the pan follows their
 * midpoint, so a pinch that also drags moves the page with the hand rather
 * than letting it slide away from under it.
 */
export function pinchPan(pan, midFrom, midTo) {
  return { x: pan.x + (midTo.x - midFrom.x), y: pan.y + (midTo.y - midFrom.y) };
}

/**
 * The page's laid-out size at 1x, as the stylesheet fits it: by width and
 * height both, or -- a spread -- by width alone (`.reader-page.spread`
 * reads across the width). Framing a spread by height put every panel on
 * it off by the difference. In panel view a spread fits whole like any page
 * (`whole`): a step that shows the whole page -- one with no panels, the
 * page before or after them, a double-tap's look -- is 1x, and a spread
 * fitted by width ran off the top and bottom of a phone held sideways (the
 * owner, 2026-10-18). Its panels are zoomed to from there.
 */
export function fittedSize(natural, viewport, { whole = false } = {}) {
  if (!natural.width || !natural.height) return { width: 0, height: 0 };
  const fit = isSpread(natural.width, natural.height) && !whole
    ? viewport.width / natural.width
    : Math.min(1, viewport.width / natural.width, viewport.height / natural.height);
  return { width: natural.width * fit, height: natural.height * fit };
}

/** The page an action lands on, never outside the comic. */
export function pageForAction(index, count, action) {
  if (!count) return 0;
  const last = count - 1;
  const moved = action === "next" ? index + 1
    : action === "previous" ? index - 1
    : action === "first" ? 0
    : action === "last" ? last
    : index;
  return Math.min(last, Math.max(0, moved));
}

/**
 * The pages worth holding in the DOM around the one being read.
 *
 * Two ahead, one behind: paging forward is instant, paging back one page is
 * too, and the window stays small on purpose. Each page is a request that, on
 * a CBR, opens the archive in a subprocess, and this server spawns a thread
 * per connection -- so "preload the whole issue" would fork dozens of them.
 */
export function pageWindow(index, count, { ahead = 2, behind = 1 } = {}) {
  const pages = [];
  for (let page = index - behind; page <= index + ahead; page += 1) {
    if (page >= 0 && page < count) pages.push(page);
  }
  return pages;
}

/** A double-page spread: the same rule the backdrop picker uses (app.py, _page_is_spread). */
export const SPREAD_RATIO = 1.15;
export const isSpread = (width, height) => Boolean(height) && width > height * SPREAD_RATIO;

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

/** Zoom stays between showing the page and reading the letters. */
export const clampZoom = (scale) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(scale) || MIN_ZOOM));

/**
 * Pan, bounded so a zoomed page cannot be pushed off the screen.
 *
 * The bound is the page's own size, not the window's: a portrait page in a
 * landscape window is narrower than the surface it sits on, and bounding by
 * the surface let it be dragged well into the black on either side. An axis
 * on which the scaled page still fits cannot be panned at all, so the page
 * stays centred on it. At 1x nothing can be panned: the offsets collapse to
 * zero rather than leaving the page slightly off-centre after zooming out.
 */
export function clampPan({ x = 0, y = 0 } = {}, scale, viewport = { width: 0, height: 0 }, page = viewport, loose = false) {
  const zoom = clampZoom(scale);
  const scaled = { width: (page.width || 0) * zoom, height: (page.height || 0) * zoom };
  // Loose is panel view's bound: a panel is centred wherever it sits on the
  // page, with black around the page's edge if that is what centring takes
  // -- Kindle's framing. The page can go no further than half off screen.
  const limitX = loose
    ? Math.max(scaled.width, viewport.width || 0) / 2
    : Math.max(0, (scaled.width - (viewport.width || 0)) / 2);
  const limitY = loose
    ? Math.max(scaled.height, viewport.height || 0) / 2
    : Math.max(0, (scaled.height - (viewport.height || 0)) / 2);
  return {
    x: Math.min(limitX, Math.max(-limitX, x)),
    y: Math.min(limitY, Math.max(-limitY, y)),
  };
}

/**
 * Where the page sits after zooming about a point, so that what was under
 * the finger stays under it. `point` is measured from the viewport's centre,
 * which is where the page's centre sits at pan zero. Clamp the answer.
 */
export function zoomAt(point, from, to, pan = { x: 0, y: 0 }) {
  const ratio = clampZoom(to) / clampZoom(from);
  return {
    x: point.x - (point.x - pan.x) * ratio,
    y: point.y - (point.y - pan.y) * ratio,
  };
}

/** "3 pages left", the way a reader counts what is in front of them. */
export function pagesLeft(index, count) {
  const left = Math.max(0, count - index - 1);
  return left === 0 ? "Last page" : `${left} page${left === 1 ? "" : "s"} left`;
}

/**
 * Reading at night, as a filter over the page.
 *
 * Dimming the page rather than the screen is the point: the rest of the
 * reader is already black, and a phone's own brightness is a trip to
 * Control Centre. Warmth takes the blue out, which is what a Kindle's warm
 * light does and what makes a lit page bearable in a dark room.
 */
export function pageFilter({ dim = 1, warm = 0 } = {}) {
  const brightness = Math.min(1, Math.max(0.35, Number(dim) || 1));
  const warmth = Math.min(1, Math.max(0, Number(warm) || 0));
  const parts = [];
  if (brightness < 1) parts.push(`brightness(${brightness.toFixed(2)})`);
  if (warmth > 0) parts.push(`sepia(${(warmth * 0.55).toFixed(2)})`);
  return parts.length ? parts.join(" ") : "none";
}

// ---- Panel view -------------------------------------------------------------
//
// Reading a page one panel at a time, the way Kindle's Panel View and
// Comixology's Guided View do. The server says where the panels are, in
// reading order; these decide where the page has to sit to show one, and
// where the next one is. A page still being read shows whole; one the server
// could not read gets four quadrants, Kindle's own fallback, so there is
// never a dead page (`readablePanels`).

/** The margin left around a panel, so its border is not the screen's edge. */
export const PANEL_MARGIN = 0.04;

/**
 * Where the page sits to show one panel: the zoom that fits it with a margin,
 * and the pan that centres it. `rect` is normalised, `page` the page's 1x
 * layout size, `viewport` the surface. A panel wider than the fitted page
 * simply reads at 1x -- the clamp never zooms out past the whole page -- and
 * the panel is centred regardless of where it sits on the page, with black
 * past the page's edge if need be: on a phone the page fits by width, and a
 * bound at the page's edge left a low panel sitting low on the screen.
 */
export function panelFocus(rect, viewport, page) {
  const width = Math.max(1, rect.w * page.width);
  const height = Math.max(1, rect.h * page.height);
  const room = 1 - 2 * PANEL_MARGIN;
  const zoom = clampZoom(Math.min((viewport.width * room) / width, (viewport.height * room) / height));
  // The page is centred at pan zero, so a panel right of the page's centre
  // needs the page moved left by that much, scaled.
  const centreX = (rect.x + rect.w / 2 - 0.5) * page.width * zoom;
  const centreY = (rect.y + rect.h / 2 - 0.5) * page.height * zoom;
  const pan = clampPan({ x: -centreX, y: -centreY }, zoom, viewport, page, true);
  // `-0` is a value Object.is tells apart; a pan of nothing is 0.
  return { zoom, pan: { x: pan.x || 0, y: pan.y || 0 } };
}

/**
 * The next place in panel view, or null past either end of the comic.
 *
 * `counts` is how many panels each page has. Stepping off the last panel of
 * a page lands on the first of the next; stepping back off the first lands
 * on the last of the previous. Null past the end is what lets the finish
 * drawer fire exactly as it does when paging.
 */
/**
 * Comixology's Guided View can show the whole page before its panels, after
 * them, or both: the page first for the layout, the panels for the reading,
 * the page again for what they make. Pages of this many panels or more get
 * those steps when they are asked for; a page of one or two rarely needs
 * them, and would only be seen twice.
 */
export const REVEAL_MIN_PANELS = 3;

const whole = (panelCount, on) => Boolean(on) && panelCount >= REVEAL_MIN_PANELS;

/** How many steps a page of `panelCount` panels takes: its panels, plus the whole page before and after when asked. */
export function stepCount(panelCount, steps = {}) {
  return panelCount + (whole(panelCount, steps.start) ? 1 : 0) + (whole(panelCount, steps.end) ? 1 : 0);
}

/** What step `step` of a page shows: `{ whole: true }` or `{ whole: false, panel }`; `panel` is the nearest panel either way. */
export function stepAt(step, panelCount, steps = {}) {
  const lead = whole(panelCount, steps.start) ? 1 : 0;
  if (step < lead) return { whole: true, panel: 0 };
  const panel = step - lead;
  if (panel >= panelCount) return { whole: true, panel: Math.max(0, panelCount - 1) };
  return { whole: false, panel };
}

/** The step that shows panel `panel` itself, for resuming on it. */
export function stepOf(panel, panelCount, steps = {}) {
  const lead = whole(panelCount, steps.start) ? 1 : 0;
  return Math.min(Math.max(0, panel), Math.max(0, panelCount - 1)) + lead;
}

export function panelStep(place, action, counts) {
  const pages = counts.length;
  const last = (page) => Math.max(0, (counts[page] ?? 1) - 1);
  const { page, panel } = place;
  if (action === "next") {
    if (panel < last(page)) return { page, panel: panel + 1 };
    return page + 1 < pages ? { page: page + 1, panel: 0 } : null;
  }
  if (action === "previous") {
    if (panel > 0) return { page, panel: panel - 1 };
    return page > 0 ? { page: page - 1, panel: last(page - 1) } : null;
  }
  if (action === "first") return { page: 0, panel: 0 };
  if (action === "last") return { page: pages - 1, panel: last(pages - 1) };
  return place;
}

/**
 * A pinch. Two fingers on the page zoom it about their midpoint, in either
 * mode, the way any picture zooms on a phone. In panel view a pinch in past
 * the panel's own framing is the reader asking for the whole page -- what
 * Guided View does -- and the page is shown whole; pinching out is simply
 * looking closer, and the next step frames again.
 */
export const PINCH_OUT_OF_PANEL = 0.9;

export function pointerDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pointerMidpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** The zoom a pinch asks for: the zoom it began at, scaled by how far apart the fingers are now against then. */
export function pinchZoom(startZoom, startDistance, distance) {
  if (!startDistance) return clampZoom(startZoom);
  return clampZoom(startZoom * (distance / startDistance));
}

/** Whether a pinch that ended at `zoomAfter` asked for the whole page: in panel view, on a panel, in past its framing. */
export function pinchLeavesPanel(zoomAfter, panelZoom, panelMode, overview) {
  return Boolean(panelMode) && !overview && panelZoom > 0 && zoomAfter < panelZoom * PINCH_OUT_OF_PANEL;
}

/** The whole page as its one panel. */
export const WHOLE_PAGE = Object.freeze([Object.freeze({ x: 0, y: 0, w: 1, h: 1 })]);

/**
 * The panels a page is stepped through, from the server's answer for it
 * (`entry`). Until it has answered -- the first time a page is opened, its
 * panels are being found -- the page reads whole, as one step, and moves
 * into its first panel when they arrive: Kindle's four quadrants in the
 * meantime read as panels that were never there. A page the server answered
 * without panels gets the quadrants, Kindle's fallback, so no page is dead.
 */
export function readablePanels(entry, direction) {
  // `whole`: a page with no panels kept, read offline in Flipparr View.
  if (!entry || entry.whole) return WHOLE_PAGE;
  return entry.segmented && entry.panels?.length ? entry.panels : quadrantPanels(direction);
}

/** Kindle's Virtual Panels: the page in four, in reading order. */
export function quadrantPanels(direction) {
  const [first, second] = direction === READING_DIRECTIONS.rtl ? [0.5, 0] : [0, 0.5];
  return [
    { x: first, y: 0, w: 0.5, h: 0.5 }, { x: second, y: 0, w: 0.5, h: 0.5 },
    { x: first, y: 0.5, w: 0.5, h: 0.5 }, { x: second, y: 0.5, w: 0.5, h: 0.5 },
  ];
}

/**
 * Where the page's mask leaves the panel at full strength while the rest
 * dims (styles.css `.reader-page.scrim`), as gradient stops in percent of the
 * page: across, the window fades in from `l0` to `l1` and out from `r1` to
 * `r0`; down, `t0`..`t1` and `b1`..`b0`. The window is the panel with a
 * little room around it, so a border is never shaved, and the fade runs
 * outward from there over `feather` of the page (the owner, after
 * GlobalComix, 2026-10-11) -- past the page's edge where it must, so it is
 * even on every side.
 *
 * Stops on bands that cover the whole page, not sized boxes placed on it:
 * WebKit intersects mask layers only inside the upper layer's own box, so a
 * box the width of the panel left everything beside it undimmed on an
 * iPhone (2026-10-11).
 */
export const PANEL_FEATHER = 0.03;

export function panelMask(rect, pad = PANEL_MARGIN / 4, feather = PANEL_FEATHER) {
  const pct = (value) => value * 100;
  const left = rect.x - pad;
  const top = rect.y - pad;
  const right = rect.x + rect.w + pad;
  const bottom = rect.y + rect.h + pad;
  return {
    l0: pct(left - feather), l1: pct(left), r1: pct(right), r0: pct(right + feather),
    t0: pct(top - feather), t1: pct(top), b1: pct(bottom), b0: pct(bottom + feather),
  };
}

const READER_PREFS_KEY = "flipparr.reader";

/** A phone's screen, by the same width the stylesheet calls a phone. */
export function phoneScreen() {
  try { return globalThis.matchMedia?.("(max-width: 640px)")?.matches === true; } catch { return false; }
}

/**
 * How the reader was left in this browser; guarded like the library's
 * memory. Until panel view has been chosen either way it is on for a phone
 * and off elsewhere -- Guided View's own default -- and the first save
 * keeps whichever it was.
 */
export function loadReaderPrefs(storage = profileStorage(), phone = phoneScreen()) {
  let raw = null;
  try { raw = storage?.getItem(READER_PREFS_KEY) ?? null; } catch { raw = null; }
  let saved = {};
  try { saved = raw ? JSON.parse(raw) : {}; } catch { saved = {}; }
  if (!saved || typeof saved !== "object") saved = {};
  return {
    panelMode: typeof saved.panelMode === "boolean" ? saved.panelMode : Boolean(phone),
    panelScrim: saved.panelScrim !== false,
    panelStartWhole: saved.panelStartWhole === true,
    panelReveal: saved.panelReveal === true,
  };
}

export function saveReaderPrefs(prefs, storage = profileStorage()) {
  try {
    storage?.setItem(READER_PREFS_KEY, JSON.stringify({
      panelMode: Boolean(prefs.panelMode), panelScrim: prefs.panelScrim !== false,
      panelStartWhole: Boolean(prefs.panelStartWhole), panelReveal: Boolean(prefs.panelReveal),
    }));
  } catch {
    // The reader still works; it just forgets.
  }
}

// A touch that begins this close to the screen's side is the phone's own
// gesture as much as a tap: iOS takes a drift from the left edge as Back.
export const EDGE_GESTURE_PX = 28;
// How long after the system cancels an edge touch its Back still counts as
// that touch: the pop lands when the finger lifts, a moment later.
export const EDGE_GESTURE_GRACE_MS = 1500;

/** Whether a touch started where the phone's edge gesture begins. */
export function isEdgeTouch(x, width) {
  return x <= EDGE_GESTURE_PX || x >= width - EDGE_GESTURE_PX;
}

/**
 * Whether a history pop that would close the reader is the phone's edge
 * gesture stealing a tap -- an edge touch the system cancelled a moment
 * ago -- rather than someone leaving. The left tap zone is where the
 * previous panel lives, and a tap there that drifts is Back to iOS.
 */
export function isStolenBack(edgeCancelledAt, now) {
  return edgeCancelledAt > 0 && now - edgeCancelledAt < EDGE_GESTURE_GRACE_MS;
}

// How far the page has to be pulled past its top, on a Home Screen app, for
// letting go to reload it: the phone's rubber band reports the stretch as a
// negative scroll while the finger is down.
export const PULL_REFRESH_PX = 80;

// A page image that did not arrive is asked for again by itself, a little
// later each time, before the reader says so and offers Try again.
const PAGE_RETRY_MS = [1000, 2000, 4000];
/** The wait before asking again for a page that has failed `failures` times (from 1), or null to give up. */
export function pageRetryDelay(failures) {
  return PAGE_RETRY_MS[failures - 1] ?? null;
}
