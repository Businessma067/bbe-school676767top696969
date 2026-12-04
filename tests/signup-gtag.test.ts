import { afterEach, expect, test } from "bun:test";
import { loadGtagNow } from "../src/components/DeferredGtag";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");

afterEach(() => {
  for (const [key, descriptor] of [
    ["window", originalWindow],
    ["document", originalDocument],
  ] as const) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function browserStub() {
  const scripts: HTMLScriptElement[] = [];
  const state: { dataLayer?: unknown[] } = {};
  Object.defineProperty(globalThis, "window", { configurable: true, value: state });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      createElement: () => ({}) as HTMLScriptElement,
      head: { appendChild: (script: HTMLScriptElement) => scripts.push(script) },
    },
  });
  return { scripts, state };
}

test("loads immediately and shares a single script across callers", async () => {
  const { scripts, state } = browserStub();
  const first = loadGtagNow();
  const second = loadGtagNow();
  expect(scripts).toHaveLength(1);
  const script = scripts[0];
  if (!script) throw new Error("Missing Google script");
  expect(script.src).toBe("https://www.googletagmanager.com/gtag/js?id=AW-18483566972");
  expect(state.dataLayer?.[1]).toEqual(["config", "AW-18483566972"]);
  let ready = false;
  void first.then(() => { ready = true; });
  await Promise.resolve();
  expect(ready).toBe(false);
  script.onload?.call(script, new Event("load"));
  await Promise.all([first, second]);
  expect(ready).toBe(true);
});

test("tag failure releases continuation instead of hanging", async () => {
  const { scripts } = browserStub();
  const pending = loadGtagNow();
  const script = scripts[0];
  if (!script) throw new Error("Missing Google script");
  script.onerror?.call(script, new Event("error"));
  await pending;
});

test("an unresponsive tag releases continuation after the 2500 ms default limit", async () => {
  browserStub();
  const started = performance.now();
  await loadGtagNow();
  const elapsed = performance.now() - started;
  expect(elapsed).toBeGreaterThanOrEqual(2400);
  expect(elapsed).toBeLessThan(3000);
});

test("server rendering does not attempt to load the browser tag", async () => {
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(globalThis, "window");
  await loadGtagNow();
});