/* steward.js — /review (it was /steward): what is waiting for a person at Linked Ministries to read. Approve it, or send it back with a note the
   poster reads. The page mirrors the database's decision; the database refuses anyone who is not on the team (the steward flag). */
import { h, get, post, msg, field, text, area, busy, toSignIn } from "/js/common.js";
import { waitingCount, WORDS, KIND, REPORT_REASONS, categoryLabel, dateWords, placeWords, verifyFormLabel } from "/js/pure.js";
import { pageForm } from "/js/page.js";

const app = document.getElementById("app");
let flash = null;
let building = null;   /* 0014: { me, pg, id } while a person on the team builds a ministry's website */

async function load() {
  const me = await get("/api/me");
  if (!me.ok || !me.data.signed_in) return toSignIn("/review");
  if (!me.data.steward) return app.replaceChildren(h("h1", {}, WORDS.stewardTitle), msg(WORDS.stewardOnly));
  if (building) return renderBuild();
  const [q, v, ms] = await Promise.all([get("/api/steward/queue"), get("/api/steward/verify"), get("/api/steward/ministries")]);
  if (!q.ok) return app.replaceChildren(h("h1", {}, WORDS.stewardTitle), msg(q.data.words || WORDS.tryAgain));
  render({ ...q.data, verify: v.ok ? v.data : { requested: [], verified: [] } }, ms.ok ? ms.data : [], me.data);
}

/* 0014: open the website form for one verified ministry */
async function startBuild(me, mid, btn) {
  await busy(btn, async () => {
    const r = await get(`/api/steward/build/${mid}`);
    if (!r.ok) { flash = { words: r.data.words || WORDS.tryAgain }; return load(); }
    building = { me, pg: r.data, id: mid }; renderBuild(); scrollTo(0, 0);
  });
}
function renderBuild() {
  const { me, pg, id } = building;
  const done = (words) => { building = null; flash = { words, ok: true }; load(); };
  app.replaceChildren(h("h1", {}, WORDS.stewardTitle),
    pageForm(me, pg, { team: { ministryId: id }, onDone: done, onCancel: () => { building = null; load(); } }));
}
/* the verified ministries, and where each one's website stands */
function buildList(list, me) {
  if (!list.length) return [h("div", { class: "card" }, h("p", {}, WORDS.teamBuildNone))];
  return [h("div", { class: "card", "data-build-list": "" }, h("ul", { class: "build-list" }, list.map((m) => {
    const st = !m.page ? WORDS.teamPageNone : m.page.has_live ? WORDS.teamPageLive : m.page.state === "waiting" ? WORDS.teamPageWaiting : WORDS.teamPageDraft;
    return h("li", { "data-build": m.id },
      h("span", { class: "grow" }, h("strong", {}, m.name), h("span", { class: "quiet" }, ` ${m.city}, ${m.state} · ${st}`)),
      m.page && m.page.has_live ? h("a", { class: "btn ghost small", href: "/m/" + m.page.slug }, WORDS.teamBuildOpen) : null,
      h("button", { class: "btn small", type: "button", "data-act": "build", on: { click: (ev) => startBuild(me, m.id, ev.currentTarget) } }, m.page ? WORDS.teamBuildEdit : WORDS.teamBuildStart));
  })))];
}

function render(q, ministries = [], me = {}) {
  const parts = [h("h1", {}, WORDS.stewardTitle), h("p", { class: "lead" }, WORDS.stewardLead)];
  const waiting = q.ministries.length + q.posts.length + (q.pages || []).length + (q.reports || []).length + (q.verify.requested || []).length;
  if (waiting) parts.push(h("p", { class: "count", "data-waiting": waiting }, waitingCount(waiting)));
  if (flash) { parts.push(msg(flash.words, flash.ok ? "ok" : undefined)); flash = null; }
  if (!q.ministries.length && !q.posts.length && !(q.pages || []).length && !(q.reports || []).length) parts.push(h("div", { class: "empty card compact" }, h("h2", {}, WORDS.stewardEmptyTitle), h("p", {}, WORDS.stewardEmpty)));
  if ((q.reports || []).length) parts.push(h("h2", {}, "Reports"), ...q.reports.map(reportCard));
  if (q.ministries.length) parts.push(h("h2", {}, "Ministries"), ...q.ministries.map(ministryCard));
  if ((q.pages || []).length) parts.push(h("h2", {}, WORDS.stewardPages), ...q.pages.map(pageCard));
  if (q.posts.length) parts.push(h("h2", {}, "Posts"), ...q.posts.map(postCard));
  if ((q.verify.requested || []).length) parts.push(h("h2", {}, WORDS.verifyQueueHead), h("p", { class: "help" }, WORDS.verifyQueueHelp), ...q.verify.requested.map(verifyCard));
  if ((q.verify.verified || []).length) parts.push(h("details", { class: "fold" }, h("summary", {}, `${WORDS.verifiedListHead} (${q.verify.verified.length})`), h("div", { class: "fold-body" }, q.verify.verified.map(verifiedRow))));
  parts.push(h("h2", { id: "build" }, WORDS.teamBuildHead), h("p", { class: "lead" }, WORDS.teamBuildLead), ...buildList(ministries, me));
  parts.push(h("h2", {}, WORDS.teamTitle), stewardsCard(q.stewards));
  parts.push(h("p", {}, h("a", { href: "/me" }, "Back to my ministry")));
  app.replaceChildren(...parts);
}

