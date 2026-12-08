/* me.js — /me: the ministry's own page. Its profile, its posts in every state, the answers it got and sent, its team, and the
   forms to post an ask or a give. A post says "On the board" only when a person at Linked Ministries has read it and the
   server says it is public; until then it says it is waiting. */
import { h, get, post, msg, field, text, area, select, busy, ministryForm, postForm, toSignIn } from "/js/common.js";
import { pageCard, pageForm } from "/js/page.js";
import { edenPanel, onEdenDraft, readHandoff } from "/js/eden.js";
import { installCard } from "/js/install.js";
import { values as formValues } from "/js/common.js";
import { WORDS, KIND, POST_STATUS, MINISTRY_STATUS, CLOSE_REASON, categoryLabel, dateWords, placeWords, VERIFY_FORMS } from "/js/pure.js";

const app = document.getElementById("app");
let flash = null;          // one message shown at the top, from the last thing the person did
let composer = null;       // the post form that is open, if any
let editingProfile = false;
let confirmingDelete = false;
let editingPage = false;
let lastFilled = null;     // the title and words Eden's free box last put in a new form, so a second draft may replace them but never a person's own words

/* Eden's free box: "Use this in a new ask" lands here, on /me or from any other page (the draft arrives after the # and is cleared at once).
   The new form is opened with the draft in it. Nothing is saved: Save and Send are still the form's own. */
const ownWordsInForm = () => {
  const t = document.querySelector("form.formcard input[name=title]"), b = document.querySelector("form.formcard textarea[name=body]");
  if (!t || !b) return false;
  const tv = t.value.trim(), bv = b.value.trim();
  return (tv || bv) && !(lastFilled && tv === lastFilled.title && bv === lastFilled.body);
};
function openWithDraft(p) { lastFilled = { title: p.title.trim(), body: p.body.trim() }; composer = { kind: p.kind, prefill: { title: p.title, body: p.body } }; }
onEdenDraft((p) => { if (ownWordsInForm()) return false; openWithDraft(p); load().then(() => scrollTo(0, 0)); return true; });
{ const handed = readHandoff(location.hash); if (handed) { history.replaceState(null, "", location.pathname + location.search); openWithDraft(handed); } }

let doorOpen = false;   /* Linked Ministries can take gifts: the suggested-gift card shows only then */
async function load() {
  const meR = await get("/api/me");
  if (!meR.ok || !meR.data.signed_in) return toSignIn("/me");
  const me = meR.data;
  if (!me.ministry) return location.assign("/join");
  const [postsR, answersR, teamR, pageR, verifyR, givingR] = await Promise.all([get("/api/my/posts"), get("/api/answers"), get("/api/team"), get("/api/page"), get("/api/verify"), get("/api/giving")]);
  doorOpen = !!(givingR.ok && givingR.data && givingR.data.door_open);
  render(me, postsR.data.posts || [], answersR.data || { received: [], sent: [] }, teamR.data || { people: [], invites: [] }, pageR.data || { exists: false }, verifyR.ok ? verifyR.data : { state: "none" });
}

function say(words, ok) { flash = { words, ok }; }
async function act(button, path, body, okWords) {
  await busy(button, async () => {
    const r = await post(path, body);
    say(r.ok ? okWords : (r.data.words || WORDS.tryAgain), r.ok);
    await load();
  });
}

