# Linked Ministries: working rules

A free board where a ministry posts what it needs (an ask) or what it can give (a give), and another ministry answers. It runs
at linkedm.org. Linked Ministries is a Washington nonprofit being formed (the application for 501(c)(3) recognition is to
follow). It also runs Disciples' Authority (https://www.disciplesauthority.org), a free 24-week discipleship and recovery
program, and plans sober-living housing. The shape of this repository is Behavioral Health's (`Seattleluxuryhomes/cross-univeral`,
`behavioral-health-app/`); the family's charter and decision log live there, and this repository is subordinate to them. When a
requested change conflicts with the charter, the decision log or these rules, stop and present the conflict. Never resolve it
silently.

Founder, 2026-10-18: "So if a ministry wants something or needs something we need a board so that they can ask or they can give."

## Hard rules

1. **Permissions live in the database and the API, never in the screen.** The public reads public posts only, and only the columns
   `migrations/0004_grants.sql` names; a ministry never reads another's drafts, people or answers. A page that hides a field is not a
   permission. Row-level security and the functions in `migrations/` decide; each route is a thin door.
2. **A person approves.** A new ministry and every new post wait for a person on the Linked Ministries team (a staff person; the `steward` flag
   on the person row, set only by SQL or by another person on the team). The team's page is Review (`/review`; `/steward` redirects to it). The poster sees "Waiting for a person at Linked Ministries to read
   it" and never "published" until it is. What the team approved is frozen: its words cannot be changed.
3. **No fake states.** Nothing says sent, saved or received unless it happened. An answer says "Sent to <ministry>" only after the
   mail provider accepted the email, and is a row only after that. With no mail set up, or a provider that refuses, the screen says
   so and nothing is saved.
