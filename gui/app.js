// The GUI's behaviour: one page over `gui/server.js`, and no state of its own.
//
// Everything here is asking and drawing. The scenes, their asset states, the settings that won and
// the sentence that closes the report all arrive from `status`; a job's steps, its state and its log
// arrive from `readJob` and `readLog`; the timeline arrives from `src/timeline.js` as the cut in film
// order. Nothing is counted, guessed or decided in this file, which is what keeps the interface a
// second caller of the engine rather than a second implementation of it.
//
// Four decisions hold the module together:
//
//   one fetch path   `api()` is the only call to `fetch`, so the base, the JSON and the engine's own
//                    refusal messages are read once rather than per request.
//   text is text     every value from a project is written with `textContent`, never assembled into
//                    markup: a scene's words belong to a person, and a file that carries `<` is a
//                    file, not a document.
//   a run is watched a job writes its record per step and its log per event, so the page reads
//                    `/api/job` while a run is in flight instead of waiting for the submit to
//                    return. One button, one run: a second submit is a second run of the same job,
//                    and the disabled control says so rather than the engine having to refuse it.
//   a move is a draft moved rows and typed start times are the page's own until `Save`, because a
//                    timeline a person is dragging is not yet a decision about the project. `Preview`
//                    writes them first, so the film watched is the strip on the page; a move
//                    re-times the rows from zero, since a strip with a gap in it is not one a
//                    person drew. The save states the revision the page read, and a cut that has
//                    moved past it is refused with the file as it now stands - so a stale drag
//                    becomes a sentence and the real strip rather than a silent overwrite.
//   a drag lands on a frame
//                    a start is a whole frame of the cut, so the page holds frames and never a
//                    decimal time: a typed number is converted once, a drag is converted once, and
//                    `gui/snap.js` decides which of the neighbouring edges was close enough to count.
//                    The threshold is stated there in pixels and the scale it is divided by is the
//                    zoom this page is drawing at, which is why one gesture snaps the same way at
//                    every zoom. What `Save` sends is a frame-aligned list - the same list
//                    `timeline --scenes` could have written, because it is the same engine writing it.

import { SNAP_PIXELS, draggedFrame, edgeIndex, frameOf, secondsOf, snappedFrame } from './snap.js';

/** How often the job panel is read while a run is in flight, in milliseconds. */
const POLL_MS = 1000;

/** The scale a drag is read at until the zoom control says otherwise: pixels for one second of film. */
const DEFAULT_PIXELS_PER_SECOND = 60;

/**
 * One request, as JSON, with the server's own refusal as the error.
 *
 * The body travels on the error as well as in its message: a refusal the server answered with the
 * file it is about - a stale revision arrives with the cut as it now stands - is drawn from that
 * body, so the page never has to ask a second time for the thing it was just told.
 */
async function api(path, options = undefined) {
  const response = await fetch(path, options);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null; // an answer that is not JSON is the failure below, not a second one here
  }

  if (!response.ok) {
    const error = new Error(body?.error ?? `${path}: ${response.status} ${response.statusText}`);
    error.body = body;
    throw error;
  }

  return body;
}

/** The element an id names, or a page that has lost half of itself. */
function el(id) {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`the page has no #${id}`);
  return found;
}

/** One table row from the values a report holds; an absent value is a dash, not the word "null". */
function row(values) {
  const tr = document.createElement('tr');

  for (const value of values) {
    const td = document.createElement('td');
    const absent = value === null || value === undefined || value === '';
    td.textContent = absent ? '\u2014' : String(value);
    if (absent) td.className = 'unset';
    tr.append(td);
  }

  return tr;
}

/** A table body in one go, so a poll cannot interleave with a half-drawn table. */
function fill(body, rows, columns) {
  if (rows.length > 0) {
    body.replaceChildren(...rows);
    return;
  }

  const td = document.createElement('td');
  td.colSpan = columns;
  td.className = 'unset';
  td.textContent = 'nothing yet';

  const tr = document.createElement('tr');
  tr.append(td);
  body.replaceChildren(tr);
}

