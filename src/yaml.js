// ClipSpindle's YAML subset: read losslessly, write back unchanged.
//
// `docs/formats.md` works one example of each project file, and those three examples are the
// corpus this module answers to: `stringify(parse(text))` returns the same bytes, down to the
// author's choice of quoting, the blank lines between sections and any comment they left. That is
// not politeness. A `generate` run flips a scene's `visual.status` inside a hand-edited
// `storyboard.yaml`, and a reader that reformatted the file on the way back out would turn one word
// into a whole-file diff - the person reviewing it would no longer be able to see what changed.
//
// The subset is closed. A construct outside it is refused with the line that carried it, because a
// reader that guesses is a writer that silently changes someone's project. `READ_CONSTRUCTS` and
// `REFUSED_CONSTRUCTS` below are the two lists, and `docs/formats.md` carries the same two in the
// section a person reads: one fact in two copies, held against each other by
// `test/formats.test.js`, so a construct added to one and not the other fails the suite rather than
// going quiet.
//
// The exports are `YamlError` for a refusal, `parse` for a tree that keeps the source's order,
// quoting style, comments and indentation, `stringify` to write either that tree or a plain value,
// `toValue` to hand a caller the plain data, `fromValue` for the files ClipSpindle writes itself,
// and the two construct lists the doc repeats. `parse` reads no file and takes no flag - `src/` is
// the engine, the CLI is one caller of it, and a future GUI is a second caller rather than a second
// pipeline.

/**
 * What the reader accepts, named the way `docs/formats.md` names it, in the order the doc's table
 * is written.
 *
 * A closed list for the reason the visual types are closed: either the reader knows how to read a
 * construct and write it back, or it refuses the line. Editing this array without editing the doc's
 * `### Read` table is a claim the suite refuses.
 */
export const READ_CONSTRUCTS = Object.freeze([
  'block mappings',
  'block sequences',
  'nested blocks',
  'plain scalars',
  'double-quoted scalars',
  'single-quoted scalars',
  'integers and decimals',
  'booleans',
  'comments',
  'blank lines',
  'windows line endings',
]);

/**
 * What it refuses, named the same way and in the same order as the doc's `### Refused` table.
 *
 * The refusals are the half that keeps the promise: `stringify(parse(text))` returns the same bytes,
 * so a construct the writer could not print back character for character is one the reader has to
 * turn down instead of normalising.
 */
export const REFUSED_CONSTRUCTS = Object.freeze([
  'tab indentation',
  'trailing whitespace',
  'document markers',
  'flow collections',
  'block scalars',
  'anchors, aliases and tags',
  'reserved indicators',
  'duplicate keys',
  'a key with no value',
  'null',
  'a comment after a value',
  'two spaces after a colon',
  'an unterminated or unknown-escaped quote',
  'a scalar the writer would print differently',
]);

/** A refusal, carrying the 1-based line number a person needs in order to fix the file. */
export class YamlError extends Error {
  constructor(message, line) {
    super(`line ${line}: ${message}`);
    this.name = 'YamlError';
    this.line = line;
  }
}

/** A key is a bare word; anything else has to be quoted. */
const WORD = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** What the subset reads as a number. Anything else that looks numeric is refused, not coerced. */
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;

/** A string the writer may print without quotes: a bare word that is not a keyword or a number. */
const PLAIN_STRING = /^[A-Za-z_][A-Za-z0-9_./-]*$/;

/** `null` is absent from the subset: the two words that would mean it are refused instead. */
const NULLS = new Set(['null', '~']);

/** A leading indicator begins a construct this module does not read, so it says which. */
const INDICATORS = new Map([
  ['&', 'an anchor'],
  ['*', 'an alias'],
  ['!', 'a tag'],
  ['|', 'a block scalar'],
  ['>', 'a block scalar'],
  ['{', 'a flow mapping'],
  ['[', 'a flow sequence'],
  ['%', 'a directive'],
  ['@', 'a reserved indicator'],
  ['`', 'a reserved indicator'],
  ['?', 'an explicit key'],
]);

/** The escapes the reader knows, each with the writer's inverse in `DOUBLE_ESCAPES` below. */
const ESCAPES = new Map([
  ['"', '"'],
  ['\\', '\\'],
  ['/', '/'],
  ['n', '\n'],
  ['t', '\t'],
  ['r', '\r'],
  ['0', '\0'],
]);