function render(me, posts, answers, team, pg, vf = { state: "none" }) {
  const m = me.ministry;
  const parts = [];
  parts.push(h("div", { class: "row between" }, h("h1", {}, m.name), h("span", { class: "status" + (m.status === "public" ? " public" : "") }, m.status === "public" ? "Read" : m.status === "sent_back" ? "Sent back" : "Waiting")));
  parts.push(msg(MINISTRY_STATUS[m.status], m.status === "public" ? "ok" : undefined));
  if (m.status === "sent_back" && m.review_note) parts.push(h("p", { class: "msg" }, h("strong", {}, "Their note: "), m.review_note));
  if (flash) { parts.push(msg(flash.words, flash.ok ? "ok" : undefined)); flash = null; }
  if (me.steward) parts.push(h("p", { class: "row" }, h("a", { class: "btn ghost", href: "/review" }, WORDS.stewardOpen), me.treasurer ? h("a", { class: "btn ghost", href: "/donations", "data-act": "treasury" }, WORDS.treasuryOpen) : null));

  /* the one calm card that asks to put the site on a phone (only on a phone, never when it is already an app; it asks on every page until the site is installed) */
  const installHere = h("div", { class: "install-slot" }); parts.push(installHere);
  /* post */
  parts.push(h("div", { class: "row" },
    h("button", { class: "btn", type: "button", on: { click: () => { composer = { kind: "ask" }; load(); } } }, WORDS.postAsk),
    h("button", { class: "btn", type: "button", on: { click: () => { composer = { kind: "give" }; load(); } } }, WORDS.postGive)));
  if (composer) parts.push(composerForm(me, posts, composer));

  /* the ministry's own public page */
  parts.push(h("div", { class: "sectionhead" }, h("h2", {}, WORDS.pageTitle)));
  parts.push(editingPage && me.lead ? pageForm(me, pg, { onDone: (w) => { editingPage = false; say(w, true); load(); }, onCancel: () => { editingPage = false; load(); } }) : pageCard(me, pg, { onEdit: () => { editingPage = true; load().then(() => document.querySelector("[data-page-form]") && document.querySelector("[data-page-form]").scrollIntoView()); } }));
  /* the suggested gift (founder, 2026-11-12: "It's a gift"): optional, after the page exists, never while the page form is open */
  if (doorOpen && pg.exists && !editingPage) parts.push(h("div", { class: "card gift", "data-gift": "" }, h("h3", {}, WORDS.giftTitle), h("p", {}, WORDS.giftBody), h("p", { class: "quiet" }, WORDS.giftSame),
    h("p", {}, h("a", { class: "btn donate small", href: "/give" }, WORDS.giftButton))));

  /* the ladder to the Verified badge (0013) */
  parts.push(h("div", { class: "sectionhead" }, h("h2", {}, WORDS.ladderHead)));
  parts.push(ladderCard(me, vf));

  /* posts */
  parts.push(h("div", { class: "sectionhead" }, h("h2", {}, WORDS.yourPosts), posts.length ? h("span", { class: "count-pill" }, posts.length === 1 ? "1 post" : `${posts.length} posts`) : null));
  const groups = [["draft", "Drafts"], ["waiting", "Waiting to be read"], ["public", "On the board"], ["closed", "Closed"]];
  if (!posts.length) parts.push(h("div", { class: "card" }, h("p", {}, WORDS.noPosts)));
  for (const [status, label] of groups) {
    const list = posts.filter((p) => p.status === status);
    if (!list.length) continue;
    parts.push(h("div", { class: "card", "data-group": status }, h("h3", {}, label), list.map((p) => postRow(me, p))));
  }

  /* answers */
  parts.push(h("div", { class: "sectionhead" }, h("h2", {}, WORDS.answersReceived), answers.received.length ? h("span", { class: "count-pill" }, String(answers.received.length)) : null));
  parts.push(h("div", { class: "card", "data-answers": "received" }, answers.received.length ? answers.received.map(receivedRow) : h("p", {}, WORDS.noAnswersReceived)));
  parts.push(h("div", { class: "sectionhead" }, h("h2", {}, WORDS.answersSent), answers.sent.length ? h("span", { class: "count-pill" }, String(answers.sent.length)) : null));
  parts.push(h("div", { class: "card", "data-answers": "sent" }, answers.sent.length ? answers.sent.map(sentRow) : h("p", {}, WORDS.noAnswersSent)));

  /* the ministry's own page, its team and the person's account: folded away, so the page is short */
  parts.push(h("div", { class: "sectionhead" }, h("h2", {}, "Settings")));
  parts.push(fold("profile", WORDS.mePageTitle, editingProfile && me.lead ? profileForm(me) : profileCard(me)));
  parts.push(fold("team", WORDS.teamTitle, teamCard(me, team)));
  parts.push(fold("account", WORDS.accountTitle, accountCard(me, team)));
  parts.push(h("p", { class: "quiet" }, `${WORDS.signedInAs} ${me.user.email}. `, h("button", { class: "link", type: "button", on: { click: async () => { await post("/api/auth/signout"); location.assign("/"); } } }, WORDS.signOut)));
  app.replaceChildren(...parts);
  installCard(installHere);
}