/** A list in one go, for the log: one line per entry, as plain text. */
function fillList(list, lines) {
  const items = lines.length === 0 ? ['no log yet'] : lines;

  list.replaceChildren(
    ...items.map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      if (lines.length === 0) li.className = 'unset';
      return li;
    }),
  );
}

/**
 * A sentence for the person watching: what was asked for, what came back, or what refused.
 *
 * The job panel's line is a live region, so a run that fails is announced rather than drawn
 * silently. It is written here and nowhere else.
 */
function note(text) {
  el('job-state').textContent = text;
}

/** The timeline panel's line: the same idea, in its own region, so one panel cannot clear another. */
function timelineNote(text) {
  el('timeline-state').textContent = text;
}

/** Seconds as a person reads them: milliseconds at most, never a float tail. */
function seconds(value) {
  return String(Math.round(value * 1000) / 1000);
}

/** A scene's state as a row shows it: the word, and whether this build has a name for it. */
function sceneState(scene) {
  if (scene.state === null) return null;
  return scene.unrecognised ? `${scene.state} (unrecognised)` : scene.state;
}

/** A scene's asset as a row shows it: the path the scene names, and whether it is there. */
function sceneAsset(asset) {
  return asset === null ? null : `${asset.path} (${asset.presence})`;
}

/** The project panel: what the project is, the settings that won, every scene and its asset. */
function renderProject(report) {
  el('project-name').textContent = report.title ?? report.name;
  el('project-path').textContent = report.dir;
  el('project-summary').textContent = report.summary;

  fill(
    el('settings-body'),
    report.settings.map((setting) => row([setting.path, setting.value, setting.layer])),
    3,
  );

  fill(
    el('scenes-body'),
    report.scenes.map((scene) => row([scene.id, scene.type, sceneState(scene), sceneAsset(scene.asset)])),
    4,
  );
}

/** One log entry as a line: the number the run wrote, the event, and what it was about. */
function logLine(entry) {
  const parts = [String(entry.seq).padStart(2, '0'), entry.event, entry.subject, entry.detail];
  return parts.filter((part) => part !== null && part !== undefined && part !== '').join('  ');
}

/** The job panel: the name, the state the record is in, its steps, and the log behind them. */
function renderJob(state) {
  const steps = Array.isArray(state.record?.steps) ? state.record.steps : [];
  const made = steps.filter((step) => step.state === 'done').length;
  const count = steps.length === 1 ? 'step' : 'steps';

  if (document.activeElement !== el('job-name')) el('job-name').value = state.job;

  note(
    state.record === null
      ? `${state.job}: no run yet`
      : `${state.job}: ${state.record.state} - ${made} of ${steps.length} ${count} made`,
  );

  fill(
    el('steps-body'),
    steps.map((step) => row([step.id, step.state, step.backend, step.model, step.reason])),
    5,
  );

  fillList(
    el('job-log'),
    state.log.map(logLine),
  );
}

/** The timeline the server last answered, and the rows the page has moved since. */
let timeline = { relative: 'the cut', fps: null, scenes: [], unplaced: [] };
let draft = [];

/** The scale a gesture is read at: pixels for one second of film, from the zoom control. */
let pixelsPerSecond = DEFAULT_PIXELS_PER_SECOND;

/** The rate the strip is counted at: the cut's own, from the engine's answer. */
function rate() {
  return timeline.fps ?? null;
}

/** Where the film ends, in frames: the last row's start plus the frames it lasts. */
function endOfFilm() {
  const last = draft[draft.length - 1];
  return last === undefined ? 0 : last.start_frame + last.frames;
}

/** The rows and the two sentences under them, from the draft. */
function drawTimeline() {
  fill(el('timeline-body'), draft.map(timelineRow), 6);

  el('timeline-unplaced').textContent =
    timeline.unplaced.length === 0
      ? 'every scene of the storyboard is in the cut'
      : `${timeline.unplaced.join(', ')} - assemble places a scene whose asset is there`;

  const count = draft.length === 1 ? 'scene' : 'scenes';
  const length = seconds(secondsOf(endOfFilm(), rate()) ?? 0);

  timelineNote(
    draft.length === 0
      ? `${timeline.relative}: no scene yet - assemble the project first`
      : `${timeline.relative}: ${draft.length} ${count}, ${length}s - ${SNAP_PIXELS}px snaps to an edge`,
  );
}

