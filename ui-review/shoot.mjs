#!/usr/bin/env node
/**
 * Screenshot every TaskFlow page via the Chrome DevTools Protocol.
 * Zero dependencies: Node 22+ built-in fetch + WebSocket.
 *
 * Prereq: chromium running with remote debugging, e.g.
 *   chromium --headless=new --remote-debugging-port=9222 \
 *     --user-data-dir=$PWD/ui-review/.chrome-profile --no-sandbox \
 *     --disable-gpu --disable-dev-shm-usage --hide-scrollbars about:blank
 *
 * Run: node ui-review/shoot.mjs [nameFilter]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const API = "http://localhost:8000";
const APP = "http://localhost:3000";
const CDP = "http://127.0.0.1:9222";
const OUT = join(process.cwd(), "ui-review", process.env.SHOTS_OUT ?? "shots");
mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- auth ------
const login = await fetch(`${API}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "demo.view@taskflow.test", password: "Sup3rSecret!" }),
}).then((r) => r.json());
if (!login.access_token) throw new Error("login failed: " + JSON.stringify(login));

const projects = await fetch(`${API}/api/projects?page_size=100`, {
  headers: { Authorization: `Bearer ${login.access_token}` },
}).then((r) => r.json());
const pBoard = projects.items.find((p) => p.name === "Website Redesign 2027");
const boardTasks = await fetch(`${API}/api/projects/${pBoard.id}/tasks`, {
  headers: { Authorization: `Bearer ${login.access_token}` },
}).then((r) => r.json());
const taskDetail = boardTasks.items.find((t) => t.comment_count > 0);
const teams = await fetch(`${API}/api/teams`, {
  headers: { Authorization: `Bearer ${login.access_token}` },
}).then((r) => r.json());
const team = teams.items[0];

const authPayload = JSON.stringify({
  state: { user: login.user, accessToken: login.access_token, refreshToken: login.refresh_token },
  version: 1,
});

// ---------------------------------------------------------------- shots -----
const D = { w: 1440, h: 900 };
const M = { w: 390, h: 844 };
const shots = [
  // public pages (no auth needed, harmless with it)
  { name: "01-landing", url: `${APP}/` },
  { name: "02-login", url: `${APP}/login`, guest: true },
  { name: "03-register", url: `${APP}/register`, guest: true },
  { name: "04-forgot-password", url: `${APP}/forgot-password`, guest: true },
  // app pages
  { name: "05-dashboard", url: `${APP}/dashboard` },
  { name: "06-projects-grid", url: `${APP}/projects` },
  { name: "07-project-detail", url: `${APP}/projects/${pBoard.id}` },
  { name: "08-kanban-board", url: `${APP}/projects/${pBoard.id}/board` },
  { name: "09-task-detail", url: `${APP}/projects/${pBoard.id}/tasks/${taskDetail.id}` },
  { name: "10-teams", url: `${APP}/teams` },
  { name: "11-team-detail", url: `${APP}/teams/${team.id}` },
  { name: "12-notifications", url: `${APP}/notifications` },
  { name: "13-analytics", url: `${APP}/analytics` },
  { name: "14-profile", url: `${APP}/profile` },
  { name: "15-settings", url: `${APP}/settings` },
  { name: "16-search", url: `${APP}/search?q=design` },
  // dark theme samples
  { name: "17-dashboard-dark", url: `${APP}/dashboard`, theme: "dark" },
  { name: "18-board-dark", url: `${APP}/projects/${pBoard.id}/board`, theme: "dark" },
  // mobile samples
  { name: "19-dashboard-mobile", url: `${APP}/dashboard`, vp: M },
  { name: "20-board-mobile", url: `${APP}/projects/${pBoard.id}/board`, vp: M },
  { name: "21-projects-mobile", url: `${APP}/projects`, vp: M },
];

// ---------------------------------------------------------------- CDP -------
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
    setTimeout(() => pending.delete(id), 60_000).unref?.();
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Next.js dev-only indicator (<nextjs-portal>: idle "N" bubble + diagnostic
// badges like "1 Insight"). Dev chrome only — production builds never ship it —
// but it sits bottom-left over the sidebar and pollutes every capture.
// NOTE: observe `document`, not `document.documentElement` — at new-document
// time the <html> element does not exist yet and observe(null) would throw.
const HIDE_DEV_TOOLS =
  `try{const hide=()=>{const el=document.querySelector("nextjs-portal");` +
  `if(el)el.style.setProperty("display","none","important");};hide();` +
  `new MutationObserver(hide).observe(document,{childList:true,subtree:true});}catch(e){}`;

async function shoot({ name, url, theme, vp = D, guest }) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (method, params) => send(method, params, sessionId);

  // track in-flight requests to detect network quiet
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
    { width: vp.w, height: vp.h, deviceScaleFactor: 2, mobile: vp === M });

  // The persistent CDP profile keeps localStorage across targets: always clear
  // first so guest shots can't inherit a previous target's session.
  const initScripts = [`try{localStorage.clear();}catch(e){}`, HIDE_DEV_TOOLS];
  if (!guest) {
    initScripts.push(`try{localStorage.setItem("taskflow:auth",${JSON.stringify(authPayload)});}catch(e){}`);
  }
  if (theme) {
    initScripts.push(
      `try{localStorage.setItem("taskflow:settings",${JSON.stringify(JSON.stringify({ state: { theme }, version: 1 }))});}catch(e){}`,
    );
  }
  for (const source of initScripts) {
    await s("Page.addScriptToEvaluateOnNewDocument", { source });
  }

  const t0 = Date.now();
  await s("Page.navigate", { url });
  // wait for load event
  await new Promise((resolve) => {
    const onLoad = (msg) => {
      if (msg.sessionId === sessionId && msg.method === "Page.loadEventFired") {
        listeners.splice(listeners.indexOf(onLoad), 1);
        resolve();
      }
    };
    listeners.push(onLoad);
    setTimeout(() => { listeners.splice(listeners.indexOf(onLoad), 1); resolve(); }, 30_000);
  });
  // dev-mode routes compile on first hit: wait for network quiet + settle time
  let quietSince = Date.now();
  while (Date.now() - t0 < 90_000) {
    await sleep(400);
    if (inflight > 0) { quietSince = Date.now(); continue; }
    if (Date.now() - quietSince > 1500 && Date.now() - t0 > 4000) break;
  }
  await sleep(1200); // hydration + animations settle

  const { data } = await s("Page.captureScreenshot",
    { format: "png", captureBeyondViewport: true });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
  console.log(`✓ ${name}.png  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);

  listeners.splice(listeners.indexOf(onMsg), 1);
  await send("Target.closeTarget", { targetId });
}

const filter = process.argv[2];
for (const shot of shots) {
  if (filter && !shot.name.includes(filter)) continue;
  try {
    await shoot(shot);
  } catch (err) {
    console.error(`✗ ${shot.name}: ${err.message}`);
  }
}
ws.close();
console.log(`\nDone. Screenshots in ${OUT}`);