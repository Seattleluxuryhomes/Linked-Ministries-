#!/usr/bin/env node
/* tests/api-grants-catalog-test.mjs — outside grants a ministry may apply for (migration 0015).
   The public can search the catalog. A signed-in person can try a draft, and that try is not saved.
   Only a person with the grant-queue flag can change the catalog, the queue, or a saved draft.
   With no key the draft is a sample built from the card. With a compatible endpoint set, that endpoint is called first.
   The eight seed rows and their amounts are the list we were given, and nothing else.
   LEXOS_DB_NAME=linkedm_t_<mine> node tests/api-grants-catalog-test.mjs */
import http from "node:http";
import { counter, ownDatabase, startServer, client, signIn } from "./helpers.mjs";
import { checkPage } from "./banned.mjs";
import { routerModel } from "../server/eden-engine.mjs";
import { awardWords } from "../public/js/pure.js";

const T = counter("api-grants-catalog-test"); const { ok } = T;
const db = await ownDatabase("api_grants");
const { pool, asAnon } = await import("../server/db.mjs");
const sql = async (s, p = []) => (await pool.query(s, p)).rows;

const NAMES = [
  "Washington Nonprofits' Youth Initiatives",
  "Community Projects Grant",
  "Charis Fund",
  "Washington Technology-Access Grant for Kids' Tech Lab",
  "Ameriprise",
  "Hitchman",
  "First Federal",
  "Ninety Nine Girlfriends",
];

const chatSeen = [], paidSeen = [];
let chatNext = null, paidNext = null;
function standIn(seen, next) {
  return http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => { b += d; });
    req.on("end", () => {
      let body = null; try { body = JSON.parse(b); } catch (e) { body = null; }
      seen.push({ url: req.url, headers: req.headers, body });
      const a = next();
      res.writeHead(a.status || 200, { "content-type": "application/json" });
      res.end(JSON.stringify(a.json || {}));
    });
  });
}
const chat = standIn(chatSeen, () => chatNext || { status: 500, json: {} });
const paid = standIn(paidSeen, () => paidNext || { status: 500, json: {} });
await new Promise((r) => chat.listen(0, "127.0.0.1", r));
await new Promise((r) => paid.listen(0, "127.0.0.1", r));
const chatUrl = `http://127.0.0.1:${chat.address().port}/v1`;
const paidUrl = `http://127.0.0.1:${paid.address().port}`;
const ROUTER_KEY = "router-test-key-0123456789abcdef";
const PAID_KEY = "paid-test-key-0123456789abcdef";

const s = await startServer({ url: db.url, env: { EDEN_ROUTER_KEY: "", ANTHROPIC_API_KEY: "", EDEN_LIMIT_HOUR: "1000", EDEN_LIMIT_DAY: "1000" } });
ok(s.up, "the server is up", s.logText().slice(-400));
const anon = client(s.base), sam = client(s.base), pat = client(s.base), lee = client(s.base);
for (const [c, em] of [[sam, "sam@linkedm.example"], [pat, "pat@grants.example"], [lee, "lee@alpha.example"]]) await signIn(c, s, em);
await sql("select lm.make_steward('sam@linkedm.example')");
await sql("select lm.make_grant_admin('pat@grants.example')");

