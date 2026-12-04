// The GUI's behaviour: one page over `gui/server.js`, and no state of its own.
//
// Everything here is asking and drawing. The scenes, their asset states, the settings that won and
// the sentence that closes the report all arrive from `status`; a job's steps, its state and its log
// arrive from `readJob` and `readLog`. Nothing is counted, guessed or decided in this file, which is
// what keeps the interface a second caller of the engine rather than a second implementation of it.
//
// Three decisions hold the module together:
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

/** How often the job panel is read while a run is in flight, in milliseconds. */
const POLL_MS = 1000;

/** One request, as JSON, with the server's own refusal as the error. */
async function api(path, options = undefined) {
  const response = await fetch(path, options);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null; // an answer that is not JSON is the failure below, not a second one here
  }

  if (!response.ok) throw new Error(body?.error ?? `${path}: ${response.status} ${response.statusText}`);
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
 * The job panel's line is the page's one live region, so a run that fails is announced rather than
 * drawn silently. It is written here and nowhere else.
 */
function note(text) {
  el('job-state').textContent = text;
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

/** Both panels, from the two reads the interface offers. */
async function load() {
  const [project, job] = await Promise.all([api('/api/project'), api('/api/job')]);
  renderProject(project.status);
  renderJob(job);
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

  setBusy(false);
  load().catch((error) => note(error.message));
}

main();
