/* page.js — the form that makes a ministry's public page (/m/<slug>), used on /me. One form, no code. The page says "public" only
   when the server says so, and "sent" only when the server took it. A picture is checked on the server: this script only sends bytes. */
import { h, get, post, upload, msg, field, text, area, select, stateSelect, busy, values } from "/js/common.js";
import { WORDS, PAGE_STATUS, MEET_DAYS, PAGE_LIMITS, FOCUS, DENOMINATIONS, TEMPLATES } from "/js/pure.js";
import { edenPanel } from "/js/eden.js";

/** how the page is doing, in words, for the lead */
export function pageStatusWords(pg) {
  if (!pg || !pg.exists) return null;
  const live = pg.has_live;
  if (live && pg.state === "approved") return pg.public ? PAGE_STATUS.approved : PAGE_STATUS.ministry_waiting;
  if (live && pg.state === "waiting") return PAGE_STATUS.changes_waiting;
  if (live) return PAGE_STATUS.changes_draft;
  if (pg.state === "waiting") return PAGE_STATUS.waiting;
  if (pg.state === "sent_back") return PAGE_STATUS.sent_back;
  return PAGE_STATUS.draft;
}

/** the card on /me: where the page stands, and the way into the form */
export function pageCard(me, pg, { onEdit }) {
  const card = h("div", { class: "card", "data-page-card": "" });
  const words = pageStatusWords(pg);
  if (!pg.exists) {
    card.append(h("p", {}, WORDS.pageLead));
    card.append(me.lead ? h("p", { class: "row" }, h("button", { class: "btn", type: "button", "data-act": "page-start", on: { click: onEdit } }, WORDS.pageStart)) : h("p", { class: "quiet" }, "Only a lead can make the page."));
    return card;
  }
  card.append(msg(words, pg.public && pg.state === "approved" ? "ok" : undefined));
  if (pg.state === "sent_back" && pg.review_note) card.append(h("p", { class: "msg" }, h("strong", {}, "Their note: "), pg.review_note));
  card.append(h("p", { class: "row" },
    h("a", { class: "btn ghost small", href: "/m/" + pg.slug, "data-act": "page-view" }, pg.public ? "Open your public page" : WORDS.pageView),
    me.lead ? h("button", { class: "btn small", type: "button", "data-act": "page-edit", on: { click: onEdit } }, WORDS.pageEdit) : null));
  card.append(h("p", { class: "quiet" }, `linkedm.org/m/${pg.slug}`));
  return card;
}

function meetRow(r = {}) {
  const day = select("day", MEET_DAYS.map((d) => [d, d]), r.day || "", "Day");
  const time = text("time", r.time || "", { max: 30, placeholder: "6:30 pm" });
  const place = text("place", r.place || "", { max: 120, placeholder: "Where" });
  const row = h("div", { class: "meetrow", "data-meet": "" },
    h("div", { class: "field" }, h("label", {}, WORDS.pageDay), day), h("div", { class: "field" }, h("label", {}, WORDS.pageTime), time), h("div", { class: "field grow" }, h("label", {}, WORDS.pagePlace), place),
    h("button", { class: "link", type: "button", "aria-label": WORDS.pageRemoveRow, on: { click: () => row.remove() } }, "Remove"));
  row.read = () => ({ day: day.value, time: time.value, place: place.value });
  return row;
}

