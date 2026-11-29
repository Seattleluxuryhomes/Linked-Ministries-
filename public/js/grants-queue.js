/* grants-queue.js — /grants/queue. A person who manages the queue adds grants, moves rows, asks for a draft, edits it,
   and marks it ready or submitted. The database refuses anyone else. Nothing says saved or submitted until the server says so. */
import { h, get, post, msg, field, text, area, select, busy, values, toSignIn } from "/js/common.js";
import { WORDS, GRANT_FOCUS, awardWords, grantWhen, grantFocusLabel, QUEUE_STATUS, dateWords } from "/js/pure.js";

const app = document.getElementById("app");
const PARTS = [["summary", WORDS.grantsSummary], ["need", WORDS.grantsNeed], ["plan", WORDS.grantsPlan], ["close", WORDS.grantsClose]];
let flash = null;

async function load() {
  const me = await get("/api/me");
  if (!me.ok || !me.data.signed_in) return toSignIn("/grants/queue");
  if (!me.data.grant_admin) {
    return app.replaceChildren(h("h1", {}, WORDS.grantsQueue), msg(WORDS.grantsQueueOnly), h("p", {}, h("a", { href: "/grants" }, WORDS.grantsBack)));
  }
  const q = await get("/api/grants/queue");
  if (!q.ok) return app.replaceChildren(h("h1", {}, WORDS.grantsQueue), msg((q.data && q.data.words) || WORDS.tryAgain));
  render(q.data || { items: [] });
}

function render(q) {
  const items = q.items || [];
  const parts = [
    h("h1", {}, WORDS.grantsQueue),
    h("p", { class: "lead" }, WORDS.grantsQueueLead),
    h("p", { class: "row" }, h("a", { href: "/grants" }, WORDS.grantsBack), h("a", { class: "btn ghost small", href: "/api/grants/queue/export" }, WORDS.grantsExport)),
  ];
  if (flash) { parts.push(msg(flash.words, flash.ok ? "ok" : undefined)); flash = null; }
  parts.push(addForm());
  if (!items.length) parts.push(h("div", { class: "card" }, h("p", {}, WORDS.grantsNone)));
  items.forEach((item, i) => parts.push(rowCard(item, i === 0, i === items.length - 1)));
  app.replaceChildren(...parts);
}

function addForm() {
  const name = text("name", "", { max: 160, required: true });
  const funder = text("funder", "", { max: 160 });
  const deadline = text("deadline", "", { type: "date", required: true });
  const kind = select("deadline_kind", [["due", WORDS.grantsKindDue], ["loi", WORDS.grantsKindLoi]], "due");
  const amount = text("amount", "", { max: 14, mode: "decimal" });
  const focus = select("focus", GRANT_FOCUS, "housing");
  const eligibility = text("eligibility", "", { max: 300 });
  const urgent = select("urgent", [["", "No"], ["1", WORDS.grantsUrgent]], "");
  const out = h("div", { class: "out" });
  const form = h("form", { class: "card formcard", novalidate: true },
    h("h2", {}, WORDS.grantsAdd),
    h("div", { class: "formgrid" },
      field(WORDS.grantsName, name, null, "full"),
      field(WORDS.grantsFunder, funder, WORDS.grantsFunderHelp),
      field(WORDS.grantsDeadline, deadline),
      field(WORDS.grantsKind, kind),
      field(WORDS.grantsAmount, amount, WORDS.grantsAmountHelp),
      field(WORDS.grantsFocus, focus),
      field(WORDS.grantsWho, eligibility, WORDS.grantsWhoHelp, "full"),
      field(WORDS.grantsUrgent, urgent)),
    out,
    h("p", { class: "row" }, h("button", { class: "btn", type: "submit" }, WORDS.grantsSave), h("button", { class: "btn ghost", type: "button", "data-act": "queue" }, WORDS.grantsToQueue)));
  const go = async (btn, queue) => {
    out.replaceChildren();
    await busy(btn, async () => {
      const v = values(form);
      const r = await post("/api/grants", { ...v, urgent: v.urgent === "1", queue });
      if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
      flash = { words: r.data.words || WORDS.grantsSaved, ok: true };
      load();
    });
  };
  form.addEventListener("submit", (ev) => { ev.preventDefault(); go(form.querySelector("button[type=submit]"), false); });
  form.querySelector("[data-act=queue]").addEventListener("click", (ev) => go(ev.currentTarget, true));
  return form;
}