/* a ministry asks for the badge: a person checks the papers against a public record, then writes what they checked (the public reads it) */
function verifyCard(m) {
  const checked = text("checked", "", { max: 300 }), note = area("note", "", 1000), out = h("div", { class: "out" });
  const go = async (btn, decision) => {
    out.replaceChildren();
    await busy(btn, async () => {
      const r = await post(`/api/steward/verify/${m.id}`, { decision, checked: checked.value, note: note.value });
      if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
      flash = { words: decision === "verify" ? WORDS.verifyGranted : WORDS.verifyNotYet, ok: true }; load();
    });
  };
  return h("div", { class: "card", "data-verify": m.id },
    h("h3", {}, m.name), h("p", { class: "when" }, `${placeWords(m.city, m.state, m.country)} · asked ${dateWords(m.asked_at)}`),
    h("dl", { class: "kv" }, h("dt", {}, "On paper"), h("dd", {}, verifyFormLabel(m.form)), h("dt", {}, "Number"), h("dd", {}, m.number || "None given"),
      m.website ? [h("dt", {}, "Website"), h("dd", {}, m.website)] : null, h("dt", {}, "Contact"), h("dd", {}, `${m.contact_name} · ${m.contact_email}`)),
    m.message ? h("p", { class: "words" }, m.message) : null,
    h("p", { class: "help" }, WORDS.verifyHowTo),
    field(WORDS.verifyChecked, checked, WORDS.verifyCheckedHelp),
    field(WORDS.verifyNote, note, WORDS.verifyNoteHelp),
    out,
    h("p", { class: "row" }, h("button", { class: "btn", type: "button", on: { click: (ev) => go(ev.currentTarget, "verify") } }, WORDS.verifyGrant),
      h("button", { class: "btn ghost", type: "button", on: { click: (ev) => go(ev.currentTarget, "not_yet") } }, WORDS.verifyNotYetBtn)));
}
function verifiedRow(m) {
  const note = area("note", "", 1000), out = h("div", { class: "out" });
  return h("div", { class: "card" }, h("h3", {}, m.name), h("p", { class: "when" }, `Verified ${dateWords(m.verified_at)} · ${m.checked}`),
    field(WORDS.verifyRemoveNote, note), out,
    h("p", {}, h("button", { class: "btn ghost small", type: "button", on: { click: async (ev) => { out.replaceChildren(); await busy(ev.currentTarget, async () => {
      const r = await post(`/api/steward/verify/${m.id}`, { decision: "not_yet", note: note.value });
      if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
      flash = { words: WORDS.verifyRemoved, ok: true }; load(); }); } } }, WORDS.verifyRemove)));
}

/* approve, or send back with a note */
function decide(kind, id) {
  const note = area("note", "", 1000);
  const noteField = field(WORDS.sendBackNote, note, WORDS.sendBackNoteHelp);
  noteField.hidden = true;
  const out = h("div", { class: "out" });
  const go = async (btn, decision) => {
    out.replaceChildren();
    await busy(btn, async () => {
      const r = await post(`/api/steward/${kind}/${id}/review`, { decision, note: note.value });
      if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
      flash = { words: decision === "approve" ? "Approved." : "Sent back with your note.", ok: true };
      load();
    });
  };
  const back = h("button", { class: "btn ghost", type: "button" }, WORDS.sendBack);
  back.addEventListener("click", () => { if (noteField.hidden) { noteField.hidden = false; note.focus(); back.textContent = WORDS.sendBack + " with this note"; } else go(back, "send_back"); });
  const ok = h("button", { class: "btn", type: "button", on: { click: (ev) => go(ev.currentTarget, "approve") } }, WORDS.approve);
  return h("div", {}, noteField, out, h("p", { class: "row" }, ok, back));
}

