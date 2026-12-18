import type { ColorFn } from '../types/config.js';

const ESC = '\x1b[';

/** Open/close sequences of the wrappers built by `sgr`, so `compose` can fuse them. */
const sgrSeqs = new WeakMap<ColorFn, { open: string; close: string }>();

/**
 * Wraps text in an SGR pair. Any reset of the same kind already inside `text`
 * is re-opened, so nesting two styles cannot truncate the outer one.
 */
function sgr(open: number, close: number): ColorFn {
  const openSeq = `${ESC}${open}m`;
  const closeSeq = `${ESC}${close}m`;
  const reopen = closeSeq + openSeq;

  const fn: ColorFn = (text: string) =>
    text.includes(closeSeq)
      ? openSeq + text.replaceAll(closeSeq, reopen) + closeSeq
      : openSeq + text + closeSeq;
  sgrSeqs.set(fn, { open: openSeq, close: closeSeq });
  return fn;
}

const FG_CLOSE = 39;

const blackFg = sgr(30, FG_CLOSE);
const redFg = sgr(31, FG_CLOSE);
const greenFg = sgr(32, FG_CLOSE);
const yellowFg = sgr(33, FG_CLOSE);
const blueFg = sgr(34, FG_CLOSE);
const magentaFg = sgr(35, FG_CLOSE);
const cyanFg = sgr(36, FG_CLOSE);
const blackBrightFg = sgr(90, FG_CLOSE);
const blueBrightFg = sgr(94, FG_CLOSE);

/**
 * `outer(inner(text))`. When both are `sgr` wrappers sharing a reset, the two
 * passes are fused into one with the same output: every reset inside `text`
 * re-opens both styles, and the inner reset re-opens the outer style.
 */
const compose = (outer: ColorFn, inner: ColorFn): ColorFn => {
  const o = sgrSeqs.get(outer);
  const i = sgrSeqs.get(inner);
  if (!o || !i || o.close !== i.close) return text => outer(inner(text));

  const close = o.close;
  const head = o.open + i.open;
  const reopen = close + head;
  const tail = close + o.open + close;
  return (text: string) =>
    text.includes(close)
      ? head + text.replaceAll(close, reopen) + tail
      : head + text + tail;
};

/** Per-level colors, plus the general-purpose styles re-exported by the package. */
export const colors = {
  info: cyanFg,
  infoDim: compose(cyanFg, blackBrightFg),
  warn: yellowFg,
  warnDim: compose(yellowFg, blackBrightFg),
  error: redFg,
  errorDim: compose(redFg, blackBrightFg),
  success: greenFg,
  successDim: compose(greenFg, blackBrightFg),
  debug: magentaFg,
  debugDim: compose(magentaFg, blackBrightFg),
  trace: blueFg,
  traceDim: compose(blueFg, blackBrightFg),
  verbose: blackBrightFg,
  verboseDim: blackFg,

  bold: sgr(1, 22),
  dim: blackBrightFg,
  italic: sgr(3, 23),
  underline: sgr(4, 24),

  red: redFg,
  green: greenFg,
  yellow: yellowFg,
  blue: blueFg,
  magenta: magentaFg,
  cyan: cyanFg,
  gray: blackBrightFg,
  brightBlue: blueBrightFg,
} as const;

/** Applies `colorFn` to `text`, or returns it untouched when disabled. */
export function colorize(text: string, colorFn: ColorFn, enabled: boolean = true): string {
  if (!enabled) return text;
  return typeof colorFn === 'function' ? colorFn(text) : text;
}

/** Removes ANSI SGR escape sequences from `text`. */
export function stripColors(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

function createColorFunction(colorFn: ColorFn) {
  return (text: string, enabled: boolean = true) => colorize(text, colorFn, enabled);
}

export const red = /*#__PURE__*/ createColorFunction(redFg);
export const green = /*#__PURE__*/ createColorFunction(greenFg);
export const yellow = /*#__PURE__*/ createColorFunction(yellowFg);
export const blue = /*#__PURE__*/ createColorFunction(blueFg);
export const magenta = /*#__PURE__*/ createColorFunction(magentaFg);
export const cyan = /*#__PURE__*/ createColorFunction(cyanFg);
export const gray = /*#__PURE__*/ createColorFunction(blackBrightFg);
export const brightBlue = /*#__PURE__*/ createColorFunction(blueBrightFg);

/** Reports whether `text` contains ANSI escape sequences. */
export function hasColors(text: string): boolean {
  return text !== stripColors(text);
}

/** Highlights `code` when it is JSON; other languages are returned unchanged. */
export function highlightCode(code: string, language?: string): string {
  try {
    if (language === 'json' || code.trim().startsWith('{') || code.trim().startsWith('[')) {
      return highlightJson(code);
    }

    return code;
  } catch {
    return code;
  }
}

// Matches whole JSON tokens (strings, numbers, literals) so that values which
// themselves contain quotes or colons cannot be mis-highlighted.
const JSON_TOKEN =
  /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;

function highlightJson(jsonString: string): string {
  return jsonString.replace(JSON_TOKEN, (match, _token, colon) => {
    if (colon !== undefined) return blueFg(match);
    if (match.startsWith('"')) return greenFg(match);
    if (match === 'true' || match === 'false') return magentaFg(match);
    if (match === 'null') return redFg(match);
    return yellowFg(match);
  });
}

const KEY_OPEN = `${ESC}34m`;
const STRING_OPEN = `${ESC}32m`;
const BOOL_OPEN = `${ESC}35m`;
const NULL_OPEN = `${ESC}31m`;
const NUMBER_OPEN = `${ESC}33m`;
const FG_RESET = `${ESC}${FG_CLOSE}m`;

/**
 * Same output as `highlightJson`, but only for text produced by
 * `JSON.stringify`: tokens are found in one pass without a regex. Such text is
 * valid JSON with no raw escape characters, so no token needs a reset re-opened
 * and keys are always followed directly by their colon.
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
      open = BOOL_OPEN;
    } else if (c === 102 /* f */) {
      end = i + 5;
      open = BOOL_OPEN;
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
export function formatObject(obj: any, enableColors: boolean = true): string {
  if (typeof obj === 'string') return obj;

  const jsonString = JSON.stringify(obj, null, 2);

  if (!enableColors) return jsonString;

  // `JSON.stringify` yields undefined for functions, symbols and undefined.
  return typeof jsonString === 'string' ? highlightStringifiedJson(jsonString) : jsonString;
}