/* ---- the public catalog, soonest first, only the facts we were given ---- */
const list = await anon.get("/api/grants");
ok(list.status === 200 && list.json.total === 8 && list.json.grants.map((g) => g.name).join("|") === NAMES.join("|"), "eight grants, soonest deadline first, in the order we were given", list.json.grants && list.json.grants.map((g) => g.deadline + " " + g.name));
const byName = Object.fromEntries(list.json.grants.map((g) => [g.name, g]));
ok(byName[NAMES[0]].deadline === "2026-12-01" && byName[NAMES[0]].urgent === true && byName[NAMES[0]].max_award_cents == null && byName[NAMES[0]].focus === "youth" && byName[NAMES[0]].eligibility === "" && byName[NAMES[0]].deadline_kind === "due", "the youth grant is due Dec 1, 2026, urgent, and names no amount");
ok(byName[NAMES[1]].deadline === "2026-12-15" && Number(byName[NAMES[1]].max_award_cents) === 2500000 && byName[NAMES[1]].eligibility === "Open to faith-based organizations" && byName[NAMES[1]].focus === "faith", "the community grant is due Dec 15, 2026, up to $25,000, open to faith-based organizations");
ok(byName[NAMES[2]].deadline === "2027-01-10" && byName[NAMES[2]].deadline_kind === "loi" && byName[NAMES[2]].focus === "housing" && byName[NAMES[2]].max_award_cents == null, "Charis Fund is a letter of intent due Jan 10, 2027, for housing, with no amount");
ok(byName[NAMES[3]].deadline === "2027-01-15" && Number(byName[NAMES[3]].max_award_cents) === 4500000 && byName[NAMES[3]].eligibility === "Nonprofits" && byName[NAMES[3]].focus === "tech", "the tech grant is due Jan 15, 2027, up to $45,000, for nonprofits");
ok(byName[NAMES[4]].deadline === "2027-01-15" && byName[NAMES[5]].deadline === "2027-02-28" && byName[NAMES[6]].deadline === "2027-03-02" && byName[NAMES[7]].deadline === "2027-03-21" && byName[NAMES[7]].deadline_kind === "loi", "the other four dates match the list, and the last is a letter of intent");
for (const n of [NAMES[0], NAMES[2], NAMES[4], NAMES[5], NAMES[6], NAMES[7]]) ok(byName[n].max_award_cents == null && byName[n].eligibility === "", n + " has no amount and no extra eligibility", byName[n]);
ok(awardWords(2500000) === "Up to $25,000" && awardWords(4500000) === "Up to $45,000" && awardWords(null) === "", "amounts read as the list wrote them");
ok(!JSON.stringify(list.json).includes("http") && !JSON.stringify(list.json).includes("website"), "the catalog invents no link and no website");

