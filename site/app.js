// Routing, age gate, delete, and the demo clock.
import { api, getToken, setToken, clearToken, setUnauthorizedHandler, isSample, markSample } from "./api.js";
import { landing } from "./landing.js";
import { howPage } from "./how.js";
import { whatifPage } from "./whatif.js";
import { h, announce } from "./dom.js";
import { stage } from "./cinema.js";
import { renderPractice } from "./practice.js";
import { renderDashboard } from "./dashboard.js";

const main = document.getElementById("main");
const nav = document.getElementById("nav");
const deleteButton = document.getElementById("delete");
const dialog = document.getElementById("delete-dialog");
const demoBar = document.getElementById("demo");

let generation = 0;
let cleanups = [];
let demo = false;
let firstRender = true;

/** A view handle: current() turns false once the user has moved on. */
function newView() {
  for (const fn of cleanups.splice(0)) {
    try { fn(); } catch (err) { console.warn(err); }
  }
  const id = ++generation;
  // Pages sit over a quiet backdrop; the landing page takes it over while shown.
  document.body.dataset.page = "app";
  stage.set({ mode: "ambient", fade: 0, memory: [1, 1] });
  const view = {
    current: () => id === generation,
    onLeave: (fn) => cleanups.push(fn),
    show(...nodes) {
      main.replaceChildren(...nodes);
      // Move focus to the new heading, except on first load.
      if (!firstRender) main.querySelector("h1")?.focus();
      firstRender = false;
    },
    reload: () => route(),
  };
  return view;
}

function chrome(signedIn) {
  nav.hidden = !signedIn;
  deleteButton.hidden = !signedIn;
  demoBar.hidden = !(signedIn && demo);
  document.getElementById("sample").hidden = !(signedIn && isSample());
}

function ageGate(message) {
  const view = newView();
  chrome(false);
  document.body.dataset.page = "landing";
  view.show(...[landing(view, {
    demo,
    hosted,
    message,
    async start() {
      const { token } = await api.createStudent();
      if (!view.current()) return;
      clearToken(); // drops the sample label left by an earlier demo attempt
      setToken(token);
      if (location.hash === "#practice") route();
      else location.hash = "#practice";
    },
    async sample(progress) {
      if (hosted) { // the hosted copy has no server: open the recorded sample
        setToken("hosted-sample");
        markSample();
        location.hash = "#forecast";
        return;
      }
      const { loadSample } = await import("./demo.js");
      const { token } = await api.createStudent();
      if (!view.current()) return;
      setToken(token);
      markSample();
      const added = await loadSample(progress, view.current);
      if (!view.current()) return;
      demoNote(added);
      if (location.hash === "#forecast") route();
      else location.hash = "#forecast";
    },
  })].flat().filter(Boolean));
  if (message) announce(message);
}

async function route() {
  // The hosted copy has no practice page, so Back or a return visit gets the landing page.
  if (hosted && (!location.hash || location.hash === "#practice")) { ageGate(); return; }
  if (location.hash === "#how" || location.hash === "#whatif") {
    const view = newView();
    chrome(Boolean(getToken()));
    for (const link of nav.querySelectorAll("a")) link.removeAttribute("aria-current");
    main.removeAttribute("aria-busy");
    view.show(...(location.hash === "#how" ? howPage() : whatifPage(view)));
    window.scrollTo(0, 0);
    return;
  }
  if (!getToken()) { ageGate(); return; }
  const page = location.hash === "#forecast" ? "#forecast" : "#practice";
  for (const link of nav.querySelectorAll("a")) {
    link.toggleAttribute("aria-current", false);
    if (link.getAttribute("href") === page) link.setAttribute("aria-current", "page");
  }
  const view = newView();
  chrome(true);
  main.setAttribute("aria-busy", "true");
  try {
    await (page === "#forecast" ? renderDashboard(view) : renderPractice(view));
  } catch (err) {
    if (view.current()) {
      view.show(h("section", { class: "card" },
        h("h1", { tabindex: "-1" }, "Something went wrong"),
        h("p", { role: "alert" }, err.message),
        h("div", { class: "actions" }, h("button", { type: "button", onclick: route }, "Try again"))));
    }
  } finally {
    if (view.current()) main.removeAttribute("aria-busy");
  }
}

const demoMessage = h("span", { role: "status" });
let demoDays = 0;
function demoNote(added) {
  demoDays += added;
  demoMessage.textContent = `Moved ahead ${demoDays} day${demoDays === 1 ? "" : "s"} since this page opened.`;
}

function setUpDemoBar() {
  const buttons = [1, 7, 28].map((n) => h("button", { type: "button" }, `+${n} day${n > 1 ? "s" : ""}`));
  buttons.forEach((button, i) => button.addEventListener("click", async () => {
    const n = [1, 7, 28][i];
    buttons.forEach((b) => { b.disabled = true; });
    try {
      await api.advance(n);
      demoNote(n);
      await route();
    } catch (err) {
      demoMessage.textContent = err.message;
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  }));
  demoBar.replaceChildren(h("strong", {}, "Demo mode: simulated time."), ...buttons, demoMessage);
}

deleteButton.addEventListener("click", () => {
  document.getElementById("delete-error").hidden = true;
  dialog.showModal();
  document.getElementById("delete-cancel").focus();
});
document.getElementById("delete-cancel").addEventListener("click", () => dialog.close());
document.getElementById("delete-confirm").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await api.deleteMe();
    clearToken();
    dialog.close();
    history.replaceState(null, "", location.pathname);
    ageGate("Your data was deleted.");
    main.querySelector("h1")?.focus();
  } catch (err) {
    const error = document.getElementById("delete-error");
    error.textContent = err.message;
    error.hidden = false;
  } finally {
    button.disabled = false;
  }
});

setUnauthorizedHandler(() => {
  if (dialog.open) dialog.close();
  ageGate("Your session is no longer valid, so please start again.");
});
window.addEventListener("hashchange", route);
// Focus main without changing the hash, which is used for routing.
document.querySelector(".skip").addEventListener("click", (event) => { event.preventDefault(); main.focus(); });

let hosted = false;
try { const config = await api.config(); demo = config.demo === true; hosted = config.hosted === true; } catch { demo = false; }
if (hosted) document.body.dataset.hosted = "1";
if (demo && !hosted) setUpDemoBar();
route();
