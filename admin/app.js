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
  return at("ok", "ok", !motion ? "" : motion.active ? t("card.motionNow") : !motion.listeners ? t("card.protectNoMotion")
    : motion.last ? t("card.motionAt", {time: when(motion.last)}) : t("card.motionNone"));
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
// The camera's latest image, which also opens the live view. Its text shows as long as there is no image.
// A mix shows the images of its cameras, in the places they have in its picture.
function picture(cam) {
  const frame = make("div", undefined, "still");
  const parts = cam.parts ? cam.parts.map(name => devices.find(c => c.name === name)) : [cam];
  frame.append(make("p", cam.paused ? t("card.paused") : t("card.noPicture")));
  if (!cam.live) return frame;
  frame.classList.add("open");
  frame.onclick = () => watch(cam);
  const tiles = make("div", undefined, parts.length > 1 ? "tiles" : undefined);
  for (const part of parts) {
    const still = make("img");
    still.alt = "";
    still.loading = "lazy";
    still.onerror = () => { still.style.visibility = "hidden"; };
    if (part && part.still && part.live) {
      still.dataset.source = part.still;
      still.src = part.still + "?" + stills;
    } else still.style.visibility = "hidden";
    tiles.append(still);
  }
  frame.append(tiles);
  return frame;
}
function renderDevices() {
  const list = el("devices"), withStills = devices.some(c => c.still && c.live);
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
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
  if (focused) [...list.querySelectorAll("button")].find(btn => btn.dataset.key === focused)?.focus();
}
// What Google's answer about the stored link means, and which setup step repairs it: the keys of the message and
// of the repair button, and the step.
const linkProblems = {
  revoked: ["health.revoked", "health.relink", 3],
  client: ["health.client", "health.updateClient", 0],
  unreachable: ["health.unreachable", null, null]
};
// What the bridge reports about Google's event subscription. Connecting Google Cloud again repairs each of them.
const eventProblems = {
  denied: ["health.eventsDenied", "health.reconnect", 1],
  missing: ["health.eventsMissing", "health.reconnect", 1],
  key: ["health.eventsKey", "health.reconnect", 1]
};
// The one thing that most needs attention: a broken link first, then one that is about to end, then missing events.
// Gives the message, the repair button's text and the step that repairs it.
function attention({google, link_expires, events}) {
  const problem = linkProblems[google] || (link_expires * 1000 > Date.now()
    ? ["health.expires", "health.toStep1", 0] : eventProblems[events]);
  if (!problem) return undefined;
  const [text, fix, step] = problem;
  return [t(text, {date: when(link_expires * 1000)}), fix ? t(fix) : "", step];
}
let repairStep = null, lastState = null;
// The page's title: that everything works, or what needs attention first. Gives the title, what is below it, and
// whether Health tells more.
function headline(state) {
  const {cameras, system} = state, active = cameras.filter(cam => !cam.paused);
  const ways = active.map(cam => journey(cam, state)), faults = active.filter((_, i) => ways[i].fault);
  const resting = cameras.length - active.length, paused = resting ? t("overview.paused", {count: resting}) : "";
  if (!cameras.length) return [t("overview.none"), [t("overview.noneHint")]];
  if (!active.length) return [t("overview.allPaused"), [t("overview.allPausedHint")]];
  if (state.google === "revoked" || state.google === "client") return [t("overview.google"), []];
  if (!state.bridge && faults.length) return [t("overview.bridgeStopped"), [t("overview.bridgeHint")], true];
  const also = system.repeated ? t("overview.repeatsToo") : "";
  if (faults.length === 1) return [t("overview.oneFault", {name: faults[0].name}), [ways.find(way => way.fault).text, also], true];
  if (faults.length) {
    const names = new Intl.ListFormat(lang === "nl" ? "nl-NL" : "en-US").format(faults.map(cam => cam.name));
    return [t("overview.faults", {count: faults.length}), [names + ".", also], true];
  }
  if (system.repeated) return [t("overview.repeats"), [t("overview.repeatsHint")], true];
  if (attention(state)) return [t("overview.google"), []];
  if (ways.some(way => way.protect !== "ok")) {
    return system.starting ? [t("overview.starting"), [t("overview.startingHint"), paused]] : [t("overview.unknown"), [t("overview.unknownHint"), paused]];
  }
  return [active.length === 2 ? t("overview.liveBoth") : t("overview.live", {count: active.length}), [t("overview.liveHint"), paused]];
}
// Changes a text only when it differs, so a screen reader announces only news.
function say(node, text) {
  if (node.textContent !== text) node.textContent = text;
}
function render(state) {
  lastState = state;
  const {cameras, update} = state;
  el("update").hidden = !update;
  el("update").textContent = update ? t("update.available", {version: update}) : "";
  const problem = attention(state);
  el("health").hidden = !problem;
  if (problem) {
    const [text, fix, step] = problem;
    say(el("healthText"), text);
    el("healthFix").textContent = fix;
    repairStep = step;
    el("healthFix").hidden = step === null;
  }
  const [title, below, more] = headline(state);
  say(el("headline"), title);
  say(el("overviewText"), below.filter(Boolean).join(" "));
  el("overviewMore").hidden = !more;
  devices = cameras;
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
const inSight = () => !document.hidden && !el("overview").hidden && el("access").hidden && !el("modal").open;
// The stills follow the cameras while the overview is in sight. A camera makes a new one at most every ten seconds.
setInterval(() => {
  if (!inSight()) return;
  const moment = stills = Date.now();  // One for all, so a camera that is also in a mix is fetched once.
  for (const still of document.querySelectorAll(".still img[data-source]")) {
    const next = new Image();
    next.onload = () => { still.src = next.src; still.style.visibility = ""; };
    next.src = still.dataset.source + "?" + moment;
  }
}, 15000);
// So does what the page says about them. It is drawn again only when something in it changed.
let unreachable = false;
async function follow() {
  if (!inSight() || !lastState || el("refresh").disabled) return;
  const turn = visit, epoch = modalEpoch, before = lastState;
  const current = () => turn === visit && epoch === modalEpoch && before === lastState && inSight();
  try {
    const state = await api("list");
    if (!current()) return;
    if (unreachable) message("notice");
    unreachable = false;
    const shown = ({system: {load, ...system}, ...rest}) => JSON.stringify([system, rest]);
    if (shown(state) !== shown(lastState)) render(state);
  } catch (e) {
    if (!current()) return;
    unreachable = true;
    message("notice", e.message, true);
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
  el("modal").classList.remove("viewer");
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
function inputName(value) {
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
  el("fields").append(media, retry);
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
    if (silent.length) el("fields").append(make("p", t("watch.silent", {names: silent.join(", ")})));
    if (cam.trial) el("fields").append(castRow(cam));  // A mix being tried out has no card to cast from.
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
function settings(cam) {
  modal(cam.name);
  if (cam.parts) el("fields").append(make("p", t("settings.mixParts", {names: cam.parts.join(", ")})));
  if (cam.paused) el("fields").append(make("p", cam.parts ? t("settings.mixPaused") : t("settings.paused")));
  if (cam.since) el("fields").append(make("p", cam.drops ? t("settings.sinceDrops", {time: when(cam.since * 1000), count: cam.drops})
    : t("settings.sinceClean", {time: when(cam.since * 1000)})));
  if (cam.motion) el("fields").append(make("p", cam.motion.viewers && cam.motion.listeners ? t("settings.recorderBoth")
    : cam.motion.viewers ? t("settings.recorderVideo")
    : cam.motion.listeners ? t("settings.recorderMotion")
    : t("settings.recorderNone")));
  if (!cam.paused && cam.sound === "on") el("fields").append(make("p", t("settings.soundOn")));
  if (!cam.paused && cam.sound === "silent") el("fields").append(make("p", t("settings.soundSilent")));
  // Without Pub/Sub events the camera reports no motion at all.
  if (cam.motion) el("fields").append(make("p", cam.motion.active ? t("settings.motionNow")
    : cam.motion.last ? t("settings.motionLast", {time: when(cam.motion.last)})
    : t("settings.motionNone")));
  for (const [title, symbol, action] of [["action.rename", "pencil-simple", rename], ["action.password", "key", rotate],
      ...(cam.paused ? [["action.resume", "play", pause]] : [["action.test", "waveform", test],
        ...(cam.sound ? [["action.sound", "speaker-high", protectSound]] : []),
        ...(cam.motion ? [["action.motionTest", "broadcast", motionTest]] : []), ["action.pause", "pause", pause]]),
      ["action.remove", "x", removeCamera]]) {
    const btn = button(t(title), () => action(cam));
    btn.className = "action-option";
    btn.prepend(icon(symbol));
    el("fields").append(btn);
  }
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
  target.append(make("p", t("password.rule")));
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
  modal(cam.paused ? t("pause.resumeTitle") : t("pause.pauseTitle"));
  el("fields").append(make("strong", cam.name));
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
  modal(t("remove.title"));
  el("fields").append(make("strong", cam.name));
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
    const field = inputName(available[0].name);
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
    el("modal").close();
    message("notice", result.already ? t("notice.already")
      : t(result.removed ? "notice.removed" : result.paused ? "notice.paused" : result.paused === false ? "notice.resumed" : "notice.saved",
        {name: result.name}));
    await refresh().catch(err => message("notice", err.message, true));
  } catch (err) { message("modalMessage", err.message, true); }
  finally { el("submit").disabled = el("close").disabled = el("cancel").disabled = false; }
};
el("modal").oncancel = e => { if (el("cancel").disabled) e.preventDefault(); };
el("close").onclick = el("cancel").onclick = () => el("modal").close();
el("modal").onclose = () => { modalEpoch++; stopPlayback(); el("fields").replaceChildren(); submitAction = null; };
window.addEventListener("pagehide", stopPlayback);
el("find").onclick = find;
el("refresh").onclick = () => { message("notice"); refresh().catch(e => message("notice", e.message, true)); };

// Setup wizard. Each step is done when the server says so, so a reload or a second browser continues where it was.
const cloud = "https://console.cloud.google.com/";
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
function renderSetup(note) {
  const s = setupState, current = steps.findIndex(([, done]) => !done(s)), open = openStep ?? current;
  el("steps").replaceChildren();
  steps.forEach(([title, done, body], i) => {
    const item = make("li", undefined, "step"), head = button("", () => { openStep = open === i ? -2 : i; renderSetup(); });
    item.dataset.state = done(s) ? "done" : i === current ? "current" : "todo";
    head.className = "step-head";
    head.append(make("span", done(s) ? "✓" : String(i + 1), "step-mark"), make("span", t(title)));
    head.setAttribute("aria-expanded", String(open === i));
    // A later step needs what the earlier ones produce.
    head.disabled = current !== -1 && i > current;
    item.append(head);
    if (open === i) {
      const form = make("form", undefined, "step-body"), status = make("p", note?.[0], "message" + (note?.[1] ? " error" : ""));
      status.setAttribute("role", "status");
      form.append(...body(s, form), status);
      item.append(form);
    }
    el("steps").append(item);
  });
  el("menu").hidden = !(s.linked && s.cameras);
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
  row.prepend(tryOut);
  form.onsubmit = e => {
    e.preventDefault();
    act(form, t("setup.saving"), async status => { await save(); status.textContent = url.value ? t("notify.saved") : t("notify.savedOff"); });
  };
  form.append(label, url, languageLabel, language, ...checks, row, note);
  box.append(make("h2", t("notify.title")), make("p", t("notify.explain")), form);
  act(form, t("notify.loading"), async () => fill(await api("notify")));
}
// A new installation can take over a backup. Any other one can make one.
function renderBackup(s) {
  const box = el("backup"), note = make("p", undefined, "message");
  note.setAttribute("role", "status");
  box.replaceChildren();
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
    box.append(make("h2", t("backup.moveTitle")), make("p", t("backup.moveExplain")), pick, file, note);
    return;
  }
  // A button that asks the server for a file and hands it to the browser.
  const download = (title, action, name) => {
    const btn = button(title, async () => {
      btn.disabled = true;
      note.classList.remove("error");
      note.textContent = "";
      try {
        const link = make("a");
        link.href = URL.createObjectURL(new Blob([JSON.stringify(await api(action), null, 2)], {type: "application/json"}));
        link.download = "nestunifi-" + name + "-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      } catch (e) { failed(e); }
      finally { btn.disabled = false; }
    });
    btn.className = "quiet";
    return btn;
  };
  box.append(make("h2", t("backup.title")), make("p", t("backup.explain")),
    download(t("backup.download"), "backup", "backup"),
    make("h2", t("backup.helpTitle")), make("p", t("backup.helpExplain")),
    download(t("backup.diagnose"), "diagnose", "diagnose"), note);
}
// Several cameras side by side in one picture, with the sound of all of them in one track: first to look at, then
// as a camera of its own that Protect can adopt.
function showMix() {
  const form = el("mixForm"), note = make("p", undefined, "message"), row = submit(t("mix.add"));
  note.setAttribute("role", "status");
  const checks = devices.filter(cam => !cam.paused && !cam.parts).map(cam => {
    const label = make("label", undefined, "pick"), check = make("input");
    check.type = "checkbox";
    check.value = cam.id;
    check.disabled = !cam.live;
    label.append(check, cam.live ? cam.name : t("mix.noVideo", {name: cam.name}));
    return label;
  });
  // The chosen cameras, in the order of the list. Gives nothing and says why when the number does not fit.
  const chosen = () => {
    const picked = checks.map(label => label.firstChild).filter(check => check.checked);
    const fits = picked.length >= 2 && picked.length <= 4;
    note.textContent = fits ? "" : t("mix.pick");
    note.classList.toggle("error", !fits);
    return fits ? picked : null;
  };
  const look = button(t("mix.preview"), () => {
    const picked = chosen();
    if (picked) watch({name: t("kind.mix"), trial: picked.map(check => check.value)});
  });
  look.className = "quiet";
  row.prepend(look);
  form.replaceChildren(make("p", t("mix.explain")), make("p", t("mix.cost")), ...checks, row, note);
  form.onsubmit = e => {
    e.preventDefault();
    const picked = chosen();
    if (!picked) return;
    modal(t("mix.addTitle"));
    el("fields").append(make("p", picked.map(check => check.parentNode.textContent).join(" + ")));
    // The suggested name becomes the camera's ONVIF name, in the language chosen now.
    const field = inputName(t("kind.mix")), password = passwordFields();
    field.select();
    el("fields").append(make("p", t("mix.adopt", {username: devices.find(cam => cam.id === picked[0].value).username})));
    onSubmit(t("add.submit"), async () => {
      const result = await api("mixadd", {ids: picked.map(check => check.value), name: field.value, password: password.value});
      show("overview");
      return result;
    });
  };
  show("mix");
}
// How everything is doing: NestUnifi itself, then for each camera Google's side and Protect's. What needs a look
// stands out in color, and says so in words.
function duration(seconds) {
  return seconds < 120 ? t("system.seconds", {count: seconds}) : t("system.minutes", {count: Math.round(seconds / 60)});
}
function facts(title, rows) {
  const box = make("div", undefined, "backup"), list = make("dl", undefined, "facts");
  for (const [name, texts, attention] of rows) {
    list.append(make("dt", name), make("dd", texts.filter(Boolean).join(" "), attention ? "attention" : undefined));
  }
  box.append(make("h2", title), list);
  return box;
}
function cameraFacts(cam) {
  if (cam.paused) return facts(cam.name, [[t("system.video"), [t("card.paused")]]]);
  const seen = cam.recorder || {drops: 0, interrupted: 0}, rows = [];
  rows.push([t("system.video"), [cam.live === null ? t("card.liveUnknown") : !cam.live ? t("card.noSource") : !cam.since ? t("card.live")
    : cam.drops ? t("settings.sinceDrops", {time: when(cam.since * 1000), count: cam.drops}) : t("settings.sinceClean", {time: when(cam.since * 1000)})],
  !cam.live || cam.drops]);
  rows.push([t("system.recorder"), [
    seen.since ? t("system.connected", {time: when(seen.since * 1000)}) : t("system.notConnected"),
    seen.drops ? t("system.left", {count: seen.drops}) : t("system.neverLeft"),
    seen.drops ? seen.away === null ? t("system.lastLeft", {time: when(seen.last * 1000)})
      : t("system.lastAway", {time: when(seen.last * 1000), away: duration(seen.away)}) : "",
    seen.interrupted ? t("system.interrupted", {count: seen.interrupted}) : ""], !seen.since || seen.drops]);
  if (cam.sound === "on" || cam.sound === "silent") {
    rows.push([t("system.sound"), [cam.sound === "on" ? t("settings.soundOn") : t("settings.soundSilent")], cam.sound === "silent"]);
  }
  if (cam.restarts || !cam.online) rows.push([t("system.virtual"), [cam.online ? "" : t("card.onvifOffline") + ".",
    cam.restarts ? t("system.restarted", {count: cam.restarts}) : ""], true]);
  return facts(cam.name, rows);
}
const parts = {bridge: "system.bridge", media: "system.media", worker: "system.worker", web: "system.web"};
function renderSystem(state) {
  lastState = state;
  const {system, cameras} = state, {load, together} = system, problem = attention(state);
  el("systemPeriod").textContent = system.started ? t("system.period", {time: when(system.started * 1000)}) : "";
  if (state.version && state.version !== "dev") el("systemPeriod").append(" " + t("system.version", {version: state.version}));
  const restarted = Object.keys(parts).filter(name => system.services[name]?.restarts);
  const rows = [
    [t("system.google"), [problem ? problem[0] : state.google ? t("system.googleFine") : t("system.googleNone")], problem || !state.google],
    [t("system.together"), [together.length ? t("system.togetherCount", {count: together.length}) : t("system.togetherNone"),
      together.length ? t("system.togetherLast", {time: when(together.at(-1).at * 1000), count: together.at(-1).cameras}) : "",
      system.repeated ? t("system.repeated") : ""], together.length],
    [t("system.services"), [state.bridge ? "" : t("overview.bridgeStopped") + ".", restarted.length ? "" : t("system.neverRestarted"),
      ...restarted.map(name => t(parts[name]) + ": " + t("system.restarted", {count: system.services[name].restarts}))],
    !state.bridge || restarted.length],
    [t("system.load"), [load.cpu_percent_of_one_core === null ? "" : t("system.processor", {percent: Math.round(load.cpu_percent_of_one_core), cores: load.cores}),
      load.memory_mb === null ? "" : t("system.memory", {size: load.memory_mb}),
      load.cpu_percent_of_one_core === null && load.memory_mb === null ? t("system.loadUnknown") : ""], false]];
  el("systemParts").replaceChildren(facts("NestUnifi", rows), ...cameras.map(cameraFacts));
}
async function showSystem() {
  show("system");
  el("systemRefresh").disabled = true;
  message("systemNotice", el("systemParts").firstChild ? "" : t("system.loading"));
  try {
    renderSystem(await api("list"));
    message("systemNotice");
  } catch (e) { message("systemNotice", e.message, true); }
  finally { el("systemRefresh").disabled = false; }
}
el("overviewMore").onclick = el("menuHealth").onclick = el("systemRefresh").onclick = showSystem;
el("openMix").onclick = showMix;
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
  if (el("modal").open && !el("cancel").disabled) el("modal").close();
  if (!el("overview").hidden && lastState) render(lastState);
  if (!el("setup").hidden && setupState) {
    el("notify").replaceChildren();  // Built once otherwise, see renderNotify.
    renderSetup();
  }
  if (!el("mix").hidden) showMix();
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
  if (el("modal").open) el("modal").close();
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
  el("systemParts").replaceChildren();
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
