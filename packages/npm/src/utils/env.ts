/** Reads an env variable without assuming `process` exists, so browser bundles without a shim don't throw. */
function getEnv(name: string): string | undefined {
  if (typeof process === "undefined" || !process.env) return undefined;
  return process.env[name];
}

/** True unless `NODE_ENV` is `production`. */
export function isDevelopment(): boolean {
  return getEnv("NODE_ENV") !== "production";
}

/** True when `NODE_ENV` is `production`. */
export function isProduction(): boolean {
  return getEnv("NODE_ENV") === "production";
}

export function isNode(): boolean {
  return typeof process !== "undefined" &&
         process.versions !== undefined &&
         typeof process.versions.node === "string";
}

export function isBrowser(): boolean {
  return typeof globalThis !== "undefined" &&
         "window" in globalThis &&
         "document" in globalThis;
}

export function isDeno(): boolean {
  return typeof (globalThis as { Deno?: unknown }).Deno !== "undefined";
}

export function getRuntimeEnvironment(): "node" | "browser" | "deno" | "unknown" {
  // Deno ships a `process` shim, so it must be checked before Node.
  if (isDeno()) return "deno";
  if (isNode()) return "node";
  if (isBrowser()) return "browser";
  return "unknown";
}

/** Whether the current output stream is likely to render ANSI colors. */
export function supportsColor(): boolean {
  if (isBrowser()) return false;
  if (!isNode()) return true;

  if (getEnv("NO_COLOR")) return false;
  if (getEnv("FORCE_COLOR")) return true;

  if (process.stdout && typeof process.stdout.isTTY === "boolean") {
    return process.stdout.isTTY;
  }

  // No TTY flag (e.g. some CI runners): assume colors unless the terminal is dumb.
  return getEnv("TERM") !== "dumb";
}