/** the form. `pg` is GET /api/page; onDone(words) is called after the server took it. */
export function pageForm(me, pg, { onDone, onCancel, team = null }) {
  /* team: { ministryId } when a person at Linked Ministries builds a verified ministry's website for it (0014). The same form and the
     same rules; the ministry's name and city stay its own, and "Save and make it public" makes the page public at once. */
  const d = pg.draft || {}, m = pg.ministry || me.ministry;
  const base = team ? `/api/steward/build/${team.ministryId}` : "/api/page";
  const photos = (d.photos || []).map((p) => ({ id: p.id, alt: p.alt || "" }));
  const photoBox = h("div", { class: "photos", "data-photos": "" });
  const out = h("div", { class: "out" });
  const drawPhotos = () => photoBox.replaceChildren(...photos.map((p, i) => h("div", { class: "photo-edit" },
    h("img", { src: "/photos/" + p.id, alt: p.alt || "A picture you added", width: 160, height: 120 }),
    field(WORDS.pagePhotoAlt, text("alt" + i, p.alt, { max: 160 }), null, "grow"),
    h("button", { class: "link", type: "button", "aria-label": WORDS.pagePhotoRemove, on: { click: () => { const cur = readPhotos(); cur.splice(i, 1); photos.splice(0, photos.length, ...cur); drawPhotos(); } } }, "Remove"))));
  /* the alt boxes write back into the list when the form is read */
  const readPhotos = () => photos.map((p, i) => { const el = photoBox.querySelectorAll("input[type=text]")[i]; return { id: p.id, alt: el ? el.value : p.alt }; });
  drawPhotos();
  const file = h("input", { type: "file", accept: "image/jpeg,image/png", id: "page-photo-file", "data-act": "photo-file" });
  file.addEventListener("change", async () => {
    const f = file.files && file.files[0]; if (!f) return;
    out.replaceChildren();
    if (photos.length >= PAGE_LIMITS.photos) { out.replaceChildren(msg(WORDS.pagePhotosFull)); file.value = ""; return; }
    if (f.size > PAGE_LIMITS.photoBytes) { out.replaceChildren(msg("That picture is bigger than 1.5 MB. Choose a smaller one.")); file.value = ""; return; }
    const r = await upload(base + "/photos", f);
    file.value = "";
    if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
    photos.splice(0, photos.length, ...readPhotos(), { id: r.data.id, alt: "" }); drawPhotos();
  });
  const meetBox = h("div", { class: "meets-edit", "data-meets": "" });
  const rows = (d.meets && d.meets.length ? d.meets : []).map(meetRow);
  rows.forEach((r) => meetBox.append(r));
  const addRow = h("button", { class: "btn ghost small", type: "button", "data-act": "meet-add", on: { click: () => { if (meetBox.children.length >= PAGE_LIMITS.meets) return; meetBox.append(meetRow({})); } } }, WORDS.pageAddRow);

  const slugLocked = !!pg.slug_locked;
  const slug = text("slug", pg.slug || pg.suggested_slug || "", { max: 60 });
  if (slugLocked) slug.disabled = true;
  const verseSel = select("verse", (pg.verses || []).map((v) => [v.key, `${v.ref}: ${v.text.slice(0, 48)}...`]), d.verse || "", WORDS.pageVerseNone);
  /* 0012: the page's colour, one of twelve, shown as a ring of that colour (a class the stylesheet knows: no style attribute) */
  const theme = d.theme || "gold";
  const look = h("fieldset", { class: "themes", "data-themes": "" }, h("legend", { class: "sr" }, WORDS.pageLook),
    (pg.themes || []).map((t) => h("label", { class: "theme-pick theme-" + t.key },
      h("input", { type: "radio", name: "theme", value: t.key, checked: t.key === theme }), h("span", { class: "swatch", "aria-hidden": "true" }), h("span", {}, t.name))));
  /* 0012: the Bible, in one language or two; the first is the one it opens in */
  const bibles = pg.bibles || [], chosenBible = d.bible || [];
  const bibleOpts = bibles.map((b) => [b.id, `${b.native} · ${b.language} · ${b.name}`]);
  const bibleFirst = select("bible_first", bibleOpts, chosenBible[0] || (bibles[0] && bibles[0].id) || "");
  const bibleSecond = select("bible_second", bibleOpts, chosenBible[1] || "", WORDS.pageBibleNone);
  /* 0013: the Bible's own name (empty keeps "Disciples' Authority Bible"), and the Disciples' Authority card */
  const bibleNameBox = text("bible_name", d.bible_name || "", { max: 40, placeholder: "Disciples' Authority Bible" });
  const daBox = h("input", { type: "checkbox", name: "da", id: "page-da", checked: !!d.da });
  /* the profile (0013): who leads it, what it stands for and believes, its church family, its year, who it serves, what it does */
  const chosen = new Set(Array.isArray(d.focus) ? d.focus : []);
  const focusBox = h("div", { class: "chips-pick", role: "group", "aria-label": WORDS.fieldFocus },
    FOCUS.map(([k, label]) => { const cb = h("input", { type: "checkbox", value: k, "data-focus": "" }); cb.checked = chosen.has(k);
      cb.addEventListener("change", () => { const on = focusBox.querySelectorAll("[data-focus]:checked"); if (on.length > 6) cb.checked = false; });
      return h("label", { class: "pick" }, cb, h("span", {}, label)); }));
  const denom = text("denomination", d.denomination, { max: 80 }); denom.setAttribute("list", "denoms");
  const founded = text("founded", d.founded, { max: 4, mode: "numeric" });
  const profile = h("div", { class: "profile-block", "data-profile": "" },
    h("h4", {}, WORDS.profileHead), h("p", { class: "help" }, WORDS.profileHelp),
    h("div", { class: "formgrid" },
      field(WORDS.fieldLeaderName, text("leader_name", d.leader_name, { max: 120, auto: "name" })),
      field(WORDS.fieldLeaderRole, text("leader_role", d.leader_role, { max: 60 }), WORDS.fieldLeaderRoleHelp),
      field(WORDS.fieldLeaderBio, area("leader_bio", d.leader_bio, 800), null, "full"),
      field(WORDS.fieldMission, area("mission", d.mission, 300), WORDS.fieldMissionHelp, "full"),
      field(WORDS.fieldBeliefs, area("beliefs", d.beliefs, 2000), WORDS.fieldBeliefsHelp, "full"),
      field(WORDS.fieldDenomination, denom, WORDS.fieldDenominationHelp),
      field(WORDS.fieldFounded, founded),
      field(WORDS.fieldServes, text("serves", d.serves, { max: 160 }), WORDS.fieldServesHelp),
      field(WORDS.fieldLanguages, text("languages", d.languages, { max: 160 }))),
    h("datalist", { id: "denoms" }, DENOMINATIONS.map((x) => h("option", { value: x }))),
    h("div", { class: "field" }, h("p", { class: "label-like" }, WORDS.fieldFocus), h("p", { class: "help" }, WORDS.fieldFocusHelp), focusBox));
  /* the page style (0014): four cards to pick from, the whole card is the target */
  const styleBox = h("div", { class: "styles", role: "radiogroup", "aria-label": WORDS.templateHead },
    TEMPLATES.map(([k, label, blurb]) => { const r = h("input", { type: "radio", name: "template", value: k }); r.checked = (d.template || "") === k;
      return h("label", { class: "style-pick" }, r, h("span", { class: "style-name" }, label), h("span", { class: "style-blurb" }, blurb)); }));
  const styles = h("div", { class: "field", "data-styles": "" }, h("h4", {}, WORDS.templateHead), h("p", { class: "help" }, WORDS.templateHelp), styleBox);
  const form = h("form", { class: "card formcard", novalidate: true, "data-page-form": "" },
    h("h3", {}, team ? `${WORDS.teamBuildTitle} ${m.name}` : WORDS.pageTitle),
    h("p", { class: "note" }, team ? WORDS.teamBuildNote : WORDS.pageNameNote),
    h("div", { class: "formgrid" },
      field(WORDS.fieldName, text("name", m.name, { max: 120, required: true, auto: "organization" })),
      h("div", { class: "field" }),
      field(WORDS.fieldCity, text("city", m.city, { max: 80, required: true, auto: "address-level2" })),
      (me.ministry && me.ministry.country && me.ministry.country !== "US") ? h("input", { type: "hidden", name: "state", value: "" }) : field(WORDS.fieldState, stateSelect(m.state)),
      field(WORDS.pageTagline, text("tagline", d.tagline, { max: 140, required: true }), WORDS.pageTaglineHelp, "full"),
      field(WORDS.pageAbout, area("about", d.about, 3000), WORDS.pageAboutHelp, "full")),
    styles,
    profile,
    h("h4", {}, WORDS.pageMeets), h("p", { class: "help" }, WORDS.pageMeetsHelp), meetBox, h("p", {}, addRow),
    h("h4", {}, WORDS.pageReach), h("p", { class: "help" }, WORDS.pageReachHelp),
    h("div", { class: "formgrid" },
      field(WORDS.pageEmail, text("email", d.email, { type: "email", max: 254, mode: "email" })),
      field(WORDS.pagePhone, text("phone", d.phone, { type: "tel", max: 30, mode: "tel" })),
      field(WORDS.pageWebsite, text("website", d.website, { type: "url", max: 200, mode: "url", placeholder: "https://" })),
      field(WORDS.pageGive, text("give_url", d.give_url, { type: "url", max: 300, mode: "url", placeholder: "https://" }), WORDS.pageGiveHelp)),
    h("p", {}, h("a", { href: "/take-donations", target: "_blank", rel: "noopener", "data-act": "give-how" }, WORDS.pageGiveHow)),
    h("h4", {}, WORDS.pageLook), h("p", { class: "help" }, WORDS.pageLookHelp), look,
    h("h4", {}, WORDS.pageBible), h("p", { class: "help" }, WORDS.pageBibleHelp),
    h("div", { class: "formgrid" }, field(WORDS.pageBibleFirst, bibleFirst), field(WORDS.pageBibleSecond, bibleSecond)),
    field(WORDS.pageBibleName, bibleNameBox, WORDS.pageBibleNameHelp, "full"),
    h("h4", {}, WORDS.pageDa),
    h("label", { class: "check", for: "page-da" }, daBox, h("span", { class: "tick", "aria-hidden": "true" }), h("span", {}, WORDS.pageDaLabel)), h("p", { class: "help" }, WORDS.pageDaHelp),
    h("h4", {}, WORDS.pagePhotos), h("p", { class: "help" }, WORDS.pagePhotosHelp), photoBox,
    h("div", { class: "field" }, h("label", { for: "page-photo-file" }, WORDS.pagePhotoAdd), file),
    h("div", { class: "formgrid" }, field(WORDS.pageVerse, verseSel), field(WORDS.pageAddress, slug, slugLocked ? WORDS.pageAddressLocked : WORDS.pageAddressHelp)),
    out,
    h("p", { class: "row" },
      h("button", { class: "btn ghost", type: "button", "data-act": "page-save" }, WORDS.pageSave),
      h("button", { class: "btn", type: "submit", "data-act": "page-send" }, team ? WORDS.teamMakePublic : WORDS.pageSend),
      h("button", { class: "link", type: "button", on: { click: onCancel } }, "Cancel")));
  /* Eden: the one line and the about words, from a few words. They go into the form only when the person presses "Use these words"; a verse is only ever one from the list. */
  const eden = edenPanel({ job: "page_words", withVerse: true, getFields: () => { const v = values(form); return { name: v.name, city: v.city, state: v.state, tagline: v.tagline, about: v.about }; },
    onUse: (d, verse) => { form.elements.tagline.value = d.tagline; form.elements.about.value = d.about; if (verse && form.elements.verse) form.elements.verse.value = verse.key; } });
  form.insertBefore(eden, styles);
  if (team) for (const n of ["name", "city", "state", "country"]) if (form.elements[n]) form.elements[n].disabled = true;
  const run = async (btn, submit) => {
    out.replaceChildren();
    await busy(btn, async () => {
      const v = values(form);
      const body = { name: v.name, city: v.city, state: v.state, slug: slugLocked ? undefined : v.slug, tagline: v.tagline, about: v.about, email: v.email, phone: v.phone, website: v.website,
        give_url: v.give_url, verse: v.verse,
        leader_name: v.leader_name, leader_role: v.leader_role, leader_bio: v.leader_bio, mission: v.mission, beliefs: v.beliefs, denomination: v.denomination,
        template: (styleBox.querySelector("input:checked") || {}).value || "",
        founded: v.founded, serves: v.serves, languages: v.languages, focus: [...focusBox.querySelectorAll("[data-focus]:checked")].map((c) => c.value),
        theme: (form.querySelector("input[name=theme]:checked") || {}).value || "",
        bible: [v.bible_first, v.bible_second].filter((x, i, a) => x && a.indexOf(x) === i), bible_name: v.bible_name, da: daBox.checked,
        meets: [...meetBox.querySelectorAll("[data-meet]")].map((r) => r.read()), photos: readPhotos(), submit };
      if (team) { delete body.submit; body.publish = submit; }
      const r = await post(base, body);
      if (!r.ok) return out.replaceChildren(msg(r.data.words || WORDS.tryAgain));
      if (team) return onDone(submit ? `${WORDS.teamNowPublic} linkedm.org/m/${r.data.slug}` : WORDS.teamSaved, r.data);
      onDone(r.data.state === "approved" ? WORDS.pageNoChange : submit ? WORDS.pageSent : WORDS.pageSaved);
    });
  };
  form.addEventListener("submit", (ev) => { ev.preventDefault(); run(form.querySelector("[data-act=page-send]"), true); });
  form.querySelector("[data-act=page-save]").addEventListener("click", (ev) => run(ev.currentTarget, false));
  return form;
}