const DOUBLE_ESCAPES = new Map([
  ['"', '\\"'],
  ['\\', '\\\\'],
  ['\n', '\\n'],
  ['\t', '\\t'],
  ['\r', '\\r'],
  ['\0', '\\0'],
]);

/** A line that starts a sequence item: `-` alone, or `- ` and the item's first line. */
const isItem = (line) => line.content === '-' || line.content.startsWith('- ');

/** What a dash line begins with when it carries a mapping's first key rather than the item itself. */
const ENTRY_HEAD = /^[A-Za-z_][A-Za-z0-9_-]*:( |$)/;

/**
 * Read a document into a tree that keeps what the author wrote.
 *
 * The tree is `document`, `map`, `seq`, `item`, `entry`, `scalar` and `trivia` nodes. Every node that
 * can begin a line carries a `lead` (the blank lines and comments above it) and every block carries
 * a `trail` (the ones below it), both holding the source's own text, so a comment keeps the column
 * the author put it in. A scalar keeps its `style` rather than its source text, which is what lets a
 * caller change `status.value` and have exactly one line move.
 *
 * @param {string} text the whole file
 * @returns {{kind: 'document', lead: object[], body: object | null, trail: object[],
 *   finalNewline: boolean}}
 * @throws {YamlError} for any construct outside the subset, naming the line that carried it
 */
