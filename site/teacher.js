// Teacher view: what to do with this student next, and why. Read-only, from the student's own forecast.
import { api } from "./api.js";
import { h, percent, days } from "./dom.js";

const RANK = { fix: 0, review_now: 1, wait: 2 };
const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const listed = (names) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** Due ideas in the same order as the student's next steps, then the rest by review date. */
const byUrgency = (skills) => [...skills].sort((a, b) => RANK[a.action.kind] - RANK[b.action.kind]
  || (a.action.kind === "wait" ? a.next_review_days - b.next_review_days : a.recall_now - b.recall_now));

/** At most three actions, most useful first. Each says what to do, why, and how. */
function actions(data) {
  const out = [];
  const acting = byUrgency(data.skills).filter((k) => k.action.kind !== "wait");
  const first = acting.find((k) => k.action.kind === "fix");
  const idea = first && data.misconceptions.find((m) => m.skill_name === first.name);
  if (idea) {
    out.push({
      what: `Talk through one wrong idea: “${idea.name}”`,
      why: `Their practice answers pointed to it ${times(idea.count)}, in ${idea.skill_name}.`,
      how: `Ask them to explain it first. If the wrong idea is still there, try this: ${idea.confrontation}`,
    });
  }
  const next = acting.slice(0, 3);
  if (next.length) {
    out.push({
      what: `Ask one question${next.length > 1 ? " each" : ""}, without notes, on: ${listed(next.map((k) => k.name))}`,
      why: "Each one is due for review or had a wrong answer that points to a mix-up. The student’s own page lists them in the same order.",
      how: "Let them answer before you help. Recalling it is the practice; rereading is not.",
    });
  }
  if (data.confidence?.kind === "over") {
    const { said, right, answers } = data.confidence;
    out.push({
      what: "Ask “how do you know?” before you say if an answer is right",
      why: `On average they said ${percent(said)} sure and scored ${percent(right)} (${answers} answers).`,
      how: "Feeling sure does not mean they are finished with a topic. Have them explain it to someone else.",
    });
  }
  return out;
}

function nextSteps(data) {
  const steps = actions(data);
  if (!steps.length) {
    const soonest = Math.min(...data.skills.map((k) => k.next_review_days));
    return h("p", {}, `Nothing needs you today. The next review is in about ${days(soonest)}.`);
  }
  return h("ol", { class: "teacher-steps" }, steps.map((step) => h("li", {},
    h("h3", {}, step.what),
    h("p", { class: "muted" }, step.why),
    h("p", {}, step.how))));
}

function ideaTable(data) {
  const wrong = new Map();
  for (const m of data.misconceptions) wrong.set(m.skill_name, [...(wrong.get(m.skill_name) ?? []), m.name]);
  const rows = byUrgency(data.skills);
  const columns = ["Idea", "Next practice", "Recall today", "Recall in 7 days", "Wrong idea to watch for"];
  return h("table", { class: "teacher-table" },
    h("thead", {}, h("tr", {}, columns.map((t) => h("th", { scope: "col" }, t)))),
    h("tbody", {}, rows.map((k) => h("tr", {},
      h("th", { scope: "row" }, k.name),
      h("td", { "data-label": columns[1] }, k.action.kind === "wait" ? `In ${days(k.next_review_days)}` : h("strong", {}, "Today")),
      h("td", { "data-label": columns[2] }, percent(k.recall_now)),
      h("td", { "data-label": columns[3] }, percent(k.recall_7)),
      h("td", { "data-label": columns[4] }, (wrong.get(k.name) ?? ["None to show now"]).join("; "))))));
}

export async function renderTeacher(view) {
  const data = await api.dashboard();
  if (!view.current()) return;
  if (!data.skills.length) {
    view.show(h("section", { class: "card" },
      h("h1", { tabindex: "-1" }, "Nothing to go on yet"),
      h("p", {}, "Once this student has answered a few questions, this page says what to do next."),
      h("div", { class: "actions" }, h("a", { class: "button primary", href: "#practice" }, "Go to practice"))));
    return;
  }
  view.show(h("div", { class: "teacher" },
    h("h1", { tabindex: "-1" }, "What to do with this student"),
    h("p", { class: "muted" }, "For a teacher or tutor sitting with the student who uses this browser."),
    h("section", {}, h("h2", {}, "Do this next"), nextSteps(data)),
    h("section", {}, h("h2", {}, "Every idea, most urgent first"), ideaTable(data)),
    h("section", {}, h("h2", {}, "Before you rely on this"),
      h("ul", {},
        h("li", {}, "The percentages are a model’s estimates, not measurements. The model has not been fitted to real students."),
        h("li", {}, "A wrong idea is a suggestion from their answers. Ask before you assume."),
        h("li", {}, "Do not grade with it. If students are graded on a forecast, they may stop answering honestly.")))));
}