function rowCard(item, first, last) {
  const award = awardWords(item.max_award_cents);
  const out = h("div", { class: "out" });
  const note = text("note", item.note || "", { max: 1500 });
  const head = h("div", { class: "lrow" },
    h("div", {},
      h("p", { class: "meta" }, h("span", { class: "tag" }, QUEUE_STATUS[item.status] || item.status), item.urgent ? h("span", { class: "tag" }, WORDS.grantsUrgent) : null, " ", h("span", { class: "cat" }, grantFocusLabel(item.focus))),
      h("h2", {}, item.name),
      h("p", { class: "when" }, grantWhen(item), award ? " " + award + "." : "", item.eligibility ? " " + item.eligibility : ""),
      item.submitted_at ? h("p", { class: "quiet" }, "Submitted " + dateWords(item.submitted_at) + ".") : null,
      item.sample ? h("p", { class: "note" }, WORDS.grantsSample) : null),
    h("div", { class: "row" },
      first ? null : h("button", { class: "btn small ghost", type: "button", on: { click: (ev) => act(ev.currentTarget, () => post(`/api/grants/queue/${item.id}/move`, { dir: -1 })) } }, WORDS.grantsMoveUp),
      last ? null : h("button", { class: "btn small ghost", type: "button", on: { click: (ev) => act(ev.currentTarget, () => post(`/api/grants/queue/${item.id}/move`, { dir: 1 })) } }, WORDS.grantsMoveDown)));
  const buttons = [];
  if (item.status !== "submitted") {
    const draftBtn = h("button", { class: "btn small", type: "button" }, WORDS.grantsDraft);
    draftBtn.addEventListener("click", () => writeDraft(draftBtn, item, note, out));
    buttons.push(draftBtn);
  }
  if (item.status === "needs_review") buttons.push(h("button", { class: "btn small", type: "button", on: { click: (ev) => act(ev.currentTarget, () => post(`/api/grants/queue/${item.id}/status`, { status: "ready" })) } }, WORDS.grantsMarkReady));
  if (item.status === "ready") {
    buttons.push(h("button", { class: "btn small", type: "button", on: { click: (ev) => act(ev.currentTarget, () => post(`/api/grants/queue/${item.id}/status`, { status: "submitted" })) } }, WORDS.grantsMarkSent));
    buttons.push(h("button", { class: "btn small ghost", type: "button", on: { click: (ev) => act(ev.currentTarget, () => post(`/api/grants/queue/${item.id}/status`, { status: "needs_review" })) } }, WORDS.grantsBackReview));
  }
  if (item.status === "submitted") buttons.push(h("button", { class: "btn small ghost", type: "button", on: { click: (ev) => act(ev.currentTarget, () => post(`/api/grants/queue/${item.id}/status`, { status: "ready" })) } }, WORDS.grantsBackReview));
  const kids = [head];
  if (item.status !== "submitted") kids.push(field(WORDS.grantsNote, note, WORDS.grantsNoteHelp));
  kids.push(out, h("p", { class: "row" }, buttons));
  if (item.sections && Object.values(item.sections).some(Boolean)) kids.push(editSections(item));
  kids.push(editGrant(item));
  return h("article", { class: "card", "data-queue": item.id }, kids);
}

function editSections(item) {
  const boxes = {};
  const grid = h("div", { class: "formgrid" });
  for (const [k, label] of PARTS) {
    boxes[k] = area(k, item.sections[k] || "", 2000);
    grid.append(field(label, boxes[k], null, "full"));
  }
  const out = h("div", { class: "out" });
  const btn = h("button", { class: "btn small", type: "button" }, WORDS.grantsEdit);
  btn.addEventListener("click", () => act(btn, async () => {
    const body = {};
    for (const [k] of PARTS) body[k] = boxes[k].value;
    return post(`/api/grants/queue/${item.id}/sections`, body);
  }, out));
  return h("div", {}, h("h3", {}, "The draft"), grid, out, h("p", {}, btn));
}

function editGrant(item) {
  const deadline = text("deadline", item.deadline || "", { type: "date" });
  const kind = select("deadline_kind", [["due", WORDS.grantsKindDue], ["loi", WORDS.grantsKindLoi]], item.deadline_kind || "due");
  const amount = text("amount", item.max_award_cents ? String(Number(item.max_award_cents) / 100) : "", { max: 14, mode: "decimal" });
  const focus = select("focus", GRANT_FOCUS, item.focus || "housing");
  const eligibility = text("eligibility", item.eligibility || "", { max: 300 });
  const urgent = select("urgent", [["", "No"], ["1", WORDS.grantsUrgent]], item.urgent ? "1" : "");
  const name = text("name", item.name || "", { max: 160 });
  const funder = text("funder", item.funder && item.funder !== item.name ? item.funder : "", { max: 160 });
  const out = h("div", { class: "out" });
  const btn = h("button", { class: "btn small ghost", type: "button" }, WORDS.grantsSave);
  btn.addEventListener("click", () => act(btn, () => post("/api/grants/" + item.opportunity_id, {
    name: name.value, funder: funder.value, deadline: deadline.value, deadline_kind: kind.value,
    amount: amount.value, focus: focus.value, eligibility: eligibility.value, urgent: urgent.value === "1",
  }), out));
  return h("details", { class: "fold" }, h("summary", {}, "Change this card"), h("div", { class: "fold-body" },
    h("div", { class: "formgrid" },
      field(WORDS.grantsName, name, null, "full"),
      field(WORDS.grantsFunder, funder, WORDS.grantsFunderHelp),
      field(WORDS.grantsDeadline, deadline),
      field(WORDS.grantsKind, kind),
      field(WORDS.grantsAmount, amount, WORDS.grantsAmountHelp),
      field(WORDS.grantsFocus, focus),
      field(WORDS.grantsWho, eligibility, WORDS.grantsWhoHelp),
      field(WORDS.grantsUrgent, urgent)),
    out, h("p", {}, btn)));
}

async function writeDraft(btn, item, note, out) {
  const label = btn.textContent;
  out.replaceChildren(msg(WORDS.grantsWriting));
  btn.textContent = WORDS.grantsWriting;
  await busy(btn, async () => {
    const r = await post(`/api/grants/queue/${item.id}/draft`, { note: note.value });
    if (!r.ok || !r.data.ok) return out.replaceChildren(msg((r.data && r.data.words) || WORDS.tryAgain));
    if (r.data.crisis) return out.replaceChildren(msg(r.data.words));
    flash = { words: r.data.words || WORDS.grantsSaved, ok: true };
    load();
  });
  btn.textContent = label;
}

async function act(btn, fn, out) {
  if (out) out.replaceChildren();
  await busy(btn, async () => {
    const r = await fn();
    if (!r.ok) {
      if (out) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
      flash = { words: r.data.words || WORDS.tryAgain, ok: false };
      return load();
    }
    flash = { words: r.data.words || WORDS.grantsSaved, ok: true };
    load();
  });
}

load();