export function parse(text) {
  const { lines, finalNewline } = scan(text);
  let index = 0;

  const peek = () => lines[index] ?? null;
  const fail = (line, message) => {
    throw new YamlError(message, line.line);
  };

  /** Blank lines and comments up to the next significant line, source text and all. */
  function takeTrivia() {
    const out = [];
    while (lines[index] !== undefined && lines[index].trivia !== null) {
      out.push({ kind: 'trivia', raw: lines[index].raw, line: lines[index].line });
      index += 1;
    }
    return out;
  }

  /** A block at the indent of the next line, with the trivia that preceded it as its lead. */
  function parseBlock(lead = []) {
    const line = peek();
    const node = isItem(line) ? parseSeq(line.indent) : parseMap(line.indent);
    node.lead = lead;
    return node;
  }

  function parseMap(indent) {
    const node = { kind: 'map', indent, entries: [], lead: [], trail: [], line: peek().line };
    for (;;) {
      const lead = takeTrivia();
      const line = peek();
      if (line === null || line.indent < indent) {
        node.trail = lead;
        return node;
      }
      if (line.indent > indent) fail(line, 'indentation does not line up with the block above');
      if (isItem(line)) fail(line, 'a sequence item cannot sit beside mapping keys');
      const entry = parseEntry(line, indent, lead);
      if (node.entries.some((other) => other.key.value === entry.key.value)) {
        fail(line, `the key "${entry.key.value}" is already in this block`);
      }
      node.entries.push(entry);
    }
  }

  function parseSeq(indent) {
    const node = { kind: 'seq', indent, items: [], lead: [], trail: [], line: peek().line };
    for (;;) {
      const lead = takeTrivia();
      const line = peek();
      // A shallower line belongs to an enclosing block, and so does a key at this sequence's own
      // column - that is how `scenes:\n- id: scene-01` is written, and it is read as one item list.
      if (line === null || line.indent < indent) {
        node.trail = lead;
        return node;
      }
      if (line.indent === indent && !isItem(line)) {
        node.trail = lead;
        return node;
      }
      if (line.indent > indent) fail(line, 'indentation does not line up with the block above');
      node.items.push(parseItem(line, indent, lead));
    }
  }

  function parseItem(line, indent, lead) {
    if (line.content === '-') {
      index += 1;
      return { kind: 'item', inline: false, lead, value: parseBlock(takeTrivia()), line: line.line };
    }
    const rest = line.content.slice(2);
    if (rest === '') fail(line, 'a dash with nothing after it carries no item');
    if (rest.startsWith('-')) fail(line, 'a sequence inside a sequence on one line is outside the subset');
    if (rest.startsWith('{') || rest.startsWith('[')) {
      fail(line, 'a flow collection is outside the subset');
    }
    // The dash line carries either the item itself (`- 1`) or the first key of a mapping whose column
    // starts two characters in (`- id: scene-01`). A quoted first key would be read as a scalar and
    // refused for the content after it, which is the one thing a quoted key buys and nothing needs.
    if (!ENTRY_HEAD.test(rest)) {
      index += 1;
      return { kind: 'item', inline: true, lead, value: parseScalar(rest, line), line: line.line };
    }
    lines[index] = { ...line, indent: indent + 2, content: rest };
    return { kind: 'item', inline: true, lead, value: parseMap(indent + 2), line: line.line };
  }

  function parseEntry(line, indent, lead) {
    const { key, rest } = splitKey(line);
    index += 1;
    if (rest !== '') return { kind: 'entry', key, value: parseScalar(rest, line), lead, line: line.line };
    const blockLead = takeTrivia();
    const first = peek();
    // A sequence may sit at its key's own column; a mapping may not, since its keys would then be
    // indistinguishable from the key that introduced it.
    if (first === null || first.indent < indent || (first.indent === indent && !isItem(first))) {
      fail(line, `the key "${key.value}" has no value and no indented block under it`);
    }
    return { kind: 'entry', key, value: parseBlock(blockLead), lead, line: line.line };
  }

  function splitKey(line) {
    const { content } = line;
    if (content.startsWith('"') || content.startsWith("'")) {
      const { value, end } = readQuoted(content, 0, line);
      if (content[end] !== ':') fail(line, 'a quoted key is followed by ":"');
      const style = content.startsWith("'") ? 'single' : 'double';
      return { key: stringNode(value, style, line.line), rest: afterColon(content.slice(end + 1), line) };
    }
    const colon = content.indexOf(':');
    if (colon === -1) fail(line, 'a line in a block is "key: value"');
    const word = content.slice(0, colon);
    if (!WORD.test(word)) {
      fail(line, 'a plain key is a bare word - quote a key that has spaces or indicators in it');
    }
    return { key: stringNode(word, 'plain', line.line), rest: afterColon(content.slice(colon + 1), line) };
  }

  /** Exactly one space follows the colon: the writer prints one, so the reader demands one. */
  function afterColon(text, line) {
    if (text === '') return '';
    if (!text.startsWith(' ')) fail(line, 'a key and its value are separated by ": "');
    if (text.startsWith('  ')) fail(line, 'exactly one space follows a colon');
    return text.slice(1);
  }

  function readQuoted(text, start, line) {
    const quote = text[start];
    let value = '';
    let at = start + 1;
    for (;;) {
      if (at >= text.length) {
        fail(line, `an unterminated ${quote === '"' ? 'double' : 'single'}-quoted scalar`);
      }
      const char = text[at];
      if (quote === "'" && char === "'") {
        if (text[at + 1] === "'") {
          value += "'";
          at += 2;
          continue;
        }
        return { value, end: at + 1 };
      }
      if (quote === '"' && char === '"') return { value, end: at + 1 };
      if (quote === '"' && char === '\\') {
        const replacement = ESCAPES.get(text[at + 1]);
        if (replacement === undefined) {
          fail(line, `the escape "\\${text[at + 1] ?? ''}" is not one the subset reads`);
        }
        value += replacement;
        at += 2;
        continue;
      }
      value += char;
      at += 1;
    }
  }

  function parseScalar(text, line) {
    let node;
    if (text.startsWith('"') || text.startsWith("'")) {
      const { value, end } = readQuoted(text, 0, line);
      if (end !== text.length) fail(line, 'content after a closing quote');
      node = stringNode(value, text.startsWith("'") ? 'single' : 'double', line.line);
    } else {
      node = plainScalar(text, line);
    }
    // The rule that makes "written back unchanged" true of the whole file: a scalar the writer
    // would print differently is a scalar the reader refuses, rather than quietly rewriting it.
    let again = null;
    try {
      again = emitScalar(node);
    } catch {
      again = null;
    }
    if (again !== text) {
      const printed = JSON.stringify(again);
      fail(line, `the writer would print ${printed}, so "${text}" is refused rather than rewritten`);
    }
    return node;
  }

  function plainScalar(text, line) {
    if (text.startsWith('#')) fail(line, 'a value is not a comment');
    const indicator = INDICATORS.get(text[0]);
    if (indicator !== undefined) fail(line, `${indicator} is outside the subset`);
    if (text.includes(': ') || text.endsWith(':')) {
      fail(line, 'a plain value may not carry ": " - quote it');
    }
    if (text.includes(' #')) {
      fail(line, 'a comment after a value is outside the subset: put it on its own line');
    }
    if (NULLS.has(text)) fail(line, 'null is outside the subset, and a key with no value is refused too');
    if (text === 'true' || text === 'false') {
      return { kind: 'scalar', type: 'boolean', style: 'plain', value: text === 'true', line: line.line };
    }
    if (NUMBER.test(text)) {
      return { kind: 'scalar', type: 'number', style: 'plain', value: Number(text), line: line.line };
    }
    return stringNode(text, 'plain', line.line);
  }

  const document = { kind: 'document', lead: [], body: null, trail: [], finalNewline };
  document.lead = takeTrivia();
  if (index < lines.length) document.body = parseBlock();
  document.trail = takeTrivia();
  if (index < lines.length) fail(peek(), 'content follows the end of the document');
  return document;
}