/* ---- the ladder: Joined -> Read by a person -> Papers sent -> Verified. A person on the team decides the last step, never a machine. ---- */
let askingBadge = false;
function ladderCard(me, vf) {
  const read = me.ministry.status === "public", sent = vf.state === "requested" || vf.state === "verified", verified = vf.state === "verified";
  const step = verified ? 4 : sent ? 3 : read ? 2 : 1;
  const steps = [WORDS.ladderJoined, WORDS.ladderRead, WORDS.ladderSent, WORDS.ladderVerified];
  const card = h("div", { class: "card", "data-ladder": vf.state },
    h("ol", { class: "ladder", "aria-label": WORDS.ladderHead }, steps.map((w, i) => h("li", { class: i + 1 < step ? "done" : i + 1 === step ? "now done" : "", "aria-current": i + 1 === step ? "step" : null }, w))));
  if (verified) { card.append(msg(WORDS.ladderVerifiedNote, "ok")); if (vf.checked) card.append(h("p", { class: "quiet" }, "What the team checked: ", vf.checked)); return card; }
  if (vf.note) card.append(h("p", { class: "msg" }, h("strong", {}, "Their note: "), vf.note));
  if (!read) { card.append(h("p", {}, WORDS.ladderWaitRead)); return card; }
  if (vf.state === "requested") { card.append(msg(WORDS.ladderSentNote, "ok")); return card; }
  card.append(h("p", {}, WORDS.ladderWhy));
  if (!me.lead) return card;
  if (!askingBadge) {
    card.append(h("p", { class: "row" }, h("button", { class: "btn", type: "button", "data-act": "ask-badge", on: { click: () => { askingBadge = true; load(); } } }, WORDS.ladderAsk), h("a", { href: "/start" }, WORDS.ladderGuide)));
    return card;
  }
  const out = h("div", { class: "out" });
  const f = h("form", { class: "formcard", novalidate: true, "data-badge-form": "" },
    field(WORDS.ladderForm, select("form", VERIFY_FORMS, vf.form || "", "Choose one")),
    field(WORDS.ladderNumber, text("number", vf.number, { max: 60 }), WORDS.ladderNumberHelp),
    field(WORDS.ladderMessage, area("message", vf.message, 1000), WORDS.ladderMessageHelp),
    out,
    h("p", { class: "row" }, h("button", { class: "btn", type: "submit" }, WORDS.ladderAsk), h("button", { class: "link", type: "button", on: { click: () => { askingBadge = false; load(); } } }, "Cancel")));
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault(); out.replaceChildren();
    await busy(f.querySelector("button[type=submit]"), async () => {
      const r = await post("/api/verify", formValues(f));
      if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
      askingBadge = false; say(WORDS.ladderSentNote, true); load();
    });
  });
  card.append(f);
  return card;
}

/* a folded section that remembers whether it was open when the page is drawn again */
const opened = new Set();
function fold(key, title, content) {
  const d = h("details", { class: "fold", "data-fold": key }, h("summary", {}, title), h("div", { class: "fold-body" }, content));
  if (opened.has(key) || (key === "profile" && editingProfile)) d.open = true;
  d.addEventListener("toggle", () => { d.open ? opened.add(key) : opened.delete(key); });
  return d;
}

/* ---- the account: a copy of what we hold, and deleting it ------------------------------------------------------------------------ */
function accountCard(me, team) {
  const alone = !team.people || team.people.length <= 1;
  const card = h("div", { class: "card" },
    h("p", { class: "help" }, WORDS.accountDownloadHelp),
    h("p", {}, h("a", { class: "btn ghost", href: "/api/me/export", download: "linked-ministries-my-data.json" }, WORDS.accountDownload)),
    h("hr"));
  if (!confirmingDelete) {
    card.append(h("p", {}, h("button", { class: "btn ghost", type: "button", on: { click: () => { confirmingDelete = true; opened.add("account"); load(); } } }, WORDS.accountDelete)));
    return card;
  }
  const out = h("div", { class: "out" });
  card.append(h("p", { class: "note" }, alone ? WORDS.accountWarnAlone : WORDS.accountWarnTeam), h("p", { class: "note" }, WORDS.accountWarnSent), out,
    h("p", { class: "row" },
      h("button", { class: "btn", type: "button", on: { click: async (ev) => {
        out.replaceChildren();
        await busy(ev.currentTarget, async () => {
          const r = await post("/api/me/delete", { confirm: true });
          if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
          app.replaceChildren(h("h1", {}, "Your account is deleted"), msg(WORDS.accountDone, "ok"), h("p", {}, h("a", { class: "btn", href: "/" }, "Go to the first page")));
        });
      } } }, WORDS.accountSure),
      h("button", { class: "btn ghost", type: "button", on: { click: () => { confirmingDelete = false; load(); } } }, WORDS.accountKeep)));
  return card;
}