/** The timeline panel, from one answer: the rows are the film, in the order it plays them. */
function renderTimeline(answer) {
  timeline = answer;
  draft = answer.scenes.map((scene) => ({ ...scene }));
  drawTimeline();
}

/** A button that moves one row, disabled at the end it would have to leave the film from. */
function moveButton(index, by) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'move quiet';
  button.textContent = by < 0 ? '\u25b2' : '\u25bc';
  button.setAttribute('aria-label', `move row ${index + 1} ${by < 0 ? 'up' : 'down'}`);
  button.disabled = index + by < 0 || index + by >= draft.length;
  button.addEventListener('click', () => move(index, by));
  return button;
}

/** One row: where it plays, which scene, when it starts, how long, how it joins, and its handles. */
function timelineRow(scene, index) {
  const tr = document.createElement('tr');
  const fps = rate();

  const position = document.createElement('td');
  position.className = 'position';
  position.textContent = String(index + 1);

  const name = document.createElement('td');
  name.textContent = scene.id;

  // The grip is the gesture: a handle a person drags, beside the number they can type instead. Both
  // end in the same field, so a drag is a faster way to say what the input says exactly.
  const starts = document.createElement('td');
  starts.className = 'starts';

  const grip = document.createElement('span');
  grip.className = 'grip';
  grip.title = 'drag to move this scene';
  grip.setAttribute('aria-hidden', 'true');
  grip.addEventListener('pointerdown', (event) => beginDrag(event, index, grip));

  const start = document.createElement('input');
  start.className = 'start';
  start.type = 'number';
  start.step = '0.001';
  start.min = '0';
  start.value = seconds(secondsOf(scene.start_frame, fps) ?? 0);
  start.setAttribute('aria-label', `${scene.id} start, in seconds`);
  start.addEventListener('change', () => retime(index, start.value));
  starts.append(grip, start);

  const length = document.createElement('td');
  length.textContent = `${seconds(secondsOf(scene.frames, fps) ?? 0)}s`;

  const join = document.createElement('td');
  join.textContent = scene.transition_in;

  const moves = document.createElement('td');
  moves.className = 'moves';
  moves.append(moveButton(index, -1), moveButton(index, 1));

  tr.append(position, name, starts, length, join, moves);
  return tr;
}

/**
 * A drag of one row's start: the gesture begins, the magnet answers, and the strip moves under it.
 *
 * The edge index is built here, once, and the row being dragged is left out of it - its own start
 * would be an edge it could never leave. Every pointer move asks that one index a question, so a drag
 * of nine scenes costs what a drag of two does. The pointer is captured on the grip so a drag that
 * leaves the row still ends when the button is let go, and the frame the gesture lands on is what the
 * draft holds until `Save` writes it.
 */
function beginDrag(event, index, grip) {
  const fps = rate();
  if (fps === null) return;
  if (event.button !== undefined && event.button !== 0) return;

  event.preventDefault();

  const origin = { x: event.clientX, frame: draft[index].start_frame };
  const edges = edgeIndex(draft.filter((_, at) => at !== index));
  const scale = pixelsPerSecond;

  grip.setPointerCapture?.(event.pointerId);

  const followed = (point) => {
    const frame = draggedFrame(origin.frame, point.clientX - origin.x, { pixelsPerSecond: scale, fps });
    if (frame === null) return;

    retimeTo(index, snappedFrame(frame, edges, { pixelsPerSecond: scale, fps }));
  };

  const ended = () => {
    grip.removeEventListener('pointermove', followed);
    grip.removeEventListener('pointerup', ended);
    grip.removeEventListener('pointercancel', ended);
    timelineNote(`${draft[index].id}: frame ${draft[index].start_frame} - Save writes it`);
  };

  grip.addEventListener('pointermove', followed);
  grip.addEventListener('pointerup', ended);
  grip.addEventListener('pointercancel', ended);
}

