import { afterEach, expect, test } from "bun:test";
import { loadGtagNow, reportSignupConversion } from "../src/components/DeferredGtag";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");

afterEach(() => {
  for (const [key, descriptor] of [
    ["window", originalWindow],
    ["document", originalDocument],
    ["localStorage", originalStorage],
  ] as const) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function browserStub() {
  const scripts: HTMLScriptElement[] = [];
  const state: { dataLayer?: unknown[] } = {};
  Object.defineProperty(globalThis, "window", { configurable: true, value: state });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => JSON.stringify({ choice: "granted", at: Date.now() }) } });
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
  await new Promise((r) => setTimeout(r, 0));
  expect(scripts).toHaveLength(1);
  const script = scripts[0];
  if (!script) throw new Error("Missing Google script");
  expect(script.src).toBe("https://www.googletagmanager.com/gtag/js?id=AW-18483566972");
  expect(state.dataLayer?.map((entry) => Array.from(entry as ArrayLike<unknown>))).toContainEqual(["config", "AW-18483566972"]);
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
  await new Promise((r) => setTimeout(r, 0));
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

test("analytics acceptance alone cannot load advertising or replay a blocked signup", async () => {
  const { scripts, state } = browserStub();
  let advertising = "denied";
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => JSON.stringify({ choice: key.endsWith("analytics") ? "granted" : advertising, at: Date.now() }) } });
  await loadGtagNow(10);
  await reportSignupConversion(10);
  expect(scripts).toHaveLength(0);
  advertising = "granted";
  await reportSignupConversion(10);
  expect(scripts).toHaveLength(0);
  expect(state.dataLayer).toBeUndefined();
});

test("withdrawal during tag loading blocks the signup event", async () => {
  const { scripts, state } = browserStub();
  let choice = "granted";
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => JSON.stringify({ choice, at: Date.now() }) } });
  const pending = reportSignupConversion(50);
  await new Promise((r) => setTimeout(r, 0));
  expect(scripts).toHaveLength(1);
  choice = "denied";
  scripts[0]?.onerror?.call(scripts[0], new Event("error"));
  await pending;
  const commands = state.dataLayer?.map((entry) => Array.from(entry as ArrayLike<unknown>)) ?? [];
  expect(commands.some((entry) => entry[0] === "event")).toBe(false);
});

test("accepted signup reports exactly once and both exits share the wait", async () => {
  const { scripts, state } = browserStub();
  const first = reportSignupConversion(50);
  const second = reportSignupConversion(50);
  expect(first).toBe(second);
  await new Promise((r) => setTimeout(r, 0));
  scripts[0]?.onerror?.call(scripts[0], new Event("error"));
  await Promise.all([first, second]);
  const commands = state.dataLayer?.map((entry) => Array.from(entry as ArrayLike<unknown>)) ?? [];
  const events = commands.filter((entry) => entry[0] === "event");
  expect(events).toHaveLength(1);
  expect(events[0]?.[1]).toBe("conversion");
  expect(events[0]?.[2]).toMatchObject({ send_to: "AW-18483566972/i-5SCKuWxZQdEPyy0-1E" });
});
