import { apiBase } from "./config.js";
import { setMascot } from "./mascot.js";
import { TysonVoice } from "./voice.js";

const $ = selector => document.querySelector(selector);
const app = $(".app");
const viewport = $("#viewport");
const composer = $(".composer");
const message = $("#message");
const send = $(".send-button");
const messages = $("#messages");
const status = $("#chat-status");
const confirmation = $(".confirm-dialog");
const voiceStatus = $("#voice-status");
const voiceEnd = $("#voice-end");
const voiceRetry = $("#voice-retry");
const transparency = $("#transparency");
const tabs = $(".tabs");
const tabLinks = [...tabs.querySelectorAll("a")];
const historyKey = "tyson.conversation.v1";

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Chat remains available without persistent storage. */ }
}

let conversation = read(historyKey, []);
if (!Array.isArray(conversation) || conversation.some(item =>
  !["user", "assistant"].includes(item?.role) || typeof item.text !== "string"
)) conversation = [];
let pending;
let voice;
let happyTimer;
let view = "chat";

function endpoint(path) {
  const isGitHubPages = location.hostname.endsWith(".github.io");
  return new URL("/api/" + path, isGitHubPages && apiBase ? apiBase : location.origin);
}

function renderMessages() {
  const turns = [...conversation];
  if (pending) turns.push({ role: "assistant", text: "Тайсон думает…", waiting: true });
  const items = turns.map(turn => {
    const item = document.createElement("li");
    item.classList.add("message", turn.role);
    if (turn.waiting) item.classList.add("waiting");
    const speaker = document.createElement("span");
    speaker.className = "visually-hidden";
    speaker.textContent = turn.role === "user" ? "Ты: " : "Тайсон: ";
    const text = document.createElement("p");
    text.textContent = turn.text;
    item.append(speaker, text);
    return item;
  });
  messages.replaceChildren(...items);
  if (turns.length && view === "chat") viewport.scrollTop = viewport.scrollHeight;
}

function sizeComposer() {
  message.style.height = "39px";
  message.style.height = Math.min(127, Math.max(39, message.scrollHeight)) + "px";
  send.disabled = Boolean(pending) || !message.value.trim();
}

function showStatus(text = "") {
  status.textContent = text;
  status.hidden = !text;
}

function promptContext(turns) {
  let start = turns.length - 1;
  let length = turns[start].text.length;
  while (start >= 2) {
    const user = turns[start - 2];
    const model = turns[start - 1];
    length += user.text.length + model.text.length;
    if (length > 26000 || model.text.length > 16000) break;
    start -= 2;
  }
  return turns.slice(start);
}

function showView(next) {
  if (next !== "voice") {
    voice?.stop();
    voice = undefined;
    setMascot(pending ? "thinking" : "idle");
  }
  view = next;
  app.dataset.view = next;
  for (const id of ["chat", "voice", "settings"]) $("#" + id).hidden = id !== next;
  $("#chat-controls").hidden = next !== "chat";
  voiceEnd.hidden = next !== "voice";
  for (const tab of tabLinks) {
    if (tab.hash === (next === "settings" ? "#settings" : "#chat")) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  viewport.scrollTop = next === "chat" && conversation.length ? viewport.scrollHeight : 0;
}

function showVoiceState(text, pose, error = false) {
  if (view !== "voice") return;
  voiceStatus.textContent = text;
  voiceStatus.toggleAttribute("data-error", error);
  voiceRetry.hidden = !error;
  setMascot(pose);
}

function launchVoice() {
  clearTimeout(happyTimer);
  if (view !== "voice") {
    showView("voice");
    $("#voice-title").setAttribute("tabindex", "-1");
    $("#voice-title").focus({ preventScroll: true });
  }
  voice?.stop();
  $("#voice-caption").textContent = "";
  voice = new TysonVoice({
    endpoint,
    update: showVoiceState,
    caption: text => { $("#voice-caption").textContent = text; }
  });
  voice.start();
}

for (const button of document.querySelectorAll("[data-voice]")) button.addEventListener("click", launchVoice);
voiceRetry.addEventListener("click", launchVoice);
voiceEnd.addEventListener("click", () => {
  if (location.hash === "#settings") location.hash = "chat";
  showView("chat");
  $(".voice-link").focus({ preventScroll: true });
});
window.addEventListener("pagehide", () => voice?.stop());
window.addEventListener("pageshow", event => {
  if (event.persisted && view === "voice") showVoiceState("Разговор завершён.", "idle", true);
});
window.addEventListener("hashchange", () => showView(location.hash === "#settings" ? "settings" : "chat"));
for (const link of tabLinks) {
  link.addEventListener("click", () => showView(link.hash === "#settings" ? "settings" : "chat"));
}

let tabDrag;
let suppressDragClick = false;
tabs.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || tabDrag) return;
  suppressDragClick = false;
  const active = event.target.closest(".tab[aria-current]");
  if (!active) return;

  const [chat, settings] = tabLinks.map(link => link.getBoundingClientRect());
  const transform = getComputedStyle(tabs, "::before").transform;
  const startOffset = new DOMMatrixReadOnly(transform === "none" ? undefined : transform).m41;
  tabDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startOffset,
    distance: settings.left - chat.left,
    dragging: false
  };
  active.setPointerCapture(event.pointerId);
});

