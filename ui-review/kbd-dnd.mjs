#!/usr/bin/env node
/**
 * Real-browser keyboard DnD probe (plan §6.4 / §9 acceptance).
 *
 * jsdom cannot run @hello-pangea/dnd's keyboard state machine (no layout), so
 * the unit test guards reachability + safety only. This probe drives the live
 * board through CDP with trusted key events: focus a To Do card, Space (lift),
 * ArrowRight (move to In Review… one column right), Space (drop), then reads
 * the task status back from the API to prove the move landed. It then reverses
 * the move so demo data stays tidy.
 *
 * Run: node ui-review/kbd-dnd.mjs
 */
const API = "http://localhost:8000";
const APP = "http://localhost:3000";
const CDP = "http://127.0.0.1:9222";

const login = await fetch(`${API}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "demo.view@taskflow.test", password: "Sup3rSecret!" }),
}).then((r) => r.json());
if (!login.access_token) throw new Error("login failed");
const auth = { Authorization: `Bearer ${login.access_token}` };

const projects = await fetch(`${API}/api/projects?page_size=100`, { headers: auth }).then((r) => r.json());
const project = projects.items.find((p) => p.name === "Website Redesign 2027");
const tasks = await fetch(`${API}/api/projects/${project.id}/tasks`, { headers: auth }).then((r) => r.json());
const todoTask = tasks.items.find((t) => t.status === "todo");
if (!todoTask) throw new Error("no todo task to move");
console.log(`subject: task ${todoTask.id} "${todoTask.title}" status=${todoTask.status}`);

const authPayload = JSON.stringify({
  state: { user: login.user, accessToken: login.access_token, refreshToken: login.refresh_token },
  version: 1,
});

const version = await fetch(`${CDP}/json/version`).then((r) => r.json());
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id !== undefined && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  }
};
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const s = (m, p) => send(m, p, sessionId);
await s("Page.enable");
await s("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await s("Page.addScriptToEvaluateOnNewDocument", {
  source: `try{localStorage.clear();localStorage.setItem("taskflow:auth",${JSON.stringify(authPayload)});}catch(e){}`,
});
await s("Page.navigate", { url: `${APP}/projects/${project.id}/board` });
await new Promise((r) => setTimeout(r, 5000));

const evalJs = async (expression) =>
  (await s("Runtime.evaluate", { expression, returnByValue: true })).result.value;

const key = async (init) => {
  await s("Input.dispatchKeyEvent", { type: "rawKeyDown", ...init });
  await s("Input.dispatchKeyEvent", { type: "keyUp", ...init });
  await sleep(250);
};
const SPACE = { key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 };
const RIGHT = { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 };
const LEFT = { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 };

// Focus the subject's drag handle inside its column.
const focused = await evalJs(`(() => {
  const handle = document.querySelector('[data-rfd-drag-handle-draggable-id="${todoTask.id}"]');
  if (!handle) return "no-handle";
  handle.focus();
  return document.activeElement === handle ? "ok" : "focus-failed";
})()`);
console.log("focus:", focused);
if (focused !== "ok") throw new Error("could not focus drag handle");

await key(SPACE); // lift
await sleep(300);
await key(RIGHT); // one column right
await sleep(300);
await key(SPACE); // drop
await sleep(3000); // mutation + refetch

const after = await fetch(`${API}/api/projects/${project.id}/tasks`, { headers: auth }).then((r) => r.json());
const moved = after.items.find((t) => t.id === todoTask.id);
console.log(`after Space→Right→Space: status=${moved.status}`);
const forwardOk = moved.status === "in_progress";

// Reverse the move so demo data stays tidy.
const focusedBack = await evalJs(`(() => {
  const handle = document.querySelector('[data-rfd-drag-handle-draggable-id="${todoTask.id}"]');
  if (!handle) return "no-handle";
  handle.focus();
  return document.activeElement === handle ? "ok" : "focus-failed";
})()`);
console.log("focus-back:", focusedBack);
if (focusedBack === "ok") {
  await key(SPACE);
  await sleep(300);
  await key(LEFT);
  await sleep(300);
  await key(SPACE);
  await sleep(3000);
}
const restored = await fetch(`${API}/api/projects/${project.id}/tasks`, { headers: auth }).then((r) => r.json());
const back = restored.items.find((t) => t.id === todoTask.id);
console.log(`after reverse move: status=${back.status}`);

console.log("cond:", { forwardOk, backStatus: back && back.status, movedStatus: moved && moved.status });
console.log(forwardOk && back.status === "todo" ? "KEYBOARD-DND: PASS" : "KEYBOARD-DND: FAIL");
await send("Target.closeTarget", { targetId });
ws.close();
process.exit(forwardOk && back.status === "todo" ? 0 : 1);