/** One scalar node, in the style the writer should print it in. */
const stringNode = (value, style, line) => ({ kind: 'scalar', type: 'string', style, value, line });

/**
 * Split the text into physical lines, each one blank, a comment, or significant.
 *
 * `\r\n` is read and `\n` is written. The project files are diffed and reviewed, and a line ending
 * that followed the platform would make the first commit from another machine touch every line.
 */
function scan(text) {
  const normalized = String(text).replace(/\r\n?/g, '\n');
  const finalNewline = normalized.endsWith('\n');
  const body = finalNewline ? normalized.slice(0, -1) : normalized;
  const raws = body === '' ? [] : body.split('\n');
  const lines = raws.map((raw, position) => {
    const line = position + 1;
    const indentText = /^[ \t]*/.exec(raw)[0];
    if (indentText.includes('\t')) throw new YamlError('tab indentation is outside the subset', line);
    const indent = indentText.length;
    const content = raw.slice(indent);
    if (content === '') return { raw, indent, content, line, trivia: 'blank' };
    if (content.startsWith('#')) return { raw, indent, content, line, trivia: 'comment' };
    if (content !== content.trimEnd()) {
      throw new YamlError('trailing whitespace is refused: the writer would not print it back', line);
    }
    if (content === '---' || content === '...') {
      throw new YamlError(`the document marker "${content}" belongs to a file of many documents`, line);
    }
    return { raw, indent, content, line, trivia: null };
  });
  return { lines, finalNewline };
}

/**
 * Write a parsed tree, or a plain value, as text in this subset.
 *
 * A tree is printed back as it was read - a scalar from its `style` and its current `value`, a
 * block from the `indent` it was found at - so changing one value moves one line. A plain value is
 * written in the layout `docs/formats.md` demonstrates: two columns per level, `- ` for an item,
 * double quotes only where a bare word would be read as something else.
 *
 * @param {object} input a `document` node, any other node, or a plain value
 * @returns {string}
 */
export function stringify(input) {
  if (isNode(input)) {
    const lines = emitWithTrivia(input);
    return input.kind === 'document' && input.finalNewline === false
      ? lines.join('\n')
      : `${lines.join('\n')}\n`;
  }
  const document = { kind: 'document', lead: [], trail: [], finalNewline: true, body: fromValue(input) };
  return `${emitWithTrivia(document).join('\n')}\n`;
}

/** Whether a value is already a tree of this module's nodes, rather than plain data. */
function isNode(input) {
  if (input === null || typeof input !== 'object') return false;
  if (input.kind === 'document') return true;
  if (input.kind === 'scalar') return typeof input.style === 'string';
  if (input.kind === 'map') return Array.isArray(input.entries) && typeof input.indent === 'number';
  if (input.kind === 'seq') return Array.isArray(input.items) && typeof input.indent === 'number';
  return false;
}

/** The node's own lines: its trivia lead, then the lines it occupies. */
function emitWithTrivia(node) {
  return [...triviaLines(node.lead), ...emitNode(node)];
}

function emitNode(node) {
  if (node.kind === 'scalar') return [emitScalar(node)];
  if (node.kind === 'map') return [...emitMapLines(node), ...triviaLines(node.trail)];
  if (node.kind === 'seq') return [...emitSeqLines(node), ...triviaLines(node.trail)];
  if (node.kind === 'document') {
    const body = node.body === null ? [] : emitWithTrivia(node.body);
    return [...body, ...triviaLines(node.trail)];
  }
  throw new TypeError(`cannot write a "${node.kind}" node`);
}

/** A mapping's entries, each at the column it was read at. */
function emitMapLines(node, firstPrefix = null) {
  const out = [];
  node.entries.forEach((entry, position) => {
    out.push(...triviaLines(entry.lead));
    const prefix = position === 0 && firstPrefix !== null ? firstPrefix : ' '.repeat(node.indent);
    const head = `${prefix}${emitScalar(entry.key)}:`;
    if (entry.value.kind === 'scalar') {
      out.push(`${head} ${emitScalar(entry.value)}`);
      return;
    }
    out.push(head, ...emitWithTrivia(entry.value));
  });
  return out;
}