/**
 * Move one row, and re-time the strip from zero.
 *
 * A move changes where every later row plays, so the starts are recomputed rather than dragged
 * along: the rows a person can see stay contiguous, and the strip that is saved is one film. Counted
 * in frames, so a reorder cannot walk the schedule off the grid.
 */
function move(index, by) {
  const to = index + by;
  if (to < 0 || to >= draft.length) return;

  const [moved] = draft.splice(index, 1);
  draft.splice(to, 0, moved);

  let clock = 0;
  for (const scene of draft) {
    scene.start_frame = clock;
    clock += scene.frames;
  }

  drawTimeline();
}

/**
 * Put a row on a frame, and shift the rows after it by the same difference.
 *
 * The one edit a typed start and a drag both make. What came before is the timeline a person was
 * looking at, so only the rest of the strip moves - including a negative difference, which puts one
 * scene over the end of the one ahead of it and is a cut the engine will still write.
 */
function retimeTo(index, frame) {
  const difference = frame - draft[index].start_frame;
  if (difference === 0) return;

  draft[index].start_frame = frame;
  for (const scene of draft.slice(index + 1)) scene.start_frame += difference;

  drawTimeline();
}

/**
 * Put a row at the time typed into it, rounded once onto the cut's grid.
 *
 * The input is seconds because that is what a person reads; the strip is frames because that is what
 * the film is made of. `frameOf` is the one line between them, and a value that is not a time at all
 * is a sentence rather than a row moved to nowhere.
 */
function retime(index, value) {
  const typed = Number(value);
  const frame = typed >= 0 ? frameOf(typed, rate()) : null;

  if (frame === null) {
    timelineNote(`${value} is not a frame a film can begin at`);
    drawTimeline();
    return;
  }

  retimeTo(index, frame);
  timelineNote(`${draft[index].id}: frame ${frame} - Save writes it`);
}


/** Every panel, from the three reads the interface offers. */
async function load() {
  const [project, job, cut] = await Promise.all([
    api('/api/project'),
    api('/api/job'),
    api('/api/timeline'),
  ]);

  renderProject(project.status);
  renderJob(job);
  renderTimeline(cut.timeline);
}

/**
 * The rows the page holds, written into the cut.
 *
 * Only an id and a frame travel: the order of the list is the order of the film, the length is the
 * storyboard's, and the join at each position is the engine's to name. A frame rather than a time,
 * because that is what the cut states - so what reaches the server is a list a terminal could have
 * written, which is what keeps the page a caller of the engine rather than a second cut of its own.
 * The answer is what the file says now, so the panel is redrawn from it rather than from what the
 * page hoped it wrote.
 *
 * The revision the page read travels with them, because the file it is writing is the one it drew.
 */
async function saveRows() {
  const answer = await api('/api/timeline', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      scenes: draft.map((scene) => ({ id: scene.id, start_frame: scene.start_frame })),
      revision: timeline?.revision ?? null,
    }),
  });

  renderTimeline(answer.timeline);
  return answer.timeline;
}

/**
 * A refusal, shown - and the file as it now stands when the answer carried one.
 *
 * A stale save is the case this exists for: the server answers it with the refusal and the cut the
 * project now holds, so the panel is redrawn from that file and the sentence says what happened. The
 * next `Save` then carries the revision of the rows a person is actually looking at.
 */
function refused(error) {
  if (error.body?.timeline !== undefined) renderTimeline(error.body.timeline);
  timelineNote(error.message);
}

/** The three timeline controls, so a save and a preview cannot overlap. */
function setTimelineBusy(value) {
  el('save').disabled = value;
  el('preview').disabled = value;
  el('reload').disabled = value;
}

/** `Save`: the strip on the page becomes the cut `preview` and `export` read. */
async function saveTimeline() {
  if (el('save').disabled) return;

  setTimelineBusy(true);
  try {
    const saved = await saveRows();
    const count = saved.scenes.length === 1 ? 'scene' : 'scenes';
    timelineNote(
      `${saved.relative}: written - ${saved.scenes.length} ${count}, ` +
        `${seconds(saved.duration_seconds)}s, revision ${saved.revision}`,
    );
  } catch (error) {
    refused(error);
  } finally {
    setTimelineBusy(false);
  }
}