4. **Every mutation writes an `events` row with a name on it**, from the database, and the row holds ids and field names, never what
   a person wrote (an answer's words are in its own row and in the email, never in the event).
5. **Light only.** A pale ground, white cards, dark words, one gold (#D97706) for lines and small labels. No dark theme, panel or
   sidebar; the only dark fill is a button (and the 44-pixel ink tile of the mark, which is a logo, drawn as an SVG). Never alarmed: no red. `tests/light-test.mjs` fails on any dark surface and on red.
   Founder, 2026-11-12 ("a template that we can give to different ministries ... the only thing that they would have to change are the pictures
   and colors"; asked inside linkedm.org or a separate template, and how wide the colour choice, answered: inside linkedm.org, curated themes):
   a ministry's own page (`/m/<slug>`) and its Bible may wear **one of twelve themes** (`server/themes.mjs`, migration 0012). Each theme is one
   accent with its shades worked out so it keeps every rule above: a pale ground, a pale band, a deep shade that reads at 7 to 1, never red.
   The theme paints only the ministry's own part of the page (`.mpage`); the top bar, the footer and every network page keep the one gold.
   No style attribute: a theme is a class the stylesheet carries (`node tools/make-themes.mjs`).
6. **Plain words**, grade 8 or under, on every public sentence. `lib/plainwords.mjs` reads them in `tests/plainwords-test.mjs`. The one
   named exception is the founder's own line about the nonprofit corporation, which carries a legal name.
7. **No AI except Eden (rule 15: the writing helper, and the questions it answers). No payment processor. No money category. No tracking.** The board moves no money between ministries and says so. Founder,
   2026-10-18 (D: "We are a safe and transparent place to donate money"): Linked Ministries itself takes gifts and makes grants, through a
   ledger built with the door closed (`migrations/0008_giving_ledger.sql`; the founder ruled this over the old "no payments" line, so the
   rule now reads: no processor and no card number is ever in this repository, and the Give button goes to a page that says no
   processor is connected). Founder, 2026-10-18 (asked "Zeffy online, ledger for the public?", answered yes): gifts online go through
   **Zeffy**, which takes the gift and emails the donor's receipt. The only change: with the door open and `ZEFFY_GIVE_URL` set (an https
   address on zeffy.com, checked at boot), the Give page links to that Zeffy form and says Zeffy sends the receipt and that Zeffy's tip can
   be $0. Still no card number, no processor code and no processor key in this repository. A person on the money team writes each Zeffy gift
   into the ledger with the method `zeffy` (migration 0011) so the public sums add up; such a gift gets **no** receipt email from this site,
   so no donor gets two receipts with two numbers (`tests/api-giving-test.mjs`). Founder, 2026-10-30 ("it should say make a donation"): the button is named **Make a donation** (`DONATE` in `server/pages.mjs`), gold, in the top bar and the footer of every page while the giving door is open, and on the giving page, the give page and the front; "donate" and "donation" left the banned list that day. Founder, 2026-10-30 ("Linked Ministries is registered; I just have to
   set up the 501(c)(3)"): the giving door's registration is Linked Ministries' Washington Secretary of State registration (the corporation's UBI and
   the day it was formed); the Charities Program registration is filed when the law asks for it (gifts of $50,000 a year, or anyone paid to raise
   money) and may replace the number then. The public words say "Washington state registration", which is true of either; they never say
   "charitable solicitation registration" for a UBI. Founder, 2026-11-12 ("make it easy for a ministry to set up their 501(c)(3) and Zeffy and start taking donations as quickly as possible"):
   a ministry's **own** Make a donation button shows as soon as a person on the team has read its page with its own link; it does not wait
   for Linked Ministries' giving door (the door governs only Linked Ministries' own gifts). `/take-donations` adds a step on 501(c)(3) status
   (a church most often need not apply; others file Form 1023-EZ or 1023; not legal advice) and the page form links to it. The founder's
   suggested gift of $1,000 from a ministry to Linked Ministries: founder, 2026-11-12, "It's a gift." It is optional and changes nothing:
   a page is free, is read the same way and is shown the same way whether or not a ministry gives. It shows only to a ministry's own
   people on `/me` (never on a public page, in the review queue, or in an email), and only while the giving door is open, linking to
   `/give`. The lawyer's questions in `docs/SUGGESTED-GIFT.md` are still worth asking.
   No CDN, no analytics, no Tailwind CDN, no unpkg, no font host: every face is in `public/fonts`. No inline
   script and no style attribute (the policy allows neither). The two banned phrases about deducting a gift (`tests/banned.mjs` names them) appear nowhere; only once
   `IRS_LETTER_DATE` is set does one sentence, the IRS's own, say a gift may be deducted. No prices or packages: the old page's are in
   `docs/OLD-PAGE.md`; whether a paid tier ever returns is the founder's decision and a lawyer's question first.
8. **An applied migration is never edited.** The next change is the next numbered file. After adding one, run
   `npm run migrations:freeze` in the same commit. The server keeps each file's hash and refuses to start if one moved.
9. **No credentials, keys or real personal information** in the repository, the log or a page. `.env.example` has names only. No
   model names in files, except the one that names Eden's model and its company: `server/eden-engine.mjs` (and `package.json` if a
   package ever names it). `tests/unit-test.mjs` fails if a name is anywhere else.
10. **Every ministry has a lead**; the last lead cannot be removed, demoted or leave. Every post has a ministry and every act a name.
    A record with nobody's name on it becomes the founder's problem.
11. **Names.** The product is "Linked Ministries", linkedm.org. The technology under the founder's other products is named nowhere a
    person can read it. `tests/unit-test.mjs` scans every page and string.
12. **Two lines that never move:** the footer says "Linked Ministries is forming as a Washington nonprofit corporation; its application for
    501(c)(3) recognition is not yet filed." (three facts in `server/words.mjs` build it and the status line on /giving and the receipt:
    `FORMED`, `APPLIED_501C3`, `IRS_LETTER_DATE`; a developer flips each on the day it is true), and every page says
    "If someone is in danger, call 911. If someone is thinking of hurting themselves, call or text 988."