/* a report: read it, then close the post or keep it, with a note for the record. Nothing was hidden while it waited. */
function reportCard(r) {
  const note = area("note", "", 1000);
  const noteField = field(WORDS.reportDecideNote, note, WORDS.reportDecideHelp);
  const out = h("div", { class: "out" });
  const go = async (btn, action) => {
    out.replaceChildren();
    await busy(btn, async () => {
      const x = await post(`/api/steward/reports/${r.id}/resolve`, { action, note: note.value });
      if (!x.ok) return out.replaceChildren(msg(x.data.words || WORDS.tryAgain));
      flash = { words: action === "close" ? "The post is closed. Its poster can read your note." : "Kept. The post stays on the board.", ok: true };
      load();
    });
  };
  return h("div", { class: "card", "data-report": r.id },
    h("h3", {}, r.post_title), h("p", { class: "who" }, `${r.ministry}`),
    h("p", {}, h("strong", {}, REPORT_REASONS[r.reason] || r.reason), r.email ? ` · they gave this email: ${r.email}` : " · they gave no email"),
    r.note ? h("p", { class: "quote" }, r.note) : null,
    h("p", { class: "quiet" }, "The post: "), h("p", { class: "quote" }, r.post_body),
    h("p", {}, h("a", { href: "/board/" + r.post_id }, "Open the post on the board")),
    noteField, out,
    h("p", { class: "row" },
      h("button", { class: "btn", type: "button", on: { click: (ev) => go(ev.currentTarget, "close") } }, WORDS.reportClose),
      h("button", { class: "btn ghost", type: "button", on: { click: (ev) => go(ev.currentTarget, "keep") } }, WORDS.reportKeep)));
}

function ministryCard(m) {
  return h("div", { class: "card", "data-ministry": m.id },
    h("h3", {}, m.name), h("p", { class: "when" }, placeWords(m.city, m.state, m.country)),
    h("dl", { class: "kv" },
      h("dt", {}, "What it does"), h("dd", {}, m.about),
      h("dt", {}, "Website"), h("dd", {}, m.website || "None"),
      h("dt", {}, "Contact"), h("dd", {}, `${m.contact_name} · ${m.contact_email}`)),
    decide("ministries", m.id));
}
/* a ministry's page: read every word, every picture and every link, then approve it or send it back */
function pageCard(g) {
  const d = g.draft || {};
  const photos = (d.photos || []).map((p) => h("img", { class: "thumb", src: "/photos/" + p.id, alt: p.alt || "A picture on the page", width: 160, height: 120 }));
  return h("div", { class: "card", "data-page": g.ministry_id },
    h("h3", {}, g.ministry), h("p", { class: "when" }, `${placeWords(g.city, g.state)} · /m/${g.slug} · ${g.is_change ? WORDS.stewardPageChange : WORDS.stewardPageNew}`),
    g.ministry_status !== "public" ? h("p", { class: "msg" }, "This ministry has not been read yet. Read the ministry first, then its page.") : null,
    h("dl", { class: "kv" },
      h("dt", {}, "One line"), h("dd", {}, d.tagline),
      h("dt", {}, "About"), h("dd", {}, d.about),
      h("dt", {}, "Meets"), h("dd", {}, (d.meets || []).length ? (d.meets || []).map((r) => `${r.day}, ${r.time}, ${r.place}`).join(" | ") : "None"),
      h("dt", {}, "Email"), h("dd", {}, d.email || "None"),
      h("dt", {}, "Phone"), h("dd", {}, d.phone || "None"),
      h("dt", {}, "Website"), h("dd", {}, d.website || "None"),
      h("dt", {}, "Link for gifts"), h("dd", {}, d.give_url || "None"),
      h("dt", {}, "Verse"), h("dd", {}, d.verse || "None")),
    photos.length ? h("div", { class: "row" }, photos) : null,
    decide("pages", g.ministry_id));
}

function postCard(p) {
  return h("div", { class: "card", "data-post": p.id },
    h("div", { class: "meta row" }, h("span", { class: "tag " + p.kind }, KIND[p.kind].label), h("span", { class: "cat" }, categoryLabel(p.category))),
    h("h3", {}, p.title),
    h("p", { class: "who" }, `${p.ministry} · ${placeWords(p.city, p.state)}`),
    p.ministry_status !== "public" ? h("p", { class: "msg" }, "This ministry has not been read yet. Read the ministry first, then this post.") : null,
    h("p", { class: "quote" }, p.body),
    h("p", { class: "when" }, `Open until ${dateWords(p.open_until)}`),
    decide("posts", p.id));
}

function stewardsCard(list) {
  const email = text("email", "", { type: "email", max: 254, required: true, mode: "email" });
  const out = h("div", { class: "out" });
  const form = h("form", { novalidate: true }, field(WORDS.stewardAdd, email, WORDS.stewardAddHelp), out, h("p", { class: "row" }, h("button", { class: "btn small", type: "submit" }, WORDS.teamAddButton)));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault(); out.replaceChildren();
    await busy(form.querySelector("button"), async () => {
      const r = await post("/api/steward/stewards", { email: email.value, on: true });
      if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
      flash = { words: WORDS.teamAdded, ok: true }; load();
    });
  });
  return h("div", { class: "card" }, list.map((s) => h("div", { class: "person" }, h("div", { class: "grow" }, s.name && s.name !== s.email ? [h("strong", {}, s.name), ` · ${s.email}`] : h("strong", {}, s.email)))), h("hr"), form);
}

load();