/* ---- posts ---------------------------------------------------------------------------------------------------------------- */
function composerForm(me, posts, c) {
  const limits = { today: me.limits.today, max: me.limits.max };
  const editing = c.id ? posts.find((p) => p.id === c.id) : null;
  const done = (words) => { composer = null; say(words, true); load(); };
  const send = async (v, submit) => {
    const r = editing ? await post(`/api/posts/${editing.id}/update`, { ...v, submit }) : await post("/api/posts", { ...v, submit });
    if (!r.ok) return { error: r.data.words || WORDS.tryAgain };
    done(submit ? WORDS.sentToRead : WORDS.draftSaved);
  };
  const pre = c.prefill || null; c.prefill = null;
  const form = postForm({ kind: c.kind, v: editing || pre || {}, ministry: me.ministry, limits, submitLabel: editing ? WORDS.saveChanges : WORDS.saveDraft, onSave: (v) => send(v, false), onSend: (v) => send(v, true) });
  /* Eden: a draft from a few words. It goes into the two fields only when the person presses "Use these words"; Save and Send are still theirs. */
  const eden = edenPanel({ job: "ask_give", getFields: () => { const v = formValues(form); return { kind: v.kind, category: v.category, city: v.city, title: v.title, body: v.body }; },
    onUse: (d) => { form.elements.title.value = d.title; form.elements.body.value = d.body; } });
  form.insertBefore(eden, form.querySelector(".out"));
  if (pre) form.querySelector(".out").append(msg(WORDS.edenUsed, "ok"));
  form.append(h("p", {}, h("button", { class: "link", type: "button", on: { click: () => { composer = null; load(); } } }, "Cancel")));
  return form;
}

function postRow(me, p) {
  const k = KIND[p.kind];
  const closing = p.status === "public" ? ["met", "no_longer_needed"] : ["no_longer_needed"];
  const reason = p.status === "closed" ? ` (${CLOSE_REASON[p.closed_reason] || ""})` : "";
  return h("div", { class: "mine", "data-post": p.id },
    h("div", { class: "meta row" }, h("span", { class: "tag " + p.kind }, k.label), h("span", { class: "cat" }, categoryLabel(p.category))),
    h("h3", {}, p.status === "public" ? h("a", { href: "/board/" + p.id }, p.title) : p.title),
    h("p", {}, h("span", { class: "status" + (p.status === "public" ? " public" : p.status === "closed" ? " closed" : "") }, POST_STATUS[p.status] + reason)),
    p.status === "draft" && p.review_note ? h("p", { class: "msg" }, h("strong", {}, WORDS.sentBackNote + ": "), p.review_note) : null,
    p.status === "closed" && p.closed_reason === "removed" && p.review_note ? h("p", { class: "msg" }, h("strong", {}, WORDS.removedNote + ": "), p.review_note) : null,
    h("p", { class: "when" }, `Open until ${dateWords(p.open_until)}`, p.status === "public" ? ` · ${p.answers} ${p.answers === 1 ? "answer" : "answers"}` : ""),
    p.status !== "closed" ? h("div", { class: "row" },
      p.status === "draft" ? h("button", { class: "btn small ghost", type: "button", on: { click: () => { composer = { kind: p.kind, id: p.id }; load().then(() => scrollTo(0, 0)); } } }, "Edit") : null,
      p.status === "draft" ? h("button", { class: "btn small", type: "button", on: { click: (ev) => act(ev.currentTarget, `/api/posts/${p.id}/submit`, {}, WORDS.sentToRead) } }, WORDS.sendToRead) : null,
      closing.map((why) => h("button", { class: "btn small ghost", type: "button", "aria-label": `${p.status === "draft" ? "Close this draft" : "Close this post"}: ${CLOSE_REASON[why]}`, on: { click: (ev) => act(ev.currentTarget, `/api/posts/${p.id}/close`, { reason: why }, "Closed.") } }, p.status === "public" ? CLOSE_REASON[why] : "Close this post"))) : null);
}