/**
 * `Preview`: the film the timeline describes, watched before any export of it.
 *
 * The rows are written first, because a preview of the cut on disk would be a preview of the last
 * save rather than of the strip a person is looking at - and the file the program leaves is named in
 * the answer, so there is nothing to guess about where the film went.
 */
async function previewFilm() {
  if (el('preview').disabled) return;

  setTimelineBusy(true);
  try {
    const saved = await saveRows();
    const { preview } = await api('/api/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });

    timelineNote(
      `preview: ${preview.relative} - ${seconds(preview.duration_seconds)}s of ` +
        `${saved.relative}`,
    );
  } catch (error) {
    refused(error);
  } finally {
    setTimelineBusy(false);
  }
}

/** `Reload`: the timeline as the cut states it, throwing the page's moves away. */
async function reloadTimeline() {
  if (el('reload').disabled) return;

  setTimelineBusy(true);
  try {
    renderTimeline((await api('/api/timeline')).timeline);
  } catch (error) {
    timelineNote(error.message);
  } finally {
    setTimelineBusy(false);
  }
}

/** The job panel alone, while a run is in flight. */
async function watch() {
  renderJob(await api('/api/job'));
}

/** Whether a run this page started is still in flight, so a second submit cannot be sent. */
let busy = false;

/** The three controls a run owns: started by one, stopped by another, named by the third. */
function setBusy(value) {
  el('run').disabled = value;
  el('cancel').disabled = !value;
  el('job-name').disabled = value;
}

/**
 * Start the job the field names, and watch it until it settles.
 *
 * The body is `{}` when the field is empty, so the server's own default job is used rather than an
 * empty name - a job name is a file name, and `""` is not one. The poll is what shows the run
 * growing: `src/jobs.js` writes the record per step and `src/logs.js` appends one line per event, so
 * there is nothing to wait for at the end that is not already on disk.
 */
async function submit() {
  if (busy) return;

  busy = true;
  setBusy(true);
  note('running...');

  const polling = setInterval(() => {
    watch().catch(() => {}); // a poll that fails is not the run failing; the submit is the one that says
  }, POLL_MS);

  try {
    const job = el('job-name').value.trim();
    const answer = await api('/api/job', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(job === '' ? {} : { job }),
    });

    await load();
    note(`${answer.run.job}: ${answer.run.state ?? 'nothing owed'}`);
  } catch (error) {
    note(error.message);
  } finally {
    clearInterval(polling);
    busy = false;
    setBusy(false);
  }
}

/**
 * Ask the run to stop.
 *
 * The request is the marker file the engine writes (`jobs/<job>.cancel`), honoured at the run's next
 * step, so this answers long before the run ends - the poll is what shows it ending, and a scene
 * that was mid-flight goes back to the state it was found in rather than to `failed`.
 */
async function stop() {
  try {
    const job = el('job-name').value.trim();
    const answer = await api('/api/cancel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(job === '' ? {} : { job }),
    });

    note(`${answer.cancel} written - the run stops at its next step`);
  } catch (error) {
    note(error.message);
  }
}

/** The page's controls, and the first read. */
function main() {
  el('run').addEventListener('click', submit);
  el('cancel').addEventListener('click', stop);
  el('refresh').addEventListener('click', () => {
    load().catch((error) => note(error.message));
  });

  const zoom = el('timeline-zoom');
  pixelsPerSecond = Number(zoom.value) || DEFAULT_PIXELS_PER_SECOND;
  zoom.addEventListener('input', () => {
    pixelsPerSecond = Number(zoom.value) || DEFAULT_PIXELS_PER_SECOND;
    timelineNote(`${pixelsPerSecond} pixels a second - the same ${SNAP_PIXELS}px gesture, snapped the same way`);
  });

  el('save').addEventListener('click', saveTimeline);
  el('preview').addEventListener('click', previewFilm);
  el('reload').addEventListener('click', reloadTimeline);

  setBusy(false);
  setTimelineBusy(false);

  load().catch((error) => {
    note(error.message);
    timelineNote(error.message);
  });
}

main();
