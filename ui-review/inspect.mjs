#!/usr/bin/env node
/**
 * One-off CDP inspector for Phase 1 visual verification.
 * - viewport-only captures (no captureBeyondViewport artifacts)
 * - region clips for close inspection
 * - DOM / computed-style probes for the sidebar drawer + user block
 *
 * Run: node ui-review/inspect.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const API = "http://localhost:8000";
const APP = "http://localhost:3000";
const CDP = "http://127.0.0.1:9222";
const OUT = join(process.cwd(), "ui-review", process.env.SHOTS_OUT ?? "shots-p1");
mkdirSync(OUT, { recursive: true });

const login = await fetch(`${API}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "demo.view@taskflow.test", password: "Sup3rSecret!" }),
}).then((r) => r.json());
if (!login.access_token) throw new Error("login failed: " + JSON.stringify(login));
const authPayload = JSON.stringify({
  state: { user: login.user, accessToken: login.access_token, refreshToken: login.refresh_token },
  version: 1,
});
console.log("username from API:", JSON.stringify(login.user.username));

const version = await fetch(`${CDP}/json/version`).then((r) => r.json());
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let msgId = 0;
const pending = new Map();
const listeners = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id !== undefined && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else {
    for (const fn of listeners) fn(msg);
  }
};
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openTarget(vp) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (method, params) => send(method, params, sessionId);
  let inflight = 0;
  const onMsg = (msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === "Network.requestWillBeSent") inflight++;
    if (msg.method === "Network.loadingFinished" || msg.method === "Network.loadingFailed")
      inflight = Math.max(0, inflight - 1);
  };
  listeners.push(onMsg);
  await s("Page.enable");
  await s("Network.enable");
  await s("Emulation.setDeviceMetricsOverride",
    { width: vp.w, height: vp.h, deviceScaleFactor: 2, mobile: vp.mobile === true });
  await s("Page.addScriptToEvaluateOnNewDocument", {
    source:
      `try{localStorage.clear();localStorage.setItem("taskflow:auth",${JSON.stringify(authPayload)});}catch(e){}` +
      `try{const hide=()=>{const el=document.querySelector("nextjs-portal");if(el)el.style.setProperty("display","none","important");};` +
      `hide();new MutationObserver(hide).observe(document,{childList:true,subtree:true});}catch(e){}`,
  });
  return { targetId, sessionId, s, onMsg, bump: () => { inflight++; }, settle: async () => {
    let quietSince = Date.now();
    const t0 = Date.now();
    while (Date.now() - t0 < 60_000) {
      await sleep(300);
      if (inflight > 0) { quietSince = Date.now(); continue; }
      if (Date.now() - quietSince > 1200 && Date.now() - t0 > 3500) break;
    }
    await sleep(900);
  } };
}
const closeTarget = async (t) => {
  listeners.splice(listeners.indexOf(t.onMsg), 1);
  await send("Target.closeTarget", { targetId: t.targetId });
};
const evalJs = (t, expression) =>
  t.s("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
    .then((r) => r.result.value);
const shot = async (t, name, clip) => {
  const { data } = await t.s("Page.captureScreenshot",
    clip ? { format: "png", clip } : { format: "png" });
  writeFileSync(join(OUT, name), Buffer.from(data, "base64"));
  console.log("✓", name);
};
const nav = async (t, url) => {
  await t.s("Page.navigate", { url });
  await new Promise((resolve) => {
    const onLoad = (msg) => {
      if (msg.sessionId === t.sessionId && msg.method === "Page.loadEventFired") {
        listeners.splice(listeners.indexOf(onLoad), 1);
        resolve();
      }
    };
    listeners.push(onLoad);
    setTimeout(() => { listeners.splice(listeners.indexOf(onLoad), 1); resolve(); }, 30_000);
  });
  await t.settle();
};

const D = { w: 1440, h: 900 };
const M = { w: 390, h: 844, mobile: true };

// ------------------------------------------------------------- desktop -------
{
  const t = await openTarget(D);
  await nav(t, `${APP}/dashboard`);
  const facts = await evalJs(t, `(() => {
    const aside = document.querySelector("aside");
    const r = aside?.getBoundingClientRect();
    const cs = aside ? getComputedStyle(aside) : null;
    const block = aside?.querySelector("a[href='/profile']");
    return {
      userBlockText: block?.innerText,
      asideRect: r && { x: r.x, y: r.y, w: r.width, h: r.height },
      transform: cs?.transform,
      position: cs?.position,
      inert: aside?.hasAttribute("inert"),
      ariaHidden: aside?.getAttribute("aria-hidden"),
    };
  })()`);
  console.log("desktop facts:", JSON.stringify(facts, null, 2));
  await shot(t, "inspect-desktop-userblock.png", { x: 0, y: 800, width: 240, height: 100, scale: 2 });

  // focus-ring visibility: real Tab key events so :focus-visible applies
  const pressTab = async () => {
    await t.s("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await t.s("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await sleep(120);
  };
  for (let i = 0; i < 3; i++) await pressTab(); // skip link + 2 nav items
  await shot(t, "inspect-focus-sidebar.png", { x: 0, y: 60, width: 240, height: 300, scale: 2 });
  const focused1 = await evalJs(t, `document.activeElement?.textContent?.trim().slice(0, 30)`);
  for (let i = 0; i < 9; i++) await pressTab(); // through user block into topbar cluster
  await shot(t, "inspect-focus-topbar.png", { x: 1100, y: 0, width: 340, height: 56, scale: 2 });
  const focused2 = await evalJs(t, `document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName`);
  console.log("focused after 3 Tabs:", focused1, "| after 12 Tabs:", focused2);
  await closeTarget(t);
}

// -------------------------------------------------------------- mobile -------
{
  const t = await openTarget(M);
  await nav(t, `${APP}/dashboard`);
  await shot(t, "inspect-mobile-closed.png");
  const closed = await evalJs(t, `(() => {
    const aside = document.querySelector("aside");
    const r = aside?.getBoundingClientRect();
    return { rect: r && { x: r.x, y: r.y, w: r.width, h: r.height },
      transform: getComputedStyle(aside)?.transform,
      inert: aside?.hasAttribute("inert"),
      ariaHidden: aside?.getAttribute("aria-hidden") };
  })()`);
  console.log("mobile closed facts:", JSON.stringify(closed, null, 2));
  await evalJs(t, `document.querySelector('button[aria-label="Open navigation"]')?.click()`);
  await sleep(600);
  await shot(t, "inspect-mobile-open.png");
  const opened = await evalJs(t, `(() => {
    const aside = document.querySelector("aside");
    const r = aside?.getBoundingClientRect();
    return { rect: r && { x: r.x, y: r.y, w: r.width, h: r.height },
      transform: getComputedStyle(aside)?.transform,
      inert: aside?.hasAttribute("inert"),
      scrim: !!document.querySelector(".bg-scrim") };
  })()`);
  console.log("mobile open facts:", JSON.stringify(opened, null, 2));
  await closeTarget(t);
}

ws.close();
console.log("done");