function receivedRow(a) {
  return h("div", { class: "mine" }, h("h3", {}, `${a.from_ministry} (${placeWords(a.from_city, a.from_state)})`),
    h("p", { class: "when" }, `Answered "${a.post_title}" on ${dateWords(a.sent_at)}`),
    h("p", { class: "quote" }, a.words),
    h("p", {}, `Reply to ${a.from_name || "the ministry"}: `, h("a", { href: "mailto:" + a.email }, a.email), a.phone ? ` · ${a.phone}` : ""));
}
function sentRow(a) {
  return h("div", { class: "mine" }, h("h3", {}, a.to_ministry), h("p", { class: "when" }, `${a.kind === "ask" ? "You offered help with" : "You asked about"} "${a.post_title}" on ${dateWords(a.sent_at)}`), h("p", { class: "quote" }, a.words));
}

/* ---- the profile ---------------------------------------------------------------------------------------------------------------- */
function profileCard(me) {
  const m = me.ministry;
  return h("div", { class: "card" },
    h("dl", { class: "kv" },
      h("dt", {}, WORDS.fieldName), h("dd", {}, m.name),
      h("dt", {}, WORDS.fieldCity), h("dd", {}, placeWords(m.city, m.state, m.country)),
      h("dt", {}, WORDS.fieldAbout), h("dd", {}, m.about),
      h("dt", {}, WORDS.fieldWebsite), h("dd", {}, m.website || "None"),
      h("dt", {}, WORDS.fieldContact), h("dd", {}, m.contact_name),
      h("dt", {}, WORDS.fieldContactEmail), h("dd", {}, m.contact_email)),
    me.lead ? h("p", { class: "row" }, h("button", { class: "btn ghost small", type: "button", on: { click: () => { editingProfile = true; load(); } } }, WORDS.profileChange)) : null);
}
function profileForm(me) {
  return ministryForm({
    v: me.ministry, submit: "Save", note: WORDS.publicFields,
    onSubmit: async (v) => {
      const r = await post("/api/ministry/update", v);
      if (!r.ok) return { error: r.data.words || WORDS.tryAgain };
      editingProfile = false; say(r.data.status === "waiting" && me.ministry.status !== "waiting" ? MINISTRY_STATUS.waiting : WORDS.profileSaved, true); load();
    },
  });
}

/* ---- the team ------------------------------------------------------------------------------------------------------------------ */
function teamCard(me, team) {
  const rows = team.people.map((p) => h("div", { class: "person" },
    h("div", { class: "grow" }, h("strong", {}, p.name), ` · ${p.role === "lead" ? "Lead" : "Member"} · ${p.email}`),
    h("div", { class: "row" },
      me.lead && p.user_id !== me.user.id ? h("button", { class: "btn small ghost", type: "button", on: { click: (ev) => act(ev.currentTarget, `/api/team/${p.user_id}/role`, { role: p.role === "lead" ? "member" : "lead" }, "Saved.") } }, p.role === "lead" ? "Make a member" : "Make a lead") : null,
      me.lead && p.user_id !== me.user.id ? h("button", { class: "btn small ghost", type: "button", on: { click: (ev) => act(ev.currentTarget, `/api/team/${p.user_id}/remove`, {}, "Removed.") } }, "Remove") : null,
      p.user_id === me.user.id ? h("button", { class: "btn small ghost", type: "button", on: { click: async (ev) => { await busy(ev.currentTarget, async () => { const r = await post(`/api/team/${p.user_id}/remove`, {}); if (r.ok) return location.assign("/join"); say(r.data.words || WORDS.tryAgain, false); await load(); }); } } }, WORDS.teamLeave) : null)));
  const invites = team.invites.map((i) => h("div", { class: "person" }, h("div", { class: "grow" }, `${i.email} · asked to join`),
    h("button", { class: "btn small ghost", type: "button", on: { click: (ev) => act(ev.currentTarget, `/api/team/invites/${i.id}/withdraw`, {}, "Taken back.") } }, "Take back")));
  const card = h("div", { class: "card" }, rows, invites);
  if (me.lead) {
    const email = text("email", "", { type: "email", max: 254, required: true, auto: "off", mode: "email" });
    const form = h("form", { novalidate: true }, h("hr"), field(WORDS.teamInvite, email, WORDS.teamInviteHelp), h("p", { class: "row" }, h("button", { class: "btn small", type: "submit" }, WORDS.teamInviteSend)));
    form.addEventListener("submit", (ev) => { ev.preventDefault(); act(form.querySelector("button"), "/api/team/invite", { email: email.value }, WORDS.teamInviteSaved); });
    card.append(form);
  }
  return card;
}

load();
