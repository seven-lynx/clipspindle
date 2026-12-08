// The magnet: where a drag of a scene's start lands, and which edge it lands on beside it.
//
// Two units meet here and only one of them is the film's. A gesture is a distance on a screen, in
// pixels, and a cut is a grid of whole frames counted at a rate. So the threshold is stated once, in
// pixels, and the page converts it twice: through its own pixels per second to seconds, and through
// the cut's rate to frames, with one frame of slack on top. That is why the same gesture snaps the
// same way at every zoom - a hand moves a number of pixels, and the page answers in the frames those
// pixels are worth at the scale it is drawing.
//
//   one distance, stated once  `SNAP_PIXELS` is the only threshold in the page. A magnet tighter than
//                              a frame is one whose two edges a person cannot tell apart, and one
//                              looser than a second is a magnet a person fights. Twelve pixels is
//                              neither, and `SNAP_SLACK_FRAMES` is what makes an edge reachable
//                              exactly at that distance rather than a frame short of it.
//   the index is per edit     `edgeIndex` is built when a gesture begins - the zero, every scene's
//                              edge, and the end of the cut - and then asked a binary-search question
//                              per frame. Building it in the move handler would be the same answer
//                              computed a hundred times a second.
//   a snap is a view          it changes what the page writes and nothing about what the file means:
//                              the list it saves is a list `timeline --scenes` could have written,
//                              and every start in it is a whole frame.
//
// The page is served these files as they are, so this module imports nothing. The two conversions
// below are therefore the page's own copy of `src/formats.js`, and `test/gui.test.js` holds the copy
// to the engine's answers rather than trusting a comment to keep them in step.

/** How close a gesture has to come, in pixels, before it lands on an edge rather than on its frame. */
export const SNAP_PIXELS = 12;

/** One frame of slack on the distance, so an edge exactly at the threshold is still reachable. */
export const SNAP_SLACK_FRAMES = 1;

/**
 * A time in seconds as whole frames, rounded once: the row `framesOf` keeps in `src/formats.js`.
 *
 * A gesture can be a negative offset - a hand that lets go to the left of where it took hold - so
 * this reads any finite time. What a *start* may be is the caller's rule, and `retime` is where the
 * page keeps it.
 */
export function frameOf(seconds, fps) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0) return null;
  return Math.round(seconds * fps);
}

/** A whole frame as the seconds the page draws it at: the row `secondsOf` keeps in `src/formats.js`. */
export function secondsOf(frame, fps) {
  if (!Number.isInteger(frame) || frame < 0) return null;
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0) return null;
  return frame / fps;
}

/**
 * The frame a drag of `pixels` from `startFrame` is worth, at a scale of `pixelsPerSecond`.
 *
 * A gesture is pixels, a scene is frames, and this is the one place the two meet: the distance
 * divided by the scale is seconds, times the rate is frames, and the nearest whole one is where the
 * scene sits until the magnet moves it.
 */
export function draggedFrame(startFrame, pixels, { pixelsPerSecond, fps } = {}) {
  if (!Number.isInteger(startFrame) || startFrame < 0) return null;

  const seconds = pixels / pixelsPerSecond;
  const frames = Number.isFinite(seconds) ? frameOf(seconds, fps) : null;
  if (frames === null) return null;

  return Math.max(0, startFrame + frames);
}

/**
 * Every frame a gesture could land on beside its own: the zero, each scene's start and end, and the
 * end of the cut - sorted, with no frame named twice.
 *
 * Built once per gesture rather than once per pointer move, which is what keeps a drag of nine scenes
 * as smooth as a drag of two. The rows after a dragged one move with it, so a caller leaves out the
 * row being dragged: its own start would otherwise be a magnet it could never leave.
 */
export function edgeIndex(rows) {
  const edges = new Set([0]);

  for (const row of Array.isArray(rows) ? rows : []) {
    const start = row?.start_frame;
    const frames = row?.frames;
    if (!Number.isInteger(start) || start < 0) continue;
    if (!Number.isInteger(frames) || frames <= 0) continue;
    edges.add(start);
    edges.add(start + frames);
  }

  return [...edges].sort((one, other) => one - other);
}

/** The edge `frame` is nearest, by binary search, or `null` when the index holds none. */
export function nearestEdge(edges, frame) {
  if (!Array.isArray(edges) || edges.length === 0) return null;

  let low = 0;
  let high = edges.length - 1;

  while (low < high) {
    const middle = (low + high) >> 1;
    if (edges[middle] < frame) low = middle + 1;
    else high = middle;
  }

  // `low` is the first edge at or past the frame; the one before it may be the nearer of the two.
  const after = edges[low];
  const before = low > 0 ? edges[low - 1] : null;
  if (before === null) return after;

  return frame - before <= after - frame ? before : after;
}

/**
 * Where a scene lands: the edge it came close enough to, or the frame the gesture stopped on.
 *
 * The reach is the threshold in pixels, divided by the timeline's pixels per second, times the
 * film's rate - plus one frame, because a magnet that ended a fraction of a frame short of its own
 * distance would be a magnet a person has to aim at.
 */
export function snappedFrame(frame, edges, { pixelsPerSecond, fps } = {}) {
  if (!Number.isInteger(frame) || frame < 0) return null;
  if (typeof pixelsPerSecond !== 'number' || !Number.isFinite(pixelsPerSecond) || pixelsPerSecond <= 0) {
    return frame;
  }

  const reach = (frameOf(SNAP_PIXELS / pixelsPerSecond, fps) ?? 0) + SNAP_SLACK_FRAMES;
  const edge = nearestEdge(edges, frame);

  return edge !== null && Math.abs(edge - frame) <= reach ? edge : frame;
}