function dragOffset(clientX) {
  return Math.max(0, Math.min(tabDrag.distance, tabDrag.startOffset + clientX - tabDrag.startX));
}

tabs.addEventListener("pointermove", event => {
  if (tabDrag?.pointerId !== event.pointerId) return;
  if (!tabDrag.dragging) {
    const horizontal = Math.abs(event.clientX - tabDrag.startX);
    if (horizontal < 6 || horizontal <= Math.abs(event.clientY - tabDrag.startY)) return;
    tabDrag.dragging = true;
    tabs.setAttribute("data-dragging", "");
  }
  tabs.style.setProperty("--tab-drag-offset", dragOffset(event.clientX) + "px");
});

function finishTabDrag(event) {
  if (tabDrag?.pointerId !== event.pointerId) return;
  const dragged = tabDrag.dragging;
  const destination = dragged && event.type === "pointerup"
    ? tabLinks[dragOffset(event.clientX) >= tabDrag.distance / 2 ? 1 : 0]
    : null;
  tabDrag = undefined;
  if (!dragged) return;

  suppressDragClick = true;
  tabs.removeAttribute("data-dragging");
  tabs.style.removeProperty("--tab-drag-offset");
  if (destination && !destination.hasAttribute("aria-current")) destination.click();
}

tabs.addEventListener("pointerup", finishTabDrag);
tabs.addEventListener("pointercancel", finishTabDrag);
tabs.addEventListener("lostpointercapture", finishTabDrag);
tabs.addEventListener("dragstart", event => event.preventDefault());
tabs.addEventListener("click", event => {
  if (!suppressDragClick || event.detail === 0) return;
  event.preventDefault();
  event.stopPropagation();
}, { capture: true });

composer.addEventListener("submit", async event => {
  event.preventDefault();
  const text = message.value.trim();
  if (!text || pending) return;

  const request = new AbortController();
  pending = request;
  const previous = conversation;
  conversation = [...conversation.slice(-18), { role: "user", text }];
  message.value = "";
  clearTimeout(happyTimer);
  showStatus();
  sizeComposer();
  renderMessages();
  setMascot("thinking");
  try {
    const response = await fetch(endpoint("chat"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(45000)]),
      body: JSON.stringify({ messages: promptContext(conversation) })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.text) throw new Error(result.error || "Тайсон пока недоступен.");
    if (pending !== request) return;
    conversation = [...conversation, { role: "assistant", text: result.text }];
    write(historyKey, conversation);
    if (view === "chat") {
      setMascot("happy");
      happyTimer = setTimeout(() => { if (view === "chat" && !pending) setMascot("idle"); }, 1250);
    }
  } catch (error) {
    if (pending !== request) return;
    conversation = previous;
    if (!message.value.trim()) message.value = text;
    showStatus(error.name === "TimeoutError" ? "Тайсон не успел ответить. Попробуй ещё раз." :
      error instanceof TypeError ? "Не удалось связаться с Тайсоном." : error.message);
    if (view === "chat") setMascot("idle");
  } finally {
    if (pending === request) {
      pending = undefined;
      renderMessages();
      sizeComposer();
    }
  }
});

message.addEventListener("input", sizeComposer);
message.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !matchMedia("(pointer: coarse)").matches) {
    event.preventDefault();
    if (!send.disabled) composer.requestSubmit();
  }
});

transparency.checked = read("tyson.solid-controls", false) === true;
document.documentElement.toggleAttribute("data-solid", transparency.checked);
transparency.addEventListener("change", () => {
  document.documentElement.toggleAttribute("data-solid", transparency.checked);
  write("tyson.solid-controls", transparency.checked);
});
$(".clear-chat").addEventListener("click", () => {
  confirmation.returnValue = "";
  confirmation.showModal();
});
confirmation.addEventListener("close", () => {
  if (confirmation.returnValue !== "confirm") return;
  pending?.abort();
  pending = undefined;
  conversation = [];
  write(historyKey, conversation);
  message.value = "";
  showStatus();
  sizeComposer();
  renderMessages();
});

if (window.visualViewport) {
  visualViewport.addEventListener("resize", () => {
    const keyboardOpen = visualViewport.scale === 1 && innerHeight - visualViewport.height > 100;
    if (keyboardOpen) app.style.setProperty("--app-height", visualViewport.height + "px");
    else app.style.removeProperty("--app-height");
  });
}

renderMessages();
sizeComposer();
showView(location.hash === "#settings" ? "settings" : "chat");