13. **Legal exposure, audited 2026-10-18.** `/terms` and `/privacy` are drafts a lawyer has not read and say so at the top (`server/legal.mjs`).
    Nothing anywhere claims 501(c)(3) status or says a gift is deductible (the footer's line and the /giving status line, both built in
    `server/words.mjs` from what is true that day, are the only places that name the application); nothing is set beside another company's name; every post carries the stay-safe line and a Report link; a report
    saves, emails the Linked Ministries team, and hides nothing until a person on the team acts; a person can download and delete their own data; every email says who
    sent it and why and sells nothing. `tests/banned.mjs` and `tests/unit-test.mjs` hold each of these.
14. **Money is a record, and a person approves it.** Gifts, board votes and receipts are only ever added to; a mistake is a new row that
    points at the old one. A grant needs two different named people on the money team and the board's vote by name (a CHECK on the table, not a screen).
    No event holds a donor's name, an email, a note or a board member. The public reads sums of the rows, never a donor. The money team (the `treasurer` flag, page Donations at `/donations`, also `/money`; `/treasury` redirects to it) is the Linked Ministries team with one more flag. `tests/db-giving-test.mjs` holds each of these.
15. **Eden is a writing helper, and answers questions (founder ruling, 2026-12-08, below); nothing more.** Founder, 2026-10-18: "needs to be a glowing orb on the side that can move around", and then, on
    whether it belongs on every page, "Let's try it". Eden is a glowing orange orb fixed to the side of **every page, public ones included**
    (it was the signed-in pages only: /me, the page form, /money). A person can drag it, it slides to the nearest edge, it wanders slowly on
    its own and holds still for a person, and it never moves for less motion (`public/js/eden.js`, `eden-place.js`, `eden-orb.js`, `orb.js`;
    `tests/browser-orb-test.mjs`). Before sign-in the orb makes no call to Eden or to anyone for it: tapping it shows words only (who Eden is,
    what she never does, the 911 and 988 line) and a "Join the network" button. After sign-in the panel is the writing helper, anywhere (founder,
    2026-10-18: "tap the orb anywhere while signed in, say what you want, she writes it"): with no form open it is one box, "Say what to
    draft", a Draft button and the 911 and 988 line; inside a form (/me, the page form, /money) the same box sits above the form's own
    writing. The page sends only `{ job: "freeform", fields: { words } }`; the server's own short classifier (part of the server prompt,
    offered only the kinds the person's role may have, and checked again after) chooses ask, give, grant letter or thank-you, and the
    existing per-job prompt and rules write the draft. The answer carries the kind and the draft. "Use this in a new ask" or "...give" opens
    the form on /me with the draft in it (not saved; it never replaces words a person typed); "Copy letter" copies a letter. One call to the
    route is one record (job `freeform`) and counts once toward the eight an hour and forty a day. Its prompt and its key live in the server; a client sends a job name and fields, never a prompt. Danger-to-life words
    stop the call and show 911 and 988. Nothing Eden writes is saved or sent until the person presses the form's own Save or Send, and
    every draft says "Eden wrote this; read it before you use it." Scripture is only ever an exact verse from `server/scripture.mjs` by
    its key. No legal, tax or medical advice. One event per call, with token counts and never a word. `tests/eden-test.mjs` holds each.
    **Ask Eden (founder, 2026-12-08: "Eden should be able to answer questions on linked ministry as well"; asked what and who, answered "The
    site and the Bible" and "Anyone, with a daily limit").** This changes the line above that a visitor's orb "makes no call": opening the
    panel still calls nothing, but its first box is "Ask Eden", and pressing Ask sends `{ question, history }` (the last four turns) to
    `/api/eden/ask`, which needs no sign-in. The rules live in `server/eden-ask.mjs`: danger-to-life words first (911 and 988, no model); a
    question about status, taxes or deductions gets `statusLine` and `deductibleAnswer` from `server/words.mjs`, never the model (rule 13), and
    Eden is never told the corporation's status; site questions are answered only from `facts()`, built from what is true today (whether
    giving is open included), and otherwise "I don't know" and the page to read; Bible questions name chapter and verse and quote only the
    King James Version, and the server checks every reference against `data/bible/en-kjv` and every quotation of six words or more against
    the verses the answer names, holding back the whole answer on a miss; an answer that talks about taxes or 501(c)(3) is held back whole;
    no markdown reaches the page. Never lie: "I don't know" over a guess, and Eden says it is not a person. Limits: a visitor
    `EDEN_ASK_GUEST_DAY` a day from one address (5) and `EDEN_ASK_GUEST_TOTAL` across all visitors (400); a signed-in person `EDEN_ASK_DAY` (40).
    A visitor has no name for an events row (rule 4), so each call is one server log line with the outcome and token counts, never a word.
    The answer card has a Copy button. The writing helper above is unchanged. `tests/eden-test.mjs` holds each.
