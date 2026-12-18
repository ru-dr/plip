import type { ColorFn } from '../types/config.js';

const FG_CODES = {
  black: 30,
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  gray: 90,
  brightBlue: 94,
} as const;

type FgName = keyof typeof FG_CODES;

const sgrSeq = (code: number) => `\x1b[${code}m`;
const FG_RESET = sgrSeq(39);

/**
 * Wraps text in an SGR pair. Any reset of the same kind already inside `text`
 * is re-opened, so nesting two styles cannot truncate the outer one.
 */
function sgr(open: number, close: number): ColorFn {
  const openSeq = sgrSeq(open);
  const closeSeq = sgrSeq(close);
  const reopen = closeSeq + openSeq;
  return (text: string) =>
    text.includes(closeSeq)
      ? openSeq + text.replaceAll(closeSeq, reopen) + closeSeq
      : openSeq + text + closeSeq;
}

/**
 * `fg(gray(text))` fused into one pass with the same output: every reset inside
 * `text` re-opens both styles, and gray's reset re-opens `fg`.
 */
function dimmed(code: number): ColorFn {
  const open = sgrSeq(code);
  const head = open + sgrSeq(FG_CODES.gray);
  const reopen = FG_RESET + head;
  const tail = FG_RESET + open + FG_RESET;
  return (text: string) =>
    text.includes(FG_RESET)
      ? head + text.replaceAll(FG_RESET, reopen) + tail
      : head + text + tail;
}

const fg = {} as Record<FgName, ColorFn>;
for (const name of Object.keys(FG_CODES) as FgName[]) fg[name] = sgr(FG_CODES[name], 39);

/** Per-level colors, plus the general-purpose styles re-exported by the package. */
export const colors = {
  info: fg.cyan,
  infoDim: dimmed(FG_CODES.cyan),
  warn: fg.yellow,
  warnDim: dimmed(FG_CODES.yellow),
  error: fg.red,
  errorDim: dimmed(FG_CODES.red),
  success: fg.green,
  successDim: dimmed(FG_CODES.green),
  debug: fg.magenta,
  debugDim: dimmed(FG_CODES.magenta),
  trace: fg.blue,
  traceDim: dimmed(FG_CODES.blue),
  verbose: fg.gray,
  verboseDim: fg.black,

  bold: sgr(1, 22),
  dim: fg.gray,
  italic: sgr(3, 23),
  underline: sgr(4, 24),

  red: fg.red,
  green: fg.green,
  yellow: fg.yellow,
  blue: fg.blue,
  magenta: fg.magenta,
  cyan: fg.cyan,
  gray: fg.gray,
  brightBlue: fg.brightBlue,
} as const;

/** Applies `colorFn` to `text`, or returns it untouched when disabled. */
export function colorize(text: string, colorFn: ColorFn, enabled: boolean = true): string {
  if (!enabled) return text;
  return typeof colorFn === 'function' ? colorFn(text) : text;
}

const colorFunction = (colorFn: ColorFn) =>
  (text: string, enabled: boolean = true) => colorize(text, colorFn, enabled);

export const red = /*#__PURE__*/ colorFunction(fg.red);
export const green = /*#__PURE__*/ colorFunction(fg.green);
export const yellow = /*#__PURE__*/ colorFunction(fg.yellow);
export const blue = /*#__PURE__*/ colorFunction(fg.blue);
export const magenta = /*#__PURE__*/ colorFunction(fg.magenta);
export const cyan = /*#__PURE__*/ colorFunction(fg.cyan);
export const gray = /*#__PURE__*/ colorFunction(fg.gray);
export const brightBlue = /*#__PURE__*/ colorFunction(fg.brightBlue);