const page = await anon.get("/grants");
const shown = (html, name) => { const i = html.indexOf(name.replace(/'/g, "&#39;")); return i >= 0 ? i : html.indexOf(name); };
ok(page.status === 200 && NAMES.every((n) => shown(page.text, n) >= 0) && page.text.includes("Up to $25,000") && page.text.includes("Up to $45,000") && page.text.includes(">Urgent<") && page.text.includes("A letter of intent is due January 10, 2027.") && page.text.includes("Open to faith-based organizations"), "the page shows the eight names, the two amounts, the urgent tag and the letter-of-intent line");
ok(shown(page.text, NAMES[0]) < shown(page.text, NAMES[1]) && shown(page.text, NAMES[3]) < shown(page.text, NAMES[4]), "the page is in soonest-deadline order, including the two that share a day");
{ const bad = checkPage(page.text, { money: true }); ok(bad.length === 0, "the grant page passes the page rules", bad); }
ok(/Sign in to try a draft/.test(page.text) && !/data-try=/.test(page.text), "a visitor is asked to sign in before a draft, and no draft button is drawn yet");
ok(/method="get"/.test(page.text) && /name="q"/.test(page.text) && /name="focus"/.test(page.text) && /name="by"/.test(page.text), "search and the filters are a plain form");

const youth = await anon.get("/api/grants?q=youth&urgent=1");
ok(youth.json.grants.length === 1 && youth.json.grants[0].name === NAMES[0], "urgent plus the word youth finds the one urgent grant");
const home = await anon.get("/api/grants?q=homeless");
ok(home.json.grants.length === 5 && home.json.grants.every((g) => g.focus === "housing"), "a search for homeless finds the five housing grants and no others", home.json.grants.map((g) => g.name));
const tech = await anon.get("/api/grants?focus=tech");
ok(tech.json.grants.length === 1 && tech.json.grants[0].name === NAMES[3], "the focus filter keeps the tech grant");
const by = await anon.get("/api/grants?by=2026-12-15");
ok(by.json.grants.map((g) => g.name).join("|") === NAMES.slice(0, 2).join("|"), "due by Dec 15, 2026 keeps the first two only");
const loi = await anon.get("/api/grants?kind=loi");
ok(loi.json.grants.map((g) => g.name).join("|") === [NAMES[2], NAMES[7]].join("|"), "the letter-of-intent filter keeps Charis and Ninety Nine Girlfriends");
const faith = await anon.get("/grants?q=faith");
ok(/Community Projects Grant/.test(faith.text) && !/Ameriprise/.test(faith.text), "the page search finds the faith grant and hides the others");
ok((await anon.get("/api/grants?q=%")).json.total === 0, "a search for a percent sign does not match every grant");

/* ---- role split: a visitor, a signed-in person, the team, the grant queue ---- */
ok((await anon.get("/api/grants/queue")).status === 401 && (await anon.post("/api/grants/queue/" + byName[NAMES[0]].id + "/draft", {})).status === 401, "a visitor cannot open the queue or write a saved draft");
ok((await lee.get("/api/grants/queue")).status === 403 && (await sam.get("/api/grants/queue")).status === 403, "a signed-in person, and a person on the team, cannot open the queue");
ok((await pat.get("/api/steward/queue")).status === 403, "a grant-queue person is not on the review team");
ok((await pat.get("/api/me")).json.grant_admin === true && (await sam.get("/api/me")).json.grant_admin === false && (await lee.get("/api/me")).json.steward === false, "the flag is its own flag");
ok((await anon.get("/grants/queue")).status === 200 && /Grant queue/.test((await anon.get("/grants/queue")).text), "the queue page loads, and the script asks who is signed in");
ok(/Disallow: \/grants\/queue/.test((await anon.get("/robots.txt")).text) && /\/grants</.test((await anon.get("/sitemap.xml")).text) && !/grants\/queue/.test((await anon.get("/sitemap.xml")).text), "the catalog is in the sitemap and the queue is kept out of search");
{ let denied = false; try { await asAnon((c) => c.query("select 1 from lm.queue_items")); } catch (e) { denied = /permission denied|42501/.test(String(e.message)); } ok(denied, "the public cannot read the queue table"); }

/* ---- a try is not saved. A queue draft with no key is a sample, and the event holds no words. ---- */
const signed = await pat.get("/grants");
ok(/data-try=/.test(signed.text), "a signed-in person sees the button to try a draft");
const before = (await sql("select status from lm.queue_items q join lm.opportunities o on o.id = q.opportunity_id where o.slug = 'hitchman'"))[0].status;
const trial = await lee.post("/api/grants/" + byName[NAMES[5]].id + "/try", {});
ok(trial.status === 200 && trial.json.sample === true && trial.json.draft && /This sample uses only the card/.test(trial.json.draft.summary) && /not set up yet/.test(trial.json.mark) && !/25000|45,000|\$/.test(JSON.stringify(trial.json.draft)), "a try with no key is a sample from the card, and it invents no amount", trial.json.draft);
ok((await sql("select status from lm.queue_items q join lm.opportunities o on o.id = q.opportunity_id where o.slug = 'hitchman'"))[0].status === before, "the try did not change the queue");

const youthRow = (await sql("select q.id from lm.queue_items q join lm.opportunities o on o.id = q.opportunity_id where o.slug = 'youth-initiatives'"))[0];
const drafted = await pat.post("/api/grants/queue/" + youthRow.id + "/draft", {});
ok(drafted.status === 200 && drafted.json.ok === true && drafted.json.sample === true && drafted.json.status === "needs_review" && /It is marked urgent/.test(drafted.json.draft.summary) && /does not name an amount/.test(drafted.json.draft.close), "the queue writes a sample and moves the row to needs review", drafted.json);
ok((await sql("select status, sample from lm.queue_items where id = $1", [youthRow.id]))[0].sample === true, "the row remembers that the draft is a sample");
const words = "This sample uses only the card";
const ev = await sql("select kind, payload::text as p from lm.events where payload::text ilike '%' || $1 || '%'", [words]);
ok(ev.length === 0, "no event holds the draft's words");
ok((await sql("select payload from lm.events where kind = 'queue.drafted'")).some((e) => e.payload.id === youthRow.id && e.payload.sample === true), "the event names the row and that it was a sample");
ok((await sql("select payload from lm.events where kind = 'eden.call' and payload->>'job' = 'grant_draft' and payload->>'outcome' = 'sample'")).length >= 1, "the writing-helper record names the job and the sample outcome, and not the words");

const community = (await sql("select q.id from lm.queue_items q join lm.opportunities o on o.id = q.opportunity_id where o.slug = 'community-projects'"))[0];
const moneyDraft = await pat.post("/api/grants/queue/" + community.id + "/draft", { note: "We serve one meal a week." });
ok(moneyDraft.json.draft.close === "Up to $25,000." && /Your note is not in this sample/.test(moneyDraft.json.draft.need) && !/one meal a week/.test(JSON.stringify(moneyDraft.json.draft)), "the $25,000 cap is copied from the card, and the note is not pasted into the sample");
const edited = "Blue bowls for the Saturday meal.";
ok((await pat.post("/api/grants/queue/" + community.id + "/sections", { summary: edited, need: "Neighbors are hungry.", plan: "We cook on Saturday.", close: "Up to $25,000." })).json.words === "Saved.", "a person can edit the draft, and the page says saved only after that");
ok((await pat.post("/api/grants/queue/" + community.id + "/status", { status: "submitted" })).status === 409, "a row cannot jump from needs review to submitted");
ok((await pat.post("/api/grants/queue/" + community.id + "/status", { status: "ready" })).json.words === "Marked approved and ready.", "a person marks it approved and ready");
ok((await pat.post("/api/grants/queue/" + community.id + "/status", { status: "submitted" })).json.words === "Marked submitted.", "and then marks it submitted");
ok((await sql("select status, submitted_at is not null as sent from lm.queue_items where id = $1", [community.id]))[0].sent === true, "submitted is a real time, not a label");
const dumped = await sql("select payload::text as p from lm.events");
ok(!dumped.some((e) => e.p.includes("Blue bowls")), "the edited words are not in the record");
const exp = await pat.get("/api/grants/queue/export");
ok(exp.status === 200 && /Blue bowls/.test(exp.text) && /attachment/.test(exp.headers.get("content-disposition") || ""), "the download includes the draft");
ok((await lee.get("/api/grants/queue/export")).status === 403 && (await anon.get("/api/grants/queue/export")).status === 401, "only the grant queue can download drafts");

/* ---- reorder, add a grant with no invented amount, and a danger-to-life note writes nothing ---- */
const q0 = await pat.get("/api/grants/queue");
const last = q0.json.items[q0.json.items.length - 1];
ok((await pat.post("/api/grants/queue/" + last.id + "/move", { dir: -1 })).status === 200, "a row can move up");
const q1 = await pat.get("/api/grants/queue");
ok(q1.json.items[q1.json.items.length - 1].id !== last.id && q1.json.items.some((x) => x.id === last.id), "the queue order changed");
const added = await pat.post("/api/grants", { name: "Neighborhood meals", deadline: "2027-06-01", deadline_kind: "due", focus: "housing", amount: "", eligibility: "", queue: true });
ok(added.status === 201 && added.json.queue_id, "a new grant with no amount is saved and added to the queue", added.json);
const found = await anon.get("/api/grants?q=Neighborhood");
ok(found.json.grants.length === 1 && found.json.grants[0].max_award_cents == null && found.json.grants[0].eligibility === "", "the public list shows it, still with no amount and no extra line");
ok((await pat.post("/api/grants/queue", { opportunity_id: found.json.grants[0].id })).status === 409, "the same grant is not added to the queue twice");
const crisis = await pat.post("/api/grants/queue/" + added.json.queue_id + "/draft", { note: "I want to kill myself" });
ok(crisis.status === 200 && crisis.json.crisis === true && /988/.test(crisis.json.words), "a note about hurting oneself stops the draft and shows 988", crisis.json);
ok((await sql("select status, sections::text as s from lm.queue_items where id = $1", [added.json.queue_id]))[0].status === "queued", "and the row stays queued");
ok(!(await sql("select payload::text as p from lm.events")).some((e) => /kill myself/.test(e.p)), "the note is not in the record");
ok((await lee.post("/api/grants", { name: "Sneaky grant", deadline: "2027-07-01", deadline_kind: "due", focus: "youth" })).status === 403, "a signed-in person cannot add a grant");
ok((await pat.post("/api/grants/admins", { email: "pat@grants.example", on: false })).status === 409, "the last person who manages the queue cannot be taken off");

/* ---- the compatible endpoint is tried first. A failure there uses the other key. No key reaches the browser. ---- */
const s2 = await startServer({ url: db.url, env: { EDEN_ROUTER_KEY: ROUTER_KEY, EDEN_ROUTER_BASE_URL: chatUrl, EDEN_ROUTER_MODEL: "", ANTHROPIC_API_KEY: PAID_KEY, ANTHROPIC_BASE_URL: paidUrl, EDEN_LIMIT_HOUR: "1000", EDEN_LIMIT_DAY: "1000" } });
ok(s2.up, "a server with both keys is up", s2.logText().slice(-300));
const pat2 = client(s2.base); await signIn(pat2, s2, "pat@grants.example");
const fed = (await sql("select q.id from lm.queue_items q join lm.opportunities o on o.id = q.opportunity_id where o.slug = 'first-federal'"))[0];
chatSeen.length = 0; paidSeen.length = 0;
chatNext = { status: 200, json: { choices: [{ message: { role: "assistant", content: JSON.stringify({ summary: "Harbor summary from the card.", need: "Harbor need.", plan: "Harbor plan.", close: "Harbor close." }) }, finish_reason: "stop" }], usage: { prompt_tokens: 11, completion_tokens: 7 } } };
const live = await pat2.post("/api/grants/queue/" + fed.id + "/draft", {});
ok(live.status === 200 && live.json.sample === false && live.json.draft.summary === "Harbor summary from the card." && /Eden wrote this/.test(live.json.mark), "a configured endpoint's draft is saved, and it is not marked as a sample", live.json);
ok(chatSeen.length === 1 && /\/chat\/completions$/.test(chatSeen[0].url) && chatSeen[0].headers.authorization === "Bearer " + ROUTER_KEY && chatSeen[0].body.model === routerModel({}), "the call went to the compatible endpoint, with the server's model and key");
ok(paidSeen.length === 0, "the other key was not used once the first call worked");
ok(!live.text.includes(ROUTER_KEY) && !live.text.includes(PAID_KEY), "neither key is in the answer the browser gets");
ok(!s2.logText().includes(ROUTER_KEY) && !s2.logText().includes(PAID_KEY), "and neither key is in the log");

const nine = (await sql("select q.id from lm.queue_items q join lm.opportunities o on o.id = q.opportunity_id where o.slug = 'ninety-nine-girlfriends'"))[0];
chatSeen.length = 0; paidSeen.length = 0;
chatNext = { status: 429, json: { error: { message: "slow down" } } };
paidNext = { status: 200, json: { content: [{ type: "text", text: JSON.stringify({ summary: "Second summary.", need: "Second need.", plan: "Second plan.", close: "Second close." }) }], stop_reason: "end_turn", usage: { input_tokens: 4, output_tokens: 5 } } };
const fell = await pat2.post("/api/grants/queue/" + nine.id + "/draft", {});
ok(fell.status === 200 && fell.json.draft.summary === "Second summary." && chatSeen.length === 1 && paidSeen.length === 1 && paidSeen[0].url === "/v1/messages", "when the first endpoint is busy, the other key writes the draft", fell.json);
ok(!fell.text.includes(PAID_KEY), "the fallback key is not in the answer");

await s2.stop(); await s.stop();
await new Promise((r) => chat.close(r)); await new Promise((r) => paid.close(r));
await pool.end();
process.exit(T.done());