16. **A new database function gets no grant until it needs one.** Postgres lets everyone run a new function: revoke it from public, anon and
    authenticated in the same migration, and grant only what a signed-in person needs (0004's blanket revoke covered only what existed then).
    Whatever reads a contact address, or erases a person, runs on the service connection alone.

## Ministries in any country, and the list of them (migration 0012)

Founder, 2026-11-22: "we need to have a place where these countries and Ministries can showcase their websites and their need lists."
A ministry has a `country` (ISO two-letter code, `COUNTRIES` in `public/js/pure.js`, 'US' for every ministry that was already here). A US
ministry still chooses its state; anywhere else the state is empty and the city says where (`placeWords`: "Lagos, Nigeria"). Changing the
country sends a public ministry back to be read. `/ministries` (in the top bar and the footer) lists every public ministry by country with
its page, what it needs now (`lm.asks_public`) and its own donation link while the giving door is open (`lm.directory_public`); a ministry's
page lists "What we need now". The board filters by country. Tests: `tests/api-countries-test.mjs`.

## The profile, the Verified badge and the guide (migration 0013)

Founder, 2026-11-22: "we are the LinkedIn for Ministry ... who's the leader and what they stand for, basic information, denomination ... from
just started to pending to all the way to verified. Like Instagram without paying." The **profile** (leader's name, role and a few lines; what we
stand for; what we believe; church family; year started; who we serve; languages; up to six things the ministry does from `FOCUS`) lives in the page's
own copy, so a person on the team reads it with the rest of the page (rule 2). The **ladder** on My ministry: Joined -> Read by a person -> Papers
sent -> Verified. A lead asks (`lm.verify_request`: the kind of body on paper, the number on its papers, a note); **a person on the team decides**
(`lm.verify_decide`), writes what they checked (the public reads that line), cannot decide their own ministry, and can take a badge off with a note.
The number is never public. A new name or country takes the badge off. The badge is free; the page says it means the papers matched a public record
and does not mean Linked Ministries vouches for the work (the terms say the same).
**Open question for the founder:** he asked for papers to be "verified by AI on Eden". Rule 15 keeps Eden a writing helper and rule 2 keeps a person
deciding, so nothing here reads papers with a model. If he rules that Eden may *read* uploaded papers and *suggest* what to check (a person still
decides), that is a new ruling to record here first.
`/start` (also `/setup`) is the plain guide to setting up a ministry on paper: the US (state nonprofit, EIN, bylaws, Form 1023-EZ $275 or 1023 $600,
state charity sign-up, yearly 990), Nigeria (CAC Incorporated Trustees, CAMA 2020 Part F) and anywhere else; every step links to the government's own
page and the page says it is not legal or tax advice. Tests: `tests/api-profile-test.mjs`.

## Four page styles (migration 0014)

