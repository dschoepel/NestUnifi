"use strict";
const el = id => document.getElementById(id);
const make = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
// The page's words in English and Dutch. English is the default and stands in for a word Dutch lacks.
const languages = {en: "English", nl: "Nederlands"};
const words = {en: {}, nl: {}};
let lang = "en";
function chosenLanguage() {
  let stored = null;
  try { stored = localStorage.getItem("nestunifi-language"); } catch {}
  if (stored in languages) return stored;
  return /^nl\b/i.test(navigator.language || "") ? "nl" : "en";
}
// The text for a key, with {name} placeholders filled from params. A params.count picks the key's ".one" or
// ".other" form when the key has those instead of a text of its own.
function t(key, params = {}) {
  let text;
  for (const code of [lang, "en"]) {
    const table = words[code];
    if ("count" in params && !(key in table)) {
      const form = new Intl.PluralRules(code === "en" ? "en-US" : "nl-NL").select(params.count);
      text = table[key + "." + form] ?? table[key + ".other"];
    } else text = table[key];
    if (text !== undefined) break;
  }
  if (text === undefined) {
    console.warn("NestUnifi: no text for " + key);
    return key;
  }
  return text.replace(/\{(\w+)\}/g, (whole, name) => name in params ? String(params[name]) : whole);
}
const known = key => key in words.en || key in words[lang];
// Elements in index.html name their words with data-i18n, data-i18n-title and data-i18n-aria-label.
// Without a word the element keeps the English text it has in the HTML.
function translatePage() {
  document.documentElement.lang = lang;
  for (const node of document.querySelectorAll("[data-i18n]")) if (known(node.dataset.i18n)) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll("[data-i18n-title]")) if (known(node.dataset.i18nTitle)) node.title = t(node.dataset.i18nTitle);
  for (const node of document.querySelectorAll("[data-i18n-aria-label]")) if (known(node.dataset.i18nAriaLabel)) node.setAttribute("aria-label", t(node.dataset.i18nAriaLabel));
}
async function loadWords() {
  lang = chosenLanguage();
  await Promise.all(Object.keys(languages).map(async code => {
    try {
      const r = await fetch("/locales/" + code + ".json");
      if (r.ok) words[code] = await r.json();
    } catch {}
  }));
  translatePage();
}
// A text with nodes such as links in it: its {name} placeholders are filled with the given nodes.
function rich(key, nodes) {
  return t(key).split(/\{(\w+)\}/).map((piece, i) => i % 2 ? nodes[piece] ?? "{" + piece + "}" : piece);
}
function message(id, value = "", error = false) {
  const node = el(id);
  node.textContent = value;
  node.classList.toggle("error", error);
}
async function api(action, data = {}) {
  const r = await fetch("/api/" + action, {method: "POST", headers: {"Content-Type": "application/json", "X-NestUnifi": "1"}, body: JSON.stringify(data)});
  const json = await r.json().catch(() => ({}));
  // The session ended, for example because the password was reset. Ask for the password again.
  if (r.status === 401) showAccess(await api("access").catch(() => undefined));
  if (!r.ok) throw new Error(serverError(json));
  return json;
}
// The server's message in the chosen language when it gave a known code (see errors.py), else as it came.
function serverError({error, code, params = {}}) {
  if (!error) return t("error.unreachable");
  if (!code || !known("error." + code)) return error;
  const filled = {...params};
  if (filled.step) filled.step = t("googleStep." + filled.step);
  return t("error." + code, filled);
}
function button(title, fn) {
  const b = make("button", title, "text-btn");
  b.type = "button";
  b.addEventListener("click", fn);
  return b;
}
// Each kind of device: the key of its name, the key of its filter label, and its icon.
const kinds = {
  CAMERA: ["kind.camera", "kind.cameras", "video-camera"],
  DOORBELL: ["kind.doorbell", "kind.doorbells", "bell"],
  DISPLAY: ["kind.display", "kind.displays", "monitor"],
  MIX: ["kind.mix", "kind.mixes", "squares-four"]
};
function icon(name) {
  const img = make("img");
  img.src = "/assets/" + name + ".svg";
  img.alt = "";
  return img;
}
let devices = [], filter = "", stills = 0;
// The time of a camera's latest motion, short when it was today.
function when(stamp) {
  const at = new Date(stamp);
  const [locale, hour] = lang === "nl" ? ["nl-NL", "2-digit"] : ["en-US", "numeric"];
  return at.toDateString() === new Date().toDateString()
    ? at.toLocaleTimeString(locale, {hour, minute: "2-digit"})
    : at.toLocaleString(locale, {day: "numeric", month: "short", hour, minute: "2-digit"});
}
// Where a camera's video is on its way from Nest through NestUnifi to Protect. Each side is "ok", "broken" where the
// fault is, or "waiting" where nothing can pass. The text says it in words, and fault whether it needs a look.
function journey(cam, state) {
  const seen = cam.recorder || {}, {motion} = cam;
  const at = (nest, protect, text, fault = false) => ({nest, protect, text, fault});
  if (cam.paused) return at("waiting", "waiting", t("card.isPaused"));
  if (!cam.live && state.system.starting) return at("waiting", "waiting", t("card.waitNest"));
  if (!state.bridge) return at("broken", "waiting", t("card.bridgeStopped"), true);
  if (cam.live === null) return at("waiting", "waiting", t("card.unknown"));
  if (!cam.live) return at("broken", "waiting", cam.parts ? t("card.noParts") : t("card.noNest"), true);
  if (!seen.since && state.system.starting) return at("ok", "waiting", t("card.waitProtect"));
  if (!cam.online) return at("ok", "broken", t("card.offNetwork"), true);
  if (!seen.since) return at("ok", "broken", seen.last ? t("card.protectLeft", {time: when(seen.last * 1000)}) : t("card.protectMissing"), true);
  return at("ok", "ok", !motion ? "" : motion.active ? t("card.motionNow") : !motion.listeners && !state.system.starting ? t("card.protectNoMotion")
    : motion.last ? t("card.motionAt", {time: when(motion.last)}) : t("card.motionNone"));
}
// Drawing a list again replaces its buttons. This gives the focus back to the button that had it.
function focusKept(box) {
  const key = box.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
  return () => { if (key) [...box.querySelectorAll("button")].find(btn => btn.dataset.key === key)?.focus(); };
}
function signalLine({nest, protect}) {
  const line = make("div", undefined, "line"), said = {ok: t("card.lineOk"), broken: t("card.lineBroken"), waiting: t("card.lineWaiting")};
  line.setAttribute("role", "img");
  line.setAttribute("aria-label", t("card.line", {nest: said[nest], protect: said[protect]}));
  line.append(make("span", "Nest"), make("i", undefined, nest), make("span", "NestUnifi"), make("i", undefined, protect), make("span", "Protect"));
  return line;
}
function cardButton(cam, role, title, symbol, fn) {
  const btn = button("", fn);
  btn.title = title;
  btn.setAttribute("aria-label", title);
  btn.className = "icon-button";
  btn.dataset.key = cam.id + " " + role;
  btn.append(icon(symbol));
  return btn;
}
// The latest image of each camera that has loaded, by its address. NestUnifi makes a new one when it is asked for, which
// takes a few seconds. Until then an image of the last minute is shown.
const pictures = new Map();
function renewStill(still, moment) {
  const {source} = still.dataset, next = new Image();
  next.onload = () => { still.src = next.src; };
  next.src = source + "?" + moment;
}
// The camera's latest image, which also opens the live view. Its text shows as long as there is no image.
// A mix shows the images of its cameras, in the places they have in its picture.
function picture(cam, opens = true) {
  const frame = make("div", undefined, "still");
  const parts = cam.parts ? cam.parts.map(name => devices.find(c => c.name === name)) : [cam];
  const label = make("p", cam.paused ? t("card.paused") : t("card.noPicture"));
  frame.append(label);
  if (!cam.live) return frame;
  if (opens) {
    frame.classList.add("open");
    frame.onclick = () => watch(cam);
  }
  const tiles = make("div", undefined, parts.length > 1 ? "tiles" : undefined);
  for (const part of parts) {
    const still = make("img");
    still.alt = "";
    still.loading = "lazy";
    still.style.visibility = "hidden";
    tiles.append(still);
    if (!part || !part.still || !part.live) continue;
    const source = still.dataset.source = part.still, newest = source + "?" + stills, kept = pictures.get(source);
    label.textContent = t("card.loadingPicture");
    const loaded = () => {
      still.style.visibility = "";
      label.hidden = true;
      pictures.set(source, {image: still, src: still.src, at: Date.now()});  // Holding on to the image keeps it in memory.
    };
    still.onload = loaded;
    still.onerror = () => {
      still.style.visibility = "hidden";
      label.textContent = t("card.noPicture");
      label.hidden = false;
    };
    const recent = kept && Date.now() - kept.at < 60000;
    still.src = recent ? kept.src : newest;
    if (still.complete && still.naturalWidth) loaded();  // Already in memory: no moment of "loading".
    if (recent && !kept.src.endsWith(newest)) renewStill(still, stills);
  }
  frame.append(tiles);
  return frame;
}
function renderDevices() {
  const list = el("devices"), withStills = devices.some(c => c.still);
  const refocus = focusKept(list);
  list.replaceChildren();
  for (const cam of devices.filter(c => !filter || c.kind === filter)) {
    const card = make("article", undefined, "device"), way = journey(cam, lastState);
    const head = make("div", undefined, "device-head"), title = make("div"), actions = make("div", undefined, "toolbar");
    title.append(make("h2", cam.name), make("p", [cam.parts ? cam.parts.join(" + ") : cam.model || t((kinds[cam.kind] || kinds.CAMERA)[0]), cam.ip].filter(Boolean).join(" · ")));
    if (!cam.paused) {
      const main = cam.live || cam.parts ? button(t("card.watch"), () => watch(cam)) : button(t("action.test"), () => test(cam));
      main.className = "primary";
      main.dataset.key = cam.id + " main";
      if (cam.live || cam.parts) {
        main.setAttribute("aria-label", t("card.watchLabel", {name: cam.name}));
        main.prepend(icon("play"));
      }
      actions.append(main);
    }
    if (cam.live && !cam.paused) actions.append(cardButton(cam, "cast", t("card.castTo", {name: cam.name}), "screencast", () => castTo(cam)));
    actions.append(cardButton(cam, "settings", t("card.settingsFor", {name: cam.name}), "gear-six", () => settings(cam)));
    head.append(title, actions);
    if (withStills) card.append(picture(cam));
    card.append(head, signalLine(way));
    if (way.text) card.append(make("p", way.text, way.fault ? "note fault" : "note"));
    list.append(card);
  }
  list.classList.toggle("single", list.children.length === 1);
  for (const btn of el("filters").children) btn.setAttribute("aria-pressed", String(btn.value === filter));
  refocus();
}
// What Google's answer about the stored link means, and which setup step repairs it: the keys of the title, the message
// and the repair button, and the step.
const linkProblems = {
  none: ["system.googleNone", "problem.unlinked", "health.relink", 3],
  revoked: ["problem.revoked", "health.revoked", "health.relink", 3],
  client: ["problem.client", "health.client", "health.updateClient", 0],
  unreachable: ["problem.unchecked", "health.unreachable", null, null]
};
// What the bridge reports about Google's event subscription. Connecting Google Cloud again repairs each of them.
const eventProblems = {
  denied: ["problem.events", "health.eventsDenied", "health.reconnect", 1],
  missing: ["problem.events", "health.eventsMissing", "health.reconnect", 1],
  key: ["problem.events", "health.eventsKey", "health.reconnect", 1]
};
// Without a link no camera gets video, whatever else is wrong.
const linkBroken = ({google}) => !google || google === "revoked" || google === "client";
// What most needs attention at Google: a broken link first, then one that is about to end, then missing events.
function attention({google, link_expires, events}) {
  const problem = linkProblems[google || "none"] || (link_expires * 1000 > Date.now()
    ? ["problem.expires", "health.expires", "health.toStep1", 0] : eventProblems[events]);
  if (!problem) return undefined;
  const [title, text, fix, step] = problem;
  return {title: t(title), text: t(text, {date: when(link_expires * 1000)}), fix: fix ? t(fix) : "", step};
}
// The cameras that need a look, each with where its video stops. A combined view only counts by itself: not when it
// waits for a camera that is already in the list.
function faulty(state) {
  const all = state.cameras.map(cam => [cam, journey(cam, state)]).filter(([, way]) => way.fault), names = all.map(([cam]) => cam.name);
  return all.filter(([cam, way]) => way.nest !== "broken" || !cam.parts?.some(name => names.includes(name)));
}
const bridgeDown = (state, faults) => !state.bridge && !linkBroken(state) && faults.some(([, way]) => way.nest === "broken");
// Protect let go of everything at once, which is one problem and not one per camera.
function noneConnected(state, faults) {
  const active = state.cameras.filter(cam => !cam.paused);
  return active.length > 1 && active.length === faults.length && faults.every(([cam, way]) => cam.online && way.protect === "broken");
}
// Everything that needs a look now or keeps coming back, the worst first: a title, what to do, and a button for it.
function problems(state) {
  const found = [], link = attention(state), faults = faulty(state), {system, cameras} = state;
  const add = (title, text, action) => found.push({title, text, action});
  const repair = () => add(link.title, link.text, link.fix && [link.fix, () => openSetup(link.step), true]);
  if (!cameras.length) return found;
  const nestDown = linkBroken(state) || bridgeDown(state, faults);
  if (linkBroken(state)) repair();
  else if (bridgeDown(state, faults)) add(t("overview.bridgeStopped"), t("problem.bridge"));
  if (noneConnected(state, faults)) add(t("problem.noneConnected"), t("problem.noneConnectedHint"));
  else for (const [cam, way] of faults) {
    const {name} = cam;
    if (way.nest === "broken") {
      if (nestDown) continue;
      if (cam.parts) add(t("problem.noParts", {name}), t("problem.noPartsHint"));
      else add(t("problem.noNest", {name}), t("problem.noNestHint"), [t("action.test"), () => test(cam), true]);
    } else if (!cam.online) add(t("problem.offNetwork", {name}), t("problem.offNetworkHint"));
    else if (cam.recorder?.last) add(t("problem.left", {name}), t("problem.leftHint", {time: when(cam.recorder.last * 1000)}));
    else add(t("problem.missing", {name}), t("problem.missingHint", {username: cam.username}));
  }
  if (system.repeated) add(t("overview.repeats"), t("problem.repeatsHint"), [t("problem.notify"), showNotify]);
  else for (const cam of cameras) if (cam.recorder?.repeated && !cam.paused) add(t("problem.repeatsOne", {name: cam.name}), t("problem.repeatsOneHint"));
  if (link && !linkBroken(state)) repair();
  return found;
}
let repairStep = null, lastState = null;
// What to say while nothing is wrong but not everything runs either: a title and what is below it.
function resting(state) {
  const active = state.cameras.filter(cam => !cam.paused);
  if (!state.cameras.length) return [t("overview.none"), t("overview.noneHint")];
  if (!active.length) return [t("overview.allPaused"), t("overview.allPausedHint")];
  if (active.every(cam => journey(cam, state).protect === "ok")) return undefined;
  return state.system.starting ? [t("overview.starting"), t("overview.startingHint")] : [t("overview.unknown"), t("overview.unknownHint")];
}
// The title of the cameras page: that everything works, or what needs attention first. Gives the title, what is below
// it, and whether Health tells more.
function headline(state) {
  const {cameras, system} = state, active = cameras.filter(cam => !cam.paused), link = attention(state);
  const faults = faulty(state), quiet = resting(state), paused = cameras.length - active.length;
  if (!active.length) return [quiet[0], [quiet[1]]];
  if (linkBroken(state)) return [link.title, []];
  if (bridgeDown(state, faults)) return [t("overview.bridgeStopped"), [t("overview.bridgeHint")], true];
  if (noneConnected(state, faults)) return [t("problem.noneConnected"), [t("problem.noneConnectedHint")], true];
  const also = system.repeated ? t("overview.repeatsToo") : "";
  if (faults.length === 1) return [t("overview.oneFault", {name: faults[0][0].name}), [faults[0][1].text, also], true];
  if (faults.length) {
    const names = new Intl.ListFormat(lang === "nl" ? "nl-NL" : "en-US").format(faults.map(([cam]) => cam.name));
    return [t("overview.faults", {count: faults.length}), [names + ".", also], true];
  }
  if (system.repeated) return [t("overview.repeats"), [t("overview.repeatsHint")], true];
  const dropped = active.find(cam => cam.recorder?.repeated);
  if (dropped) return [t("problem.repeatsOne", {name: dropped.name}), [t("overview.repeatsHint")], true];
  if (link) return [link.title, []];
  const rest = paused ? t("overview.paused", {count: paused}) : "";
  if (quiet) return [quiet[0], [quiet[1], rest]];
  return [active.length === 2 ? t("overview.liveBoth") : t("overview.live", {count: active.length}), [t("overview.liveHint"), rest]];
}
// Changes a text only when it differs, so a screen reader announces only news.
function say(node, text) {
  if (node.textContent !== text) node.textContent = text;
}
// Keeps the newest state, and shows in the menu how many things need a look.
function take(state) {
  lastState = state;
  devices = state.cameras;
  const count = problems(state).length;
  el("healthCount").hidden = !count;
  el("healthCount").textContent = count;
  if (count) el("menuHealth").setAttribute("aria-label", t("nav.healthCount", {count}));
  else el("menuHealth").removeAttribute("aria-label");
  for (const id of ["update", "systemUpdate"]) {
    el(id).hidden = !state.update;
    say(el(id), state.update ? t("update.available", {version: state.update}) : "");
  }
}
function render(state) {
  take(state);
  const problem = attention(state);
  el("health").hidden = !problem;
  if (problem) {
    say(el("healthText"), problem.text);
    el("healthFix").textContent = problem.fix;
    repairStep = problem.step;
    el("healthFix").hidden = repairStep === null;
  }
  const [title, below, more] = headline(state);
  say(el("headline"), title);
  say(el("overviewText"), below.filter(Boolean).join(" "));
  el("overviewMore").hidden = !more;
  if (!devices.some(c => c.kind === filter)) filter = "";
  // Choosing a kind of device only makes sense with more than one of them.
  const filters = el("filters"), present = Object.keys(kinds).filter(kind => devices.some(c => c.kind === kind));
  filters.hidden = present.length < 2;
  if (filters.hidden) filter = "";
  filters.replaceChildren(...["", ...present].map(value => {
    const btn = button(value ? t(kinds[value][1]) : t("filter.all"), () => { filter = value; renderDevices(); });
    btn.value = value;
    btn.append(make("span", String(devices.filter(c => !value || c.kind === value).length)));
    return btn;
  }));
  renderDevices();
}
const inSight = () => !document.hidden && el("access").hidden && !el("modal").open;
// The stills follow the cameras while they are in sight. A camera makes a new one at most every ten seconds.
setInterval(() => {
  if (!inSight()) return;
  const moment = stills = Date.now();  // One for all, so a camera that is also in a mix is fetched once.
  for (const still of document.querySelectorAll("main > section:not([hidden]) .still img[data-source]")) {
    renewStill(still, moment);
  }
}, 15000);
// So does what the page says about them, on every page, because the menu counts the problems. What is in sight is drawn
// again only when something in it changed.
let unreachable = false;
async function follow() {
  if (!inSight() || !lastState || el("refresh").disabled || el("systemRefresh").disabled) return;
  const notice = el("system").hidden ? "notice" : "systemNotice", turn = visit, epoch = modalEpoch, before = lastState;
  const current = () => turn === visit && epoch === modalEpoch && before === lastState && inSight();
  try {
    const state = await api("list");
    if (!current()) return;
    if (unreachable) message(notice);
    unreachable = false;
    const shown = ({system: {load, ...system}, ...rest}) => JSON.stringify([system, rest]);
    const same = shown(state) === shown(lastState);
    if (same) say(el("systemParts").querySelector("#load") || make("p"), loadText(state.system.load));
    else if (!el("overview").hidden) render(state);
    else if (!el("system").hidden) renderSystem(state);
    else take(state);
  } catch (e) {
    if (!current()) return;
    unreachable = true;
    message(notice, e.message, true);
  }
}
setInterval(follow, 30000);
document.addEventListener("visibilitychange", follow);
async function refresh() {
  el("refresh").disabled = true;
  try {
    const state = await api("list");
    stills = Date.now();  // A new number makes the browser fetch every still again.
    render(state);
  } finally { el("refresh").disabled = false; }
}
let submitAction;
let modalEpoch = 0;
let player = null, video = null, startupTimer;
function stopPlayback() {
  clearTimeout(startupTimer);
  if (player) { player.destroy(); player = null; }
  if (video) {
    video.onplaying = video.onerror = video.onwaiting = null;
    video.pause(); video.removeAttribute("src"); video.load(); video = null;
  }
}
function modal(title) {
  modalEpoch++;
  stopPlayback();
  el("modal").className = "";
  el("cancel").hidden = false;
  el("modalTitle").textContent = title;
  el("fields").replaceChildren();
  message("modalMessage");
  submitAction = null;
  el("submit").hidden = true;
  el("submit").classList.remove("danger");
  el("submit").disabled = el("close").disabled = el("cancel").disabled = false;
  if (!el("modal").open) el("modal").showModal();
  return modalEpoch;
}
function inputName(value, hint = "") {
  const label = make("label", t("field.onvifName"));
  label.htmlFor = "cameraName";
  const input = make("input");
  input.id = "cameraName";
  input.maxLength = 48;
  input.required = true;
  input.value = value;
  // The same rule as the server's, told at the field itself.
  input.oninput = () => input.setCustomValidity(/^(?=.*[\p{L}\p{N}])[\p{L}\p{N} '()._-]+$/u.test(input.value.trim()) ? "" : t("field.nameRule"));
  el("fields").append(label, input);
  if (hint) el("fields").append(make("p", hint, "hint"));
  return input;
}
function onSubmit(title, fn) {
  el("submit").textContent = title;
  el("submit").hidden = false;
  submitAction = fn;
}
// Showing what the viewer shows on a cast device: a TV with Google TV, a Chromecast or a Nest Hub.
function castRow(cam) {
  const row = make("div", undefined, "cast"), note = make("p", undefined, "message"), choice = make("select");
  note.setAttribute("role", "status");
  choice.setAttribute("aria-label", t("cast.device"));
  const say = (text, error = false) => { note.textContent = text; note.classList.toggle("error", error); };
  const act = (text, done, fn) => async () => {
    const buttons = row.querySelectorAll("button");
    buttons.forEach(b => b.disabled = true);
    say(text);
    try { await fn(); say(done()); } catch (e) { say(e.message, true); }
    buttons.forEach(b => b.disabled = false);
  };
  const chosen = () => choice.selectedOptions[0].textContent;
  const start = button(t("cast.start"), act(t("cast.starting"), () => t("cast.showing", {device: chosen()}),
    () => api("cast", {...(cam.trial ? {ids: cam.trial} : {id: cam.id}), address: choice.value, language: lang})));
  const stop = button(t("cast.stop"), act(t("cast.stopping"), () => t("cast.stopped", {device: chosen()}), () => api("caststop", {address: choice.value})));
  const search = button(t("cast.search"), act(t("cast.searching"), () => choice.options.length ? "" : t("cast.none"), async () => {
    const {devices: found} = await api("castlist");
    choice.replaceChildren(...found.map(device => {
      const option = make("option", device.name);
      option.value = device.address;
      return option;
    }));
    if (found.length) row.replaceChildren(choice, start, stop, note);
  }));
  for (const b of [search, start, stop]) b.className = "quiet";
  row.append(search, note);
  return row;
}
function castTo(cam) {
  modal(t("cast.title", {name: cam.name}));
  const row = castRow(cam);
  el("fields").append(row);
  row.querySelector("button").click();  // Look for the devices right away.
}
async function watch(cam, reconnect = true) {
  const epoch = modal(cam.name);
  el("modal").classList.add("viewer");
  el("cancel").hidden = true;
  const media = make("video");
  video = media;
  media.controls = media.autoplay = media.playsInline = true;
  // A mix is watched for its sound too. A single camera starts silent, with its sound one click away.
  const sound = cam.trial || cam.parts?.length > 1;
  media.muted = !sound;
  media.setAttribute("aria-label", t("card.watchLabel", {name: cam.name}));
  const retry = button(t("watch.retry"), () => watch(cam));
  retry.className = "quiet retry";
  retry.hidden = true;
  const foot = make("div", undefined, "viewer-foot");
  if (!cam.trial) foot.append(signalLine(journey(cam, lastState)), castRow(cam));
  el("fields").append(media, retry, foot);
  function failed(text) {
    if (epoch !== modalEpoch || video !== media) return;
    stopPlayback();
    media.hidden = true;
    retry.hidden = false;
    message("modalMessage", text || (sound ? t("watch.mixStopped") : t("watch.noVideo", {name: cam.name})), true);
  }
  function interrupted() {
    if (epoch !== modalEpoch || video !== media) return;
    if (!reconnect) {
      failed(t("watch.interrupted"));
      return;
    }
    stopPlayback();
    message("modalMessage", t("watch.reconnecting"));
    startupTimer = setTimeout(() => {
      if (epoch === modalEpoch && el("modal").open) watch(cam, false);
    }, 1200);
  }
  media.onplaying = () => {
    clearTimeout(startupTimer);
    message("modalMessage", t("watch.playing", {width: media.videoWidth, height: media.videoHeight}));
  };
  media.onwaiting = () => {
    message("modalMessage", t("watch.waiting"));
    clearTimeout(startupTimer);
    startupTimer = setTimeout(interrupted, 45000);
  };
  media.onerror = interrupted;
  message("modalMessage", sound ? t("watch.mixing") : t("watch.connecting", {name: cam.name}));
  startupTimer = setTimeout(interrupted, 60000);
  try {
    const {url, silent = []} = await (cam.trial ? api("mix", {ids: cam.trial}) : api("view", {id: cam.id}));
    if (epoch !== modalEpoch || video !== media) return;
    clearTimeout(startupTimer);
    startupTimer = setTimeout(interrupted, 45000);
    if (silent.length) foot.before(make("p", t("watch.silent", {names: silent.join(", ")})));
    if (cam.trial) foot.append(castRow(cam));  // There is nothing to cast before the mix runs.
    if (window.Hls && Hls.isSupported()) {
      player = new Hls({enableWorker: false, lowLatencyMode: false});
      player.on(Hls.Events.ERROR, (_, data) => {
        if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR && data.response?.code === 404) failed();
        else if (data.fatal) interrupted();
      });
      player.loadSource(url);
      player.attachMedia(media);
      // A browser may refuse to start a video with sound on its own. Then it starts silent, with the sound one click away.
      if (sound) media.play().catch(() => { media.muted = true; media.play().catch(() => {}); });
    } else if (media.canPlayType("application/vnd.apple.mpegurl")) {
      media.src = url;
    } else {
      failed(t("watch.unsupported"));
    }
  } catch (e) { failed(e.message); }
}
// How a camera is doing on the left, and what to do with it on the right.
function settings(cam) {
  const way = journey(cam, lastState), about = make("div"), actions = make("div"), facts = make("dl"), {motion} = cam;
  modal(cam.name);
  el("modal").className = "settings";
  el("cancel").hidden = true;
  const fact = (title, ...texts) => facts.append(make("dt", title), ...texts.flat().filter(Boolean).map(text => make("dd", text)));
  if (cam.parts) fact(t("kind.mix"), t("settings.mixParts", {names: cam.parts.join(", ")}));
  if (cam.paused) fact(t("card.paused"), cam.parts ? t("settings.mixPaused") : t("settings.paused"));
  else {
    if (way.nest !== "ok") fact("Nest", way.text);
    else if (!cam.parts) fact("Nest", nestTexts(cam, lastState));
    if (way.nest === "ok") fact("Protect", way.protect === "ok" ? protectTexts(cam, lastState) : way.text);
    if (cam.sound === "silent") fact(t("action.sound"), t("settings.soundSilent"));
    // Without Pub/Sub events the camera reports no motion at all.
    if (motion) fact(t("settings.motion"), motion.active ? t("settings.motionNow")
      : motion.last ? t("settings.motionLast", {time: when(motion.last)}) : t("settings.motionNone"));
  }
  if (cam.ip) fact(t("settings.address"), cam.ip);
  const health = button(t("settings.compare"), () => { shut(); showSystem(); });
  health.className = "link";
  if (cam.still || cam.parts && devices.some(c => c.still)) about.append(picture(cam));
  about.append(signalLine(way), facts, health);
  const group = (title, ...options) => {
    actions.append(make("h3", title));
    for (const [name, symbol, action, state] of options.filter(Boolean)) {
      const btn = button(t(name), () => action(cam));
      btn.className = action === removeCamera ? "action-option danger" : "action-option";
      btn.prepend(icon(symbol));
      if (state) btn.append(make("span", state, "state"));
      actions.append(btn);
    }
  };
  if (cam.paused) group(t("settings.back"), ["action.resume", "play", pause]);
  else group(t("settings.check"), ["action.test", "waveform", test], motion && ["action.motionTest", "broadcast", motionTest]);
  group(t("settings.change"), ["action.rename", "pencil-simple", rename], ["action.password", "key", rotate],
    !cam.paused && cam.sound && ["action.sound", "speaker-high", protectSound, cam.sound === "off" ? t("settings.off") : t("settings.on")]);
  group(cam.paused ? t("settings.forgo") : t("settings.takeOff"), !cam.paused && ["action.pause", "pause", pause, t("settings.kept")],
    ["action.remove", "x", removeCamera]);
  el("fields").append(about, actions);
}
function passwordFields(target = el("fields")) {
  const fields = [];
  for (const [id, title] of [["camPassword", "password.new"], ["confirmPassword", "password.repeat"]]) {
    const label = make("label", t(title)), field = make("input");
    field.type = "password";
    field.autocomplete = "new-password";
    field.id = label.htmlFor = id;
    field.required = true;
    field.minLength = 8;
    field.maxLength = 64;
    fields.push(field);
    target.append(label, field);
  }
  const allowed = /^[A-Za-z0-9!$()*+.;<=>\[\]^_{}@#&-]{8,64}$/;
  const validate = () => {
    fields[0].setCustomValidity(!fields[0].value || allowed.test(fields[0].value) ? "" : t("password.invalid"));
    fields[1].setCustomValidity(fields[0].value === fields[1].value ? "" : t("password.mismatch"));
  };
  fields.forEach(f => f.addEventListener("input", validate));
  target.append(make("p", t("password.rule"), "hint"));
  return fields[0];
}
function rotate(cam) {
  modal(t("action.password"));
  el("fields").append(make("strong", cam.name), make("p", t("password.username", {username: cam.username})),
    make("p", t("password.restartNote")));
  const field = passwordFields();
  field.focus();
  onSubmit(t("password.save"), () => api("password", {id: cam.id, password: field.value}));
}
function rename(cam) {
  modal(t("action.rename"));
  el("fields").append(make("p", t("rename.note")));
  const field = inputName(cam.name);
  field.select();
  onSubmit(t("common.save"), () => api("rename", {id: cam.id, name: field.value, previous: cam.name}));
}
function pause(cam) {
  modal(cam.paused ? t("pause.resumeTitle", {name: cam.name}) : t("pause.pauseTitle", {name: cam.name}));
  if (cam.parts) el("fields").append(make("p", cam.paused ? t("pause.mixResume") : t("pause.mixPause")));
  else el("fields").append(make("p", cam.paused ? t("pause.resume") : t("pause.pause")), make("p", t("pause.bridgeRestart")));
  onSubmit(cam.paused ? t("action.resume") : t("action.pause"), () => api("pause", {id: cam.id, paused: !cam.paused}));
}
// Sound for UniFi Protect, per camera. Protect only notices it when it adopts the camera, so that is told first.
function protectSound(cam) {
  const on = cam.sound !== "off";
  modal(t("action.sound"));
  el("fields").append(make("strong", cam.name), make("p", on ? t("sound.isOn") : t("sound.isOff")));
  if (!on) el("fields").append(make("p", t("sound.adopt")), make("p", t("sound.protect")));
  el("fields").append(make("p", t("sound.restart")));
  onSubmit(on ? t("sound.turnOff") : t("sound.turnOn"), () => api("sound", {id: cam.id, on: !on}));
}
function removeCamera(cam) {
  modal(t("remove.title", {name: cam.name}));
  if (cam.parts) el("fields").append(make("p", t("remove.mix")));
  else el("fields").append(make("p", t("remove.camera")), make("p", t("remove.readd")));
  el("submit").classList.add("danger");
  onSubmit(t("action.remove"), () => api("remove", {id: cam.id}));
}
async function test(cam) {
  const epoch = modal(t("action.test"));
  el("fields").append(make("strong", cam.name));
  message("modalMessage", t("test.fetching"));
  try {
    const info = await api("test", {id: cam.id});
    if (epoch !== modalEpoch) return;
    message("modalMessage", info.live ? t("test.live", {width: info.width, height: info.height, codec: info.codec.toUpperCase()}) : t("test.none"), !info.live);
    if (info.live && (info.width !== cam.width || info.height !== cam.height)) {
      el("fields").append(make("p", t("test.profileMismatch", {width: cam.width, height: cam.height})));
      onSubmit(t("test.apply"), () => api("profile", {id: cam.id}));
    }
  } catch (e) { if (epoch === modalEpoch) message("modalMessage", e.message, true); }
}
// Five seconds of motion of our own. It shows whether Protect hears this camera, apart from Google.
async function motionTest(cam) {
  const epoch = modal(t("motion.title"));
  el("fields").append(make("strong", cam.name), make("p", t("motion.explain")));
  message("modalMessage", t("motion.sending"));
  try {
    const {delivered} = await api("motiontest", {id: cam.id});
    if (epoch !== modalEpoch) return;
    message("modalMessage", delivered ? t("motion.delivered") : t("motion.notDelivered"), !delivered);
  } catch (e) { if (epoch === modalEpoch) message("modalMessage", e.message, true); }
}
async function find() {
  const epoch = modal(t("add.title"));
  message("modalMessage", t("add.fetching"));
  try {
    const {available, configured} = await api("discover", {language: lang});
    if (epoch !== modalEpoch) return;
    if (!available.length) {
      message("modalMessage", t("add.none", {count: configured}));
      return;
    }
    message("modalMessage");
    const label = make("label", t("add.available"));
    const select = make("select");
    label.htmlFor = select.id = "googleDevice";
    const types = {DISPLAY: "add.typeDisplay", DOORBELL: "kind.doorbell", CAMERA: "kind.camera"};
    for (const d of available) select.add(new Option(d.name + " · " + t(types[d.type]), d.id));
    el("fields").append(label, select);
    const field = inputName(available[0].name, t("field.nameHint"));
    const password = passwordFields();
    select.onchange = () => { field.value = available[select.selectedIndex].name; };
    el("fields").append(make("p", t("add.restartNote")));
    onSubmit(t("add.submit"), () => api("add", {id: select.value, name: field.value, password: password.value}));
  } catch (e) { if (epoch === modalEpoch) message("modalMessage", e.message, true); }
}
el("dialogForm").onsubmit = async e => {
  e.preventDefault();
  if (!submitAction || el("submit").disabled) return;
  el("submit").disabled = el("close").disabled = el("cancel").disabled = true;
  message("modalMessage", t("common.applying"));
  try {
    const result = await submitAction();
    shut();
    message("notice", result.already ? t("notice.already")
      : t(result.removed ? "notice.removed" : result.paused ? "notice.paused" : result.paused === false ? "notice.resumed" : "notice.saved",
        {name: result.name}));
    await refresh().catch(err => message("notice", err.message, true));
  } catch (err) { message("modalMessage", err.message, true); }
  finally { el("submit").disabled = el("close").disabled = el("cancel").disabled = false; }
};
// Closing stops the video and forgets what was typed right away. The browser tells of it only later, sometimes when the
// next dialog is already open.
function shut() {
  modalEpoch++;
  stopPlayback();
  el("fields").replaceChildren();
  submitAction = null;
  el("modal").close();
}
el("modal").oncancel = e => {
  e.preventDefault();
  if (!el("cancel").disabled) shut();
};
el("modal").onclose = () => { if (!el("modal").open && el("fields").firstChild) shut(); };
el("close").onclick = el("cancel").onclick = shut;
window.addEventListener("pagehide", stopPlayback);
el("find").onclick = find;
el("refresh").onclick = () => { message("notice"); refresh().catch(e => message("notice", e.message, true)); };

// Setup wizard. Each step is done when the server says so, so a reload or a second browser continues where it was.
const cloud = "https://console.cloud.google.com/";
const guide = {en: "", nl: ".nl"};  // The guide has the same steps, one file per language.
let setupState, openStep = null;
function link(text, href) {
  const a = make("a", text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function line(...parts) {
  const li = make("li");
  li.append(...parts);
  return li;
}
// A value to take elsewhere. Over plain http a browser may refuse to copy; then the value is selected.
function copyable(value, field = make("input")) {
  const row = make("div", undefined, "copy");
  const copy = button(t("copy.copy"), async () => {
    try { await navigator.clipboard.writeText(value); copy.textContent = t("copy.copied"); }
    catch { if (field.select) field.select(); else getSelection().selectAllChildren(field); }
  });
  if (field.select) {
    field.readOnly = true;
    field.value = value;
    field.setAttribute("aria-label", t("copy.label"));
  } else field.textContent = value;
  copy.className = "quiet";
  row.append(field, copy);
  return row;
}
function entry(id, title, type = "text") {
  const label = make("label", title), input = make("input");
  input.id = label.htmlFor = id;
  input.type = type;
  input.required = true;
  input.autocomplete = "off";
  input.spellcheck = false;
  return [label, input];
}
function submit(title) {
  const row = make("div", undefined, "actions"), go = make("button", title, "primary");
  row.append(go);
  return row;
}
async function act(form, text, fn) {
  const note = form.querySelector(".message"), controls = [...form.elements];
  controls.forEach(c => { c.disabled = true; });
  note.classList.remove("error");
  note.textContent = text;
  try {
    await fn(note);
    if (note.textContent === text) note.textContent = "";
  } catch (e) {
    note.textContent = e.message;
    note.classList.add("error");
  } finally { controls.forEach(c => { c.disabled = false; }); }
}
function advance(state) {
  setupState = state;
  openStep = null;
  renderSetup();
  el("steps").querySelector("[aria-expanded=true]")?.focus();  // The next step, or nothing when all are done.
}
function returned(text) {
  try {
    const query = new URL(text.trim()).searchParams;
    if (query.get("code")) return {code: query.get("code"), state: query.get("state") || undefined};
  } catch {}
  return {code: text.trim()};
}
function stepClient(s, form) {
  const [idLabel, id] = entry("clientId", "Client ID"), [secretLabel, secret] = entry("clientSecret", "Client secret", "password");
  id.value = s.client_id;
  const list = make("ol");
  // Google's own names for its pages (Branding, Audience, Clients) stay as Google shows them.
  list.append(
    line(...rich("client.step1", {link: link("Google Cloud", cloud + "projectcreate")})),
    line(...rich("client.step2", {link: link("Branding", cloud + "auth/branding")})),
    line(...rich("client.step3", {link: link("Audience", cloud + "auth/audience")})),
    line(...rich("client.step4", {link: link("Clients", cloud + "auth/clients")}), copyable(s.register)),
    line(t("client.step5")));
  form.onsubmit = e => {
    e.preventDefault();
    act(form, t("setup.saving"), async () => advance(await api("client", {client_id: id.value, client_secret: secret.value})));
  };
  return [make("p", t("client.checkProject")), list, idLabel, id, secretLabel, secret, submit(t("setup.saveNext"))];
}
function stepConsent(s, form, kind) {
  const first = kind === "cloud";
  const [label, address] = entry(kind + "Address", t("consent.addressLabel"));
  const begin = submit(first ? t("consent.connect") : t("consent.link")), paste = make("div"), open = link(t("consent.openGoogle"), "");
  open.className = "primary";
  address.required = false;
  paste.hidden = true;
  paste.append(open, make("p", t("consent.pasteNote")), label, address, submit(t("consent.next")));
  form.onsubmit = e => {
    e.preventDefault();
    if (paste.hidden) act(form, t("consent.opening"), async () => {
      const {url} = await api("consent", {kind});
      if (!s.manual) {
        location.assign(url);
        return new Promise(() => {});
      }
      open.href = url;
      begin.hidden = true;
      paste.hidden = false;
      address.required = true;
    });
    else act(form, first ? t("consent.settingUp") : t("consent.finishing"),
      async () => advance(await api("code", returned(address.value))));
  };
  return [make("p", first ? t("consent.cloudExplain") : t("consent.linkExplain")),
    make("p", t("consent.unverified")), begin, paste];
}
function stepProject(s, form) {
  const [label, project] = entry("accessProject", "Project ID");
  project.value = s.project;
  const list = make("ol");
  list.append(
    line(...rich("project.step1", {link: link("Device Access Console", "https://console.nest.google.com/device-access")})),
    line(t("project.step2"), copyable(s.client_id)),
    s.topic ? line(t("project.step3Events"), copyable(s.topic)) : line(t("project.step3")),
    line(t("project.step4")));
  form.onsubmit = e => {
    e.preventDefault();
    act(form, t("setup.saving"), async () => advance(await api("project", {project: project.value})));
  };
  return [list, label, project, submit(t("setup.saveNext"))];
}
function stepCameras(s, form) {
  const box = make("div"), rows = [];
  // Runs once the step is on the page. A failure from the previous attempt stays visible while the list loads.
  queueMicrotask(async () => {
    const status = form.querySelector(".message"), failure = status.textContent;
    if (!failure) status.textContent = t("add.fetching");
    try {
      await list();
      if (!failure) status.textContent = "";
    } catch (e) {
      status.textContent = e.message;
      status.classList.add("error");
    }
  });
  async function list() {
    const {available} = await api("discover", {language: lang});
    if (!available.length) throw new Error(s.cameras ? t("cameras.allAdded") : t("cameras.noneShared"));
    // Google gives unnamed devices the same label, and two cameras cannot share a name.
    const taken = new Set(devices.map(d => d.name.toLowerCase()));
    for (const device of available) {
      const row = make("div", undefined, "pick"), check = make("input"), name = make("input");
      let label = device.name;
      for (let n = 2; taken.has(label.toLowerCase()); n++) label = device.name + " " + n;
      taken.add(label.toLowerCase());
      check.type = "checkbox";
      check.checked = true;
      check.setAttribute("aria-label", t("cameras.addName", {name: device.name}));
      name.value = label;
      name.maxLength = 48;
      name.setAttribute("aria-label", t("cameras.nameFor", {name: device.name}));
      row.append(check, name);
      rows.push({id: device.id, check, name});
      box.append(row);
    }
    box.append(make("p", t("cameras.passwordNote")));
    const password = passwordFields(box);
    box.append(submit(t("add.submit")));
    form.onsubmit = e => {
      e.preventDefault();
      act(form, t("cameras.adding"), async note => {
        const chosen = rows.filter(r => r.check.checked);
        if (!chosen.length) throw new Error(t("cameras.pickOne"));
        try {
          for (const [i, r] of chosen.entries()) {
            note.textContent = t("cameras.progress", {name: r.name.value, index: i + 1, total: chosen.length});
            await api("add", {id: r.id, name: r.name.value, password: password.value});
          }
        } catch (e) {
          // Earlier cameras in this run are already added. Show what is left.
          setupState = await api("setup").catch(() => setupState);
          openStep = 4;
          return renderSetup([e.message, true]);
        }
        await showOverview();
        message("notice", t("cameras.added", {username: devices[0]?.username || "nestunifi"}));
      });
    };
  }
  return [make("p", t("cameras.wiredNote")), box];
}
// Each step: the key of its title, whether it is done, and what it shows.
const steps = [
  ["steps.client", s => s.client, stepClient],
  ["steps.cloud", s => s.cloud, (s, form) => stepConsent(s, form, "cloud")],
  ["steps.project", s => Boolean(s.project), stepProject],
  ["steps.link", s => s.linked, (s, form) => stepConsent(s, form, "link")],
  ["steps.cameras", s => s.cameras > 0, stepCameras]
];
// Until the cameras are there, the steps are a guide from top to bottom. After that the page holds the settings.
function renderSetup(note) {
  const s = setupState, current = steps.findIndex(([, done]) => !done(s)), open = openStep ?? current;
  const finished = Boolean(s.linked && s.cameras), count = steps.filter(([, done]) => done(s)).length;
  const refocus = focusKept(el("steps")), trouble = finished && lastState && attention(lastState);
  el("setupParts").classList.toggle("finished", finished);
  el("setupTitle").textContent = finished ? t("nav.setup") : t("setup.title");
  el("setupHint").textContent = finished ? trouble ? trouble.text : t("setup.finished")
    : count ? t("setup.progress", {done: count, total: steps.length}) : t("setup.description");
  el("linkIntro").hidden = !finished;
  el("linkHint").textContent = current === -1 ? t("setup.linkHint") : t("setup.progress", {done: count, total: steps.length});
  el("steps").replaceChildren();
  steps.forEach(([title, done, body], i) => {
    const item = make("li", undefined, "step"), head = button("", () => { openStep = open === i ? -2 : i; renderSetup(); });
    item.dataset.state = done(s) ? "done" : i === current ? "current" : "todo";
    head.className = "step-head";
    head.dataset.key = title;
    head.append(make("span", done(s) && !finished ? "✓" : String(i + 1), "step-mark"), make("span", t(title), "step-title"));
    if (finished) head.append(make("span", open === i ? t("dialog.close") : t("setup.open"), "step-open"));
    else if (done(s)) head.append(make("span", t("setup.done"), "step-done"));
    head.setAttribute("aria-expanded", String(open === i));
    // A later step needs what the earlier ones produce.
    head.disabled = current !== -1 && i > current;
    item.append(head);
    if (open === i) {
      const form = make("form", undefined, "step-body"), status = make("p", note?.[0], "message" + (note?.[1] ? " error" : ""));
      status.setAttribute("role", "status");
      const help = make("p");
      help.append(link(t("setup.guide"), "https://github.com/dschoepel/NestUnifi/blob/main/docs/google-setup" + guide[lang] + ".md#step-" + (i + 1)));
      form.append(...body(s, form), status, help);
      item.append(form);
    }
    el("steps").append(item);
  });
  refocus();
  el("menu").hidden = !finished;
  renderBackup(s);
  renderNotify(s);
}
// Messages to a webhook of the owner's own. Built once, so typing survives opening and closing the steps above.
function renderNotify(s) {
  const box = el("notify");
  box.hidden = !(s.linked && s.cameras);
  if (box.hidden || box.firstChild) return;
  const form = make("form"), [label, url] = entry("notifyUrl", t("notify.urlLabel"), "url"), note = make("p", undefined, "message");
  url.required = false;
  url.placeholder = "https://";
  note.setAttribute("role", "status");
  const checks = [["chime", "notify.chime"], ["person", "notify.person"], ["motion", "notify.motion"], ["health", "notify.health"]].map(([value, title]) => {
    const row = make("label", undefined, "pick"), check = make("input");
    check.type = "checkbox";
    check.value = value;
    row.append(check, t(title));
    return row;
  });
  // The language of the messages themselves, apart from the language of this page. English until chosen.
  const languageLabel = make("label", t("notify.language")), language = make("select");
  language.id = languageLabel.htmlFor = "notifyLanguage";
  for (const [code, name] of Object.entries(languages)) language.add(new Option(name, code));
  const chosen = () => checks.map(row => row.firstChild).filter(check => check.checked).map(check => check.value);
  const fill = settings => {
    url.value = settings.url;
    language.value = settings.language in languages ? settings.language : "en";
    for (const row of checks) row.firstChild.checked = row.firstChild.value === "health" ? settings.health : settings.events.includes(row.firstChild.value);
  };
  const save = async () => fill(await api("notify", {url: url.value, events: chosen().filter(v => v !== "health"),
    health: chosen().includes("health"), language: language.value}));
  const row = submit(t("common.save")), tryOut = button(t("notify.saveTest"), () => {
    if (form.reportValidity()) act(form, t("notify.sending"), async status => { await save(); await api("notifytest"); status.textContent = t("notify.sent"); });
  });
  tryOut.className = "quiet";
  row.append(tryOut);
  form.onsubmit = e => {
    e.preventDefault();
    act(form, t("setup.saving"), async status => { await save(); status.textContent = url.value ? t("notify.saved") : t("notify.savedOff"); });
  };
  const group = make("fieldset"), intro = make("div");
  group.append(make("legend", t("notify.choose")), ...checks);
  form.append(label, url, languageLabel, language, group, row, note);
  intro.append(make("h2", t("notify.title")), make("p", t("notify.explain")));
  box.append(intro, form);
  act(form, t("notify.loading"), async () => fill(await api("notify")));
}
// A new installation can take over a backup. Any other one can make one.
function renderBackup(s) {
  const intro = make("div"), side = make("div"), note = make("p", undefined, "message");
  note.setAttribute("role", "status");
  el("backup").replaceChildren(intro, side);
  const failed = e => {
    note.textContent = e instanceof SyntaxError ? t("backup.notBackup") : e.message;
    note.classList.add("error");
  };
  if (!s.cameras) {
    const file = make("input"), pick = button(t("backup.restore"), () => file.click());
    file.type = "file";
    file.accept = ".json,application/json";
    file.hidden = true;
    pick.className = "quiet";
    file.onchange = async () => {
      const chosen = file.files[0];
      if (!chosen) return;
      pick.disabled = true;
      note.classList.remove("error");
      note.textContent = t("backup.restoring");
      try {
        setupState = await api("restore", {backup: JSON.parse(await chosen.text())});
        openStep = null;
        if (setupState.linked && setupState.cameras) {
          await showOverview();
          message("notice", t("backup.restored"));
        } else renderSetup();
      } catch (e) { failed(e); }
      finally { pick.disabled = false; file.value = ""; }
    };
    intro.append(make("h2", t("backup.moveTitle")), make("p", t("backup.moveExplain")));
    side.append(pick, file, note);
    return;
  }
  intro.append(make("h2", t("backup.title")), make("p", t("backup.explain")));
  side.append(download(t("backup.download"), "backup", note), note);
  // Without a link there is no menu, so Health and its diagnostics are out of reach.
  if (!s.linked) el("backup").append(...diagnostics());
}
// A button that asks the server for a file and hands it to the browser.
function download(title, action, note) {
  const btn = button(title, async () => {
    btn.disabled = true;
    note.classList.remove("error");
    note.textContent = "";
    try {
      const link = make("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(await api(action), null, 2)], {type: "application/json"}));
      link.download = "nestunifi-" + action + "-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (e) {
      note.textContent = e.message;
      note.classList.add("error");
    } finally { btn.disabled = false; }
  });
  btn.className = "quiet";
  btn.prepend(icon("download-simple"));
  return btn;
}
function diagnostics() {
  const text = make("div"), note = make("p", undefined, "message");
  note.setAttribute("role", "status");
  text.append(make("h2", t("backup.helpTitle")), make("p", t("backup.helpExplain")), note);
  return [text, download(t("backup.diagnose"), "diagnose", note)];
}
// Several cameras side by side in one picture, with the sound of all of them in one track: first to look at, then
// as a camera of its own that Protect can adopt.
function showMix(keep = []) {
  const form = el("mixForm"), note = make("p", undefined, "message"), row = submit(t("mix.add")), choice = make("fieldset");
  const result = make("div"), more = make("div"), names = make("strong"), cams = devices.filter(cam => !cam.paused && !cam.parts);
  note.setAttribute("role", "status");
  choice.append(make("legend", t("mix.choose")));
  const checks = cams.map(cam => {
    const label = make("label", undefined, "pick"), check = make("input"), text = make("span", cam.name);
    check.type = "checkbox";
    check.value = cam.id;
    check.checked = cam.live && keep.includes(cam.id);
    const why = cam.live ? "" : cam.live === null ? t("system.unchecked") : lastState.system.starting ? t("system.waitVideo") : t("system.noVideo");
    if (why) text.append(make("small", why));
    check.setAttribute("aria-label", [cam.name, why].filter(Boolean).join(", "));
    label.append(check, picture(cam, false), text);
    choice.append(label);
    return check;
  });
  const picked = () => cams.filter((cam, i) => checks[i].checked);  // In the order of the list.
  const fits = () => picked().length >= 2;
  // The result as it will look, made of the latest pictures. With four cameras it is full.
  const draw = () => {
    const parts = picked().map(cam => cam.name), frame = picture({name: "", parts, live: fits()}, false);
    if (!fits()) frame.firstChild.textContent = t("mix.pick");
    result.replaceChildren(frame);
    names.textContent = fits() ? parts.join(" + ") : "";
    if (fits()) note.textContent = "";
    checks.forEach((check, i) => { check.disabled = !cams[i].live || !check.checked && parts.length === 4; });
  };
  choice.onchange = draw;
  const missing = () => {
    if (fits()) return false;
    note.textContent = t("mix.pick");
    note.classList.add("error");
    return true;
  };
  const look = button(t("mix.preview"), () => { if (!missing()) watch({name: t("kind.mix"), trial: picked().map(cam => cam.id)}); });
  look.className = "quiet";
  look.prepend(icon("play"));
  row.firstChild.prepend(icon("plus"));
  row.prepend(names, look);
  more.append(make("p", t("mix.explain")), make("p", t("mix.cost")));
  const left = make("div", undefined, "mix-result");
  left.append(result, row, note);
  form.replaceChildren(left, choice, more);
  draw();
  form.onsubmit = e => {
    e.preventDefault();
    if (missing()) return;
    const chosen = picked();
    modal(t("mix.addTitle"));
    el("fields").append(make("p", chosen.map(cam => cam.name).join(" + ")));
    // The suggested name becomes the camera's ONVIF name, in the language chosen now.
    const field = inputName(t("kind.mix"), t("field.nameHint")), password = passwordFields();
    field.select();
    el("fields").append(make("p", t("mix.adopt", {username: chosen[0].username})));
    onSubmit(t("add.submit"), async () => {
      const result = await api("mixadd", {ids: chosen.map(cam => cam.id), name: field.value, password: password.value});
      show("overview");
      return result;
    });
  };
  show("mix");
}
// How everything is doing: first what needs a look, then along the way from Nest through NestUnifi to Protect, for all
// cameras together and for each. A stretch is "ok", "broken" or "waiting", as in a camera's line. Its first text says
// how it is now; what lies in the past stands below it.
function duration(seconds) {
  return seconds < 120 ? t("system.seconds", {count: seconds}) : t("system.minutes", {count: Math.round(seconds / 60)});
}
function stretch(place, way, texts) {
  const cell = make("div", undefined, "stretch " + way), [first, ...more] = texts.filter(Boolean);
  cell.append(make("span", place, "place"), make("p", first, "state"), ...more.map(text => typeof text === "string" ? make("p", text) : text));
  return cell;
}
function lane(first, ...stretches) {
  const row = make("section", undefined, "lane");
  row.append(first, ...stretches);
  return row;
}
function loadText({cpu_percent_of_one_core: percent, cores, memory_mb: size}) {
  return [percent === null ? "" : t("system.processor", {percent: Math.round(percent), cores}),
    size === null ? "" : t("system.memory", {size})].filter(Boolean).join(" · ") || t("system.loadUnknown");
}
// When Protect dropped several cameras at once, on the last 24 hours.
function moments(events) {
  const box = make("div", undefined, "moments"), track = make("div"), ends = make("div"), now = Math.max(Date.now() / 1000, events.at(-1).at);
  box.setAttribute("aria-hidden", "true");  // The texts beside it say the same.
  for (const {at} of events) {
    const mark = make("i");
    mark.style.left = Math.max(0, 100 - (now - at) / 864) + "%";
    track.append(mark);
  }
  ends.append(make("span", t("system.dayAgo")), make("span", t("system.now")));
  box.append(track, ends);
  return box;
}
const services = {bridge: "system.bridge", media: "system.media", worker: "system.worker", web: "system.web"};
function allCameras(state) {
  const {system, cameras} = state, {together} = system, link = attention(state), faults = faulty(state);
  const active = cameras.filter(cam => !cam.paused), down = bridgeDown(state, faults), alone = noneConnected(state, faults);
  const restarted = Object.keys(services).filter(name => system.services[name]?.restarts), load = make("p", loadText(system.load));
  load.id = "load";
  return lane(make("h2", t("system.all")),
    stretch("Nest", link ? "broken" : "ok", [link ? link.title : t("system.linkFine"), !link && state.events === "ok" && t("system.eventsFine")]),
    stretch("NestUnifi", down ? "broken" : state.bridge ? "ok" : "waiting", [
      down ? t("overview.bridgeStopped") : state.bridge ? t("system.running") : system.starting && active.length ? t("system.starting") : t("system.notRunning"),
      restarted.length ? "" : t("system.neverRestarted"),
      ...restarted.map(name => t(services[name]) + ": " + t("system.restarted", {count: system.services[name].restarts})), load]),
    stretch("Protect", system.repeated || alone ? "broken" : active.some(cam => cam.recorder?.since) ? "ok" : "waiting", [
      alone && t("system.notConnected"),
      together.length ? t("system.togetherCount", {count: together.length}) : t("system.togetherNone"),
      together.length && t("system.togetherLast", {time: when(together.at(-1).at * 1000), count: together.at(-1).cameras}),
      together.length && moments(together)]));
}
// What there is to say about a camera's video from Nest and its connection with Protect, the present first.
function nestTexts(cam, {system}) {
  return [cam.live ? cam.since ? t("system.videoSince", {time: when(cam.since * 1000)}) : t("card.live") : system.starting ? t("system.waitVideo") : t("system.unchecked"),
    cam.drops ? t("system.stops", {count: cam.drops}) : cam.live && t("system.neverStopped")];
}
function protectTexts(cam, {system}) {
  const seen = cam.recorder || {drops: 0, interrupted: 0};
  return [seen.repeated && t("system.left", {count: seen.drops}),
    seen.since ? t("system.connected", {time: when(seen.since * 1000)}) : t("system.notConnected"),
    seen.drops ? !seen.repeated && t("system.left", {count: seen.drops}) : seen.since && !seen.interrupted && t("system.neverLeft"),
    seen.drops && (seen.away === null ? t("system.lastLeft", {time: when(seen.last * 1000)})
      : t("system.lastAway", {time: when(seen.last * 1000), away: duration(seen.away)})),
    seen.interrupted && (seen.drops ? t("system.interrupted", {count: seen.interrupted}) : t("system.onlyInterrupted", {count: seen.interrupted})),
    seen.since && cam.motion && !cam.motion.listeners && !system.starting && t("system.noListener")];
}
function cameraLane(cam, state) {
  const way = journey(cam, state), seen = cam.recorder || {}, name = make("div", undefined, "who");
  if (devices.some(c => c.still)) name.append(picture(cam, false));
  name.append(make("h2", cam.name));
  if (cam.paused) return lane(name, ...["Nest", "NestUnifi", "Protect"].map(place => stretch(place, "waiting", [t("card.paused")])));
  const off = !cam.online && !state.system.starting;
  return lane(name,
    stretch("Nest", way.nest, way.nest === "broken" ? [cam.parts ? t("card.noPicture") : t("system.noVideo"), cam.parts ? cam.parts.join(" + ") : cam.drops && t("system.stops", {count: cam.drops})]
      : cam.parts ? [nestTexts(cam, state)[0], cam.parts.join(" + ")] : nestTexts(cam, state)),
    stretch("NestUnifi", cam.online ? "ok" : off ? "broken" : "waiting", [cam.online ? t("system.onNetwork") : off ? t("system.offNetwork") : t("system.starting"),
      cam.sound === "on" ? t("system.soundOn") : cam.sound === "silent" ? t("system.soundSilent") : "",
      cam.restarts && t("system.restarted", {count: cam.restarts})]),
    stretch("Protect", seen.repeated || way.protect === "broken" && cam.online ? "broken" : seen.since ? "ok" : "waiting", protectTexts(cam, state)));
}
function renderSystem(state) {
  take(state);
  const {system, cameras} = state, found = problems(state), quiet = resting(state), refocus = focusKept(el("problems"));
  say(el("systemTitle"), found.length ? t("system.look", {count: found.length}) : quiet ? quiet[0] : t("system.fine"));
  say(el("systemPeriod"), [system.started && t("system.period", {time: when(system.started * 1000)}),
    state.version && state.version !== "dev" && t("system.version", {version: state.version})].filter(Boolean).join(" "));
  el("problems").replaceChildren(...found.map(({title, text, action}) => {
    const item = make("li");
    item.append(make("h2", title), make("p", text));
    if (action) {
      const btn = button(action[0], action[1]);
      btn.className = action[2] ? "primary" : "quiet";
      btn.dataset.key = title;
      item.append(btn);
    }
    return item;
  }));
  refocus();
  // On a wide screen the three places stand once above their columns. On a narrow one each stretch names its own.
  const places = make("div", undefined, "lane places");
  places.setAttribute("aria-hidden", "true");
  places.append(make("span"), make("span", "Nest"), make("span", "NestUnifi"), make("span", "Protect"));
  el("systemParts").replaceChildren(...(cameras.length ? [places, allCameras(state), ...cameras.map(cam => cameraLane(cam, state))] : []));
  if (!el("diagnose").firstChild) el("diagnose").append(...diagnostics());
  el("diagnose").hidden = false;
}
async function showNotify() {
  await openSetup(null);
  if (!el("notify").hidden && !el("setup").hidden) el("notify").scrollIntoView();
}
async function showSystem() {
  show("system");
  el("systemRefresh").disabled = true;
  el("diagnose").replaceChildren();  // Without the message of an earlier download.
  message("systemNotice", el("systemParts").firstChild ? "" : t("system.loading"));
  try {
    const state = await api("list");
    stills = Date.now();
    renderSystem(state);
    message("systemNotice");
  } catch (e) { message("systemNotice", e.message, true); }
  finally { el("systemRefresh").disabled = false; }
}
el("overviewMore").onclick = el("menuHealth").onclick = el("systemRefresh").onclick = showSystem;
el("openMix").onclick = () => showMix();
el("menuCameras").onclick = el("mixClose").onclick = () => showOverview().catch(e => message("notice", e.message, true));
// One page at a time, with its place in the menu marked. Combining belongs to the cameras. Nothing shows while the
// page asks for the password.
let visit = 0;
const places = {overview: "menuCameras", mix: "menuCameras", system: "menuHealth", setup: "menuSetup"};
function show(page) {
  visit++;
  if (!el("access").hidden) return;
  const changed = el(page).hidden;
  for (const id of Object.keys(places)) el(id).hidden = id !== page;
  el("menu").hidden = false;
  for (const item of el("menu").children) {
    if (item.id === places[page]) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  if (changed) scrollTo(0, 0);
}
function showSetup(note) {
  show("setup");
  renderSetup(note);  // Hides the menu until the setup is finished.
}
function showOverview() {
  show("overview");
  return refresh();
}
async function openSetup(step) {
  const turn = ++visit;
  try {
    const state = await api("setup");
    if (turn !== visit) return;  // Another page was chosen in the meantime.
    setupState = state;
    openStep = step;
    showSetup();
  } catch (e) {
    if (turn !== visit) return;
    show("overview");
    message("notice", e.message, true);
  }
}
el("healthFix").onclick = () => openSetup(repairStep);
el("menuSetup").onclick = () => openSetup(null);
// Another language redraws what is on screen from what the page already knows. An open dialog closes, unless it
// is busy saving.
function switchLanguage(code) {
  lang = code in languages ? code : "en";
  try { localStorage.setItem("nestunifi-language", lang); } catch {}
  translatePage();
  if (el("modal").open && !el("cancel").disabled) shut();
  el("diagnose").replaceChildren();
  if (lastState) take(lastState);
  if (!el("overview").hidden && lastState) render(lastState);
  if (!el("setup").hidden && setupState) {
    el("notify").replaceChildren();  // Built once otherwise, see renderNotify.
    renderSetup();
  }
  if (!el("mix").hidden) showMix([...el("mixForm").querySelectorAll(":checked")].map(check => check.value));
  if (!el("system").hidden && lastState) renderSystem(lastState);
  if (!el("access").hidden) showAccess(accessState);
}
el("language").onchange = () => switchLanguage(el("language").value);
// Signing in. While there is no account yet, the user name and initial password from .env lead to choosing a password.
// After that a browser signs in once and stays signed in while it is used.
let accessState = {claimed: true, ready: true};
function showAccess(state = {claimed: true, ready: true}) {
  accessState = state;
  setupState = undefined;
  for (const id of ["setup", "overview", "mix", "system", "menu", "signOut"]) el(id).hidden = true;
  if (el("modal").open) shut();
  el("access").hidden = false;
  if (!state.claimed && !state.ready) {
    accessForm(t("access.closed"), t("access.closedHint"), [], [make("p", t("access.closedHelp")),
      make("code", "NESTUNIFI_ADMIN_USER=admin\nNESTUNIFI_ADMIN_PASSWORD=…")]);
    return;
  }
  const user = accessEntry("adminUser", t("access.user"), "username", "text"),
    password = accessEntry("adminPassword", t("access.password"), "current-password");
  accessForm(t("access.title"), state.claimed ? t("access.hint") : t("access.firstHint"), [user, password], state.claimed
    ? [make("h2", t("access.forgotTitle")), make("p", t("access.forgot")),
      copyable("docker exec nestunifi python3 -IB /app/access.py reset", make("code"))] : [],
  t("access.signIn"), async () => {
    const known = {user: user[1].value, password: password[1].value};
    if ((await api("login", known)).initial) choosePassword(known);
    else await enter();
  });
}
function choosePassword(known) {
  const fresh = accessEntry("newPassword", t("access.newPassword"), "new-password"),
    repeat = accessEntry("newRepeat", t("password.repeat"), "new-password");
  fresh[1].minLength = 10;
  accessForm(t("access.welcome"), t("access.choose"), [fresh, repeat, [make("p", t("access.rule"))]], [], t("access.setPassword"), async () => {
    if (fresh[1].value !== repeat[1].value) throw new Error(t("password.mismatch"));
    await api("claim", {...known, new: fresh[1].value});
    await enter();
  });
}
function accessEntry(id, title, purpose, type = "password") {
  const [label, input] = entry(id, title, type);
  input.autocomplete = purpose;
  input.autocapitalize = "none";
  input.maxLength = 128;
  return [label, input];
}
function accessForm(title, hint, fields, help, action, fn) {
  const form = el("accessForm"), status = make("p", undefined, "message"), more = make("div", undefined, "help");
  el("accessTitle").textContent = title;
  el("accessHint").textContent = hint;
  status.setAttribute("role", "status");
  more.append(...help);
  form.replaceChildren(...fields.flat(), ...(action ? [submit(action)] : []), status, ...(help.length ? [more] : []));
  form.onsubmit = e => {
    e.preventDefault();
    if (fn) act(form, t("access.checking"), fn);
  };
  if (fields.length) fields[0][1].focus();
}
async function enter() {
  for (const id of ["systemParts", "problems"]) el(id).replaceChildren();
  el("accessForm").replaceChildren(make("p", undefined, "message"));  // The password does not stay in the page.
  el("access").hidden = true;
  el("overview").hidden = false;
  await start();
}
el("signOut").onclick = async () => {
  try {
    await api("logout");
    location.replace("/");  // A fresh page, with nothing of the cameras left in it.
  } catch (e) {
    await showOverview().catch(() => {});
    message("notice", e.message, true);
  }
};
const back = new URLSearchParams(location.search);
let returning = location.pathname === "/oauth2callback";
async function start() {
  let note;
  // Take the one-time code out of the address bar and the history before anything else.
  if (returning) history.replaceState(null, "", "/");
  await loadWords();
  el("language").value = lang;
  message("notice", t("overview.loading"));
  try {
    const access = await api("access");
    if (!access.signed_in) return showAccess(access);  // Google's code waits until the visitor has signed in.
    el("signOut").hidden = false;
    if (returning && back.get("code")) {
      message("notice", t("start.finishing"));
      try { setupState = await api("code", {code: back.get("code"), state: back.get("state")}); }
      catch (e) { note = [e.message, true]; }
    } else if (returning) note = [t("start.noConsent"), true];
    setupState = setupState || await api("setup");
    const finished = returning;
    returning = false;
    if (finished || !setupState.linked || !setupState.cameras) showSetup(note);
    else await showOverview();
    message("notice");
  } catch (e) { message("notice", e.message, true); }
}
start();