/** Removes ANSI SGR escape sequences from `text`. */
export function stripColors(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

/** Reports whether `text` contains ANSI escape sequences. */
export function hasColors(text: string): boolean {
  return text !== stripColors(text);
}

/** Token colors shared by both JSON highlighters. */
const JSON_PALETTE = {
  key: FG_CODES.blue,
  string: FG_CODES.green,
  boolean: FG_CODES.magenta,
  null: FG_CODES.red,
  number: FG_CODES.yellow,
} as const;

/** Highlights `code` when it is JSON; other languages are returned unchanged. */
export function highlightCode(code: string, language?: string): string {
  try {
    const trimmed = code.trim();
    if (language === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return highlightJson(code);
    }
    return code;
  } catch {
    return code;
  }
}

// Matches whole tokens so values that contain quotes or colons are not mis-highlighted.
const JSON_TOKEN =
  /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;

const paint = {
  key: sgr(JSON_PALETTE.key, 39),
  string: sgr(JSON_PALETTE.string, 39),
  boolean: sgr(JSON_PALETTE.boolean, 39),
  null: sgr(JSON_PALETTE.null, 39),
  number: sgr(JSON_PALETTE.number, 39),
};

function highlightJson(json: string): string {
  return json.replace(JSON_TOKEN, (match, _token, colon) => {
    if (colon !== undefined) return paint.key(match);
    if (match.startsWith('"')) return paint.string(match);
    if (match === 'true' || match === 'false') return paint.boolean(match);
    if (match === 'null') return paint.null(match);
    return paint.number(match);
  });
}

const KEY_OPEN = sgrSeq(JSON_PALETTE.key);
const STRING_OPEN = sgrSeq(JSON_PALETTE.string);
const BOOLEAN_OPEN = sgrSeq(JSON_PALETTE.boolean);
const NULL_OPEN = sgrSeq(JSON_PALETTE.null);
const NUMBER_OPEN = sgrSeq(JSON_PALETTE.number);

/**
 * Same output as `highlightJson`, but valid only for `JSON.stringify` output,
 * which lets it find tokens in one regex-free pass: such text has no raw escape
 * characters (so no reset needs re-opening) and every key is directly followed
 * by its colon.
 */
export function highlightStringifiedJson(json: string): string {
  let out = '';
  let last = 0;
  let i = 0;
  const n = json.length;

  while (i < n) {
    const c = json.charCodeAt(i);
    let end: number;
    let open: string;

    if (c === 34 /* " */) {
      end = i + 1;
      for (;;) {
        const d = json.charCodeAt(end);
        if (d === 92 /* \ */) end += 2;
        else if (d === 34) break;
        else end++;
      }
      end++;
      if (json.charCodeAt(end) === 58 /* : */) {
        end++;
        open = KEY_OPEN;
      } else {
        open = STRING_OPEN;
      }
    } else if (c === 116 /* t */) {
      end = i + 4;
      open = BOOLEAN_OPEN;
    } else if (c === 102 /* f */) {
      end = i + 5;
      open = BOOLEAN_OPEN;
    } else if (c === 110 /* n */) {
      end = i + 4;
      open = NULL_OPEN;
    } else if (c === 45 /* - */ || (c >= 48 && c <= 57)) {
      end = i + 1;
      let d = json.charCodeAt(end);
      while (d >= 48 && d <= 57) d = json.charCodeAt(++end);
      if (d === 46 /* . */) {
        d = json.charCodeAt(++end);
        while (d >= 48 && d <= 57) d = json.charCodeAt(++end);
      }
      if (d === 101 /* e */ || d === 69 /* E */) {
        d = json.charCodeAt(++end);
        if (d === 43 /* + */ || d === 45) d = json.charCodeAt(++end);
        while (d >= 48 && d <= 57) d = json.charCodeAt(++end);
      }
      open = NUMBER_OPEN;
    } else {
      i++;
      continue;
    }

    out += json.slice(last, i) + open + json.slice(i, end) + FG_RESET;
    last = i = end;
  }

  return out + json.slice(last);
}

/** Serializes `obj` as pretty JSON, optionally syntax-highlighted. */
export function formatObject(obj: unknown, enableColors: boolean = true): string {
  if (typeof obj === 'string') return obj;

  const json = JSON.stringify(obj, null, 2);
  if (!enableColors) return json;

  // JSON.stringify returns undefined for functions, symbols and undefined.
  return typeof json === 'string' ? highlightStringifiedJson(json) : json;
}