Founder, 2026-11-22: "the best website templates for new Ministries." A lead picks a style on the page form (`TEMPLATES` in `public/js/pure.js`):
Classic, Church (when it meets first, a Visit us button), Recovery house (a Need help today card with the phone, the email and the 988 line first),
Mission abroad (what it needs first, with the donation button), Food and mercy (when and where it serves first). A style is only the order of the
same cards (`TEMPLATE_ORDER` in `server/pages.mjs`) and the first button: one gold, light only (rule 5), the ministry's own words. The style is part of
the page's copy, read by a person with the rest (rule 2). 0013's `lm.page_clean` is kept whole as `lm.page_clean_0013`; the new one wraps it.

## A ministry's Bible (migration 0015)

Founder, 2026-11-12: every ministry's page "will have the Bible app ... including the language that they choose to use for the Bible".
`/m/<slug>/bible` is the whole Bible, built on the server, in the one or two languages the ministry chose (King James Version when it chose
none). The rules:

- **The Bible's words, never ours.** Text comes only from `data/bible/<id>.json.gz`, made by `tools/import-bible.mjs` from a source file. The
  tool takes out what is not the text (a cross-reference in brackets, a source's numbering note) and never rewrites a word. Eden never writes
  or chooses Scripture here; rule 15 is unchanged.
- **Only what the licence allows.** This repository is public, so a translation is carried only when its licence lets it be shared:
  public domain, or an open licence such as CC BY-SA, named on every chapter. `data/bible/translations.json` says which; `ready: false`
  means not carried (today: Urdu Geo Version, licence not confirmed; Reina-Valera 1909, waiting for a clean copy). The tool refuses one
  that is not ready, and the unit test fails if its file is in the repository.
- **Never a wrong chapter and verse.** A source with no verse numbers is numbered by place only where each chapter holds the King James
  Version's count; any other chapter is shown without numbers, with a note saying why.
- **Quoted Scripture is not our copy.** `tests/banned.mjs` and `tests/plainwords-test.mjs` leave out what sits inside
  `<blockquote class="scripture">` (the Bible has a Red Sea and a man "not slack"). Each translation's credit line is the plain-words test's
  third named exception.

## Disciples' Authority on a ministry's page, and the Bible's name (migration 0015)

Founder, 2026-12-08: "It needs to be easy to combine it with Disciples' Authority and allow a ministry to rebrand the Bible app." Asked how,
answered "a switch on the page", and on the Bible: "it should say Disciples' Authority, but having the option to rebrand the website is up
to the ministry that's applying."

- **A switch, never a data link.** The page form's "We walk with people through Disciples' Authority" turns on a card on the ministry's
  page that links to disciplesauthority.org with `?from=<slug>`. No member, answer or spiritual data moves between the two apps (Disciples'
  Authority's own Data Constitution is untouched). Disciples' Authority does not read `from` yet; counting who sent a person there is that
  app's own change, under its canon.
- **The Bible says Disciples' Authority.** A ministry's Bible is called "Disciples' Authority Bible" (`BIBLE_NAME_DEFAULT`,
  `server/bible.mjs`) on its pages and its card, unless the ministry gives it a name of its own (1 to 40 letters). The rest of the site is the
  ministry's through its theme and pictures.
- **Templates and themes go together.** 0014's four templates (church, recovery house, mission abroad, food and mercy) set the order of a
  page's cards; a theme (0015) sets its colour. The Bible card and the Disciples' Authority card take their place in every template.

## The team builds a verified ministry's website (migration 0016)

Founder, 2026-12-08: "They have to be verified first but we should be able to build their website based on this template." Asked who builds it,
answered "Both". A ministry starts its own from My ministry ("Start your ministry's website"); a person on the team builds one for any verified
ministry from Review ("Build a ministry's website": the same form, `pageForm` with `team`). `lm.page_save_for` refuses anyone not on the team
and any ministry not verified, runs the same `lm.page_clean`, never changes the ministry's name or city, and "Save and make it public" makes the page
public at once as an approval with the team member's name (`live_by`, and a `page.approved` event marked `built_by_team`). The lead can change
it later from My ministry; that change waits for review as before. A person on the team can see any picture. The front page has a "Start your
ministry's website" card that explains the steps.

## Installable app

The site installs to a phone (founder, 2026-10-18: "Make sure the app is downloadable to a phone"). The pattern is Cross Universal's D-290,
copied (commons.json: `pwa-worker`, `pwa-offline`, `pwa-make`, `pwa-register`). `public/manifest.webmanifest` and the icons are written by
`node tools/make-pwa.mjs` from the existing mark; `public/sw.js` keeps **only the shell** (the stylesheet, the six faces, the mark, the offline
page) and never `/api`, a signed-in page, a picture, a form or a non-GET; `public/offline.html` says plainly that the phone is offline and nothing
was sent. The policy gains one line, `worker-src 'self'`. `public/js/pwa.js` registers the worker; `public/js/install.js` is the one calm card
on `/me` and the signed-in `/join` that asks a person to add the site to a phone (Android: the browser's own event, and "Added" only after
`appinstalled`; iPhone: the two real steps). It never shows on a computer or on a public page. Founder, 2026-10-18: "It should ask until it's done so that it's on the phone." So it shows on **every**
signed-in page view on a phone until the site is actually installed (open as an app: display-mode standalone, or `navigator.standalone`), with no
memory at all: "Not now" closes it for the rest of that page view only (in memory) and it is back on the next page; after `appinstalled` it says
"Added." for that view and the next visit from the installed app is standalone, so it never shows again. On Android it shows only once the browser
has said the site can be installed (`beforeinstallprompt` held); an iPhone sees the two steps every signed-in visit. No script in `public/js` uses
`localStorage`, `sessionStorage` or a cookie, with no named exception (`tests/unit-test.mjs`). The card's words stay calm: showing again is the
founder's call, and the words never guilt. Tests:
`tests/pwa-unit-test.mjs`, `tests/browser-pwa-test.mjs`, `tests/browser-desktop-test.mjs`.

## Copy, never rebuild

Pieces copied from another product are listed in `commons.json`, each with where it came from and its hash (`node tools/commons.mjs`
rewrites it). A copy is the same model, fields, defaults and rulings with only the storage translated. Do not redesign while
copying. Outside code only under a credit-only licence (MIT, BSD, Apache-2.0, ISC); `tests/unit-test.mjs` checks every package that
ships.

## Working

- Run: `npm ci`, a local Postgres 16, then see `README.md`. Test: `npm test` (all) or `npm run test:fast`.
- Use a database of your own (`LEXOS_DB_NAME`, for example `linkedm_<you>`); `tools/db-local.mjs` refuses the name `lexos`. The tests make
  and drop databases named `linkedm_t_*`.
- The server listens on `process.env.PORT || 8080` and says `Linked Ministries listening on :<port>`.
- Deploy: `DEPLOY.md`. Railway reads `railway.json`.
- End substantial work with an honest ship assessment.

## Words a person reads (founder ruling, 2026-10-18)

A person never reads "steward" or "treasurer" or "treasury". The team's review page is **Review** (`/review`; the button on My ministry is
**Review new posts**), the money page is **Donations** (`/donations`; `/money` still answers; the button is **Record donations**. Founder,
2026-10-30: "Open Money sounds absolutely ridiculous"); a steward as a person is "the Linked Ministries team" or "a person at Linked Ministries", a treasurer is "a person on the money
team". Counts read "3 waiting for review". `/steward` and `/treasury` stay as permanent redirects. Code identifiers, the database flags
(`steward`, `treasurer`), `lm.make_steward`, `lm.make_treasurer`, the API paths under `/api/steward` and `/api/treasury`, event kinds and
migrations keep their names. The public giving and receipt sentences keep their meaning exactly. `tests/banned.mjs` fails if the old words reach a page.

## Founder communication rules

- Every command the founder types is **one line**. Join steps with `;` or `&&`. Show each space as `␣` and say how many.
- Steps go in a table, one action per row, with what the screen will show. Call out zero vs letter O and l vs I.
- Never ask for or repeat a password. Real links only, never artifact links. Tables, not prose, for settings and steps.