/** A sequence's items: `- ` carries the item's first line when it has one. */
function emitSeqLines(node) {
  const out = [];
  const dash = `${' '.repeat(node.indent)}- `;
  for (const item of node.items) {
    out.push(...triviaLines(item.lead));
    if (item.value.kind === 'scalar') out.push(`${dash}${emitScalar(item.value)}`);
    else if (item.inline) out.push(...emitMapLines(item.value, dash), ...triviaLines(item.value.trail));
    else out.push(dash.trimEnd(), ...emitWithTrivia(item.value));
  }
  return out;
}

function emitScalar(node) {
  if (node.style === 'double') return `"${escapeDouble(String(node.value))}"`;
  if (node.style === 'single') return `'${String(node.value).replace(/'/g, "''")}'`;
  if (typeof node.value === 'boolean') return node.value ? 'true' : 'false';
  return String(node.value);
}

/** The inverse of `ESCAPES`, so a quoted scalar is printed exactly as it was read. */
function escapeDouble(value) {
  let out = '';
  for (const char of value) {
    const escaped = DOUBLE_ESCAPES.get(char);
    if (escaped !== undefined) out += escaped;
    else if (char < ' ') throw new TypeError(`the subset cannot write ${JSON.stringify(char)}`);
    else out += char;
  }
  return out;
}

const triviaLines = (list) => (list ?? []).map((trivia) => trivia.raw);

/**
 * The plain data a tree carries: objects in the file's own key order, arrays, strings, numbers and
 * booleans. This is what the rest of the engine sees - a scene is data, and the tree is only how
 * the bytes around it are kept.
 *
 * @param {object} node a document or any node in it
 * @returns {unknown}
 */
export function toValue(node) {
  switch (node.kind) {
    case 'document':
      return node.body === null ? null : toValue(node.body);
    case 'scalar':
      return node.value;
    case 'item':
      return toValue(node.value);
    case 'seq':
      return node.items.map(toValue);
    case 'map': {
      const value = {};
      for (const entry of node.entries) value[entry.key.value] = toValue(entry.value);
      return value;
    }
    default:
      throw new TypeError(`cannot read a "${node.kind}" node as a value`);
  }
}

/**
 * The other direction, for the files ClipSpindle writes itself: `init` creates a `project.yaml` and
 * a planner writes a `storyboard.yaml`, and both start from data rather than from text. The style
 * chosen here is the one `docs/formats.md` demonstrates.
 *
 * @param {unknown} value a plain value
 * @param {number} [indent] the column the value starts at
 * @returns {object} a node that `stringify` prints
 */
export function fromValue(value, indent = 0) {
  if (typeof value === 'string') {
    return stringNode(value, needsQuote(value) ? 'double' : 'plain', 0);
  }
  if (typeof value === 'boolean') {
    return { kind: 'scalar', type: 'boolean', style: 'plain', value, line: 0 };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`${value} has no form in the subset`);
    return { kind: 'scalar', type: 'number', style: 'plain', value, line: 0 };
  }
  if (Array.isArray(value)) {
    if (value.length === 0) throw new TypeError('an empty sequence has no form in the subset');
    const items = value.map((item) => {
      const child = fromValue(item, indent + 2);
      const inline = child.kind !== 'seq';
      return { kind: 'item', inline, lead: [], value: child, line: 0 };
    });
    return { kind: 'seq', indent, items, lead: [], trail: [], line: 0 };
  }
  if (value !== null && typeof value === 'object') {
    const pairs = Object.entries(value);
    if (pairs.length === 0) throw new TypeError('an empty mapping has no form in the subset');
    const entries = pairs.map(([key, child]) => {
      if (!WORD.test(key)) {
        throw new TypeError(`"${key}" is not a bare-word key, so it has to be quoted`);
      }
      const node = stringNode(key, 'plain', 0);
      return { kind: 'entry', key: node, value: fromValue(child, indent + 2), lead: [], line: 0 };
    });
    return { kind: 'map', indent, entries, lead: [], trail: [], line: 0 };
  }
  throw new TypeError('null and undefined have no form in the subset');
}

/** A string is quoted unless a bare word would be read back as the same string. */
function needsQuote(value) {
  if (value === '') return true;
  if (NULLS.has(value) || value === 'true' || value === 'false') return true;
  if (NUMBER.test(value)) return true;
  return !PLAIN_STRING.test(value);
}


