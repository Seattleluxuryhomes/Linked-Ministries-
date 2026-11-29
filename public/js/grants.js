/* grants.js — save a grant, and let a person on the team add or edit one. The list itself is already on the page. */
import { h, get, post, msg, field, text, select, busy, values } from "/js/common.js";
import { GRANT_FOCUS } from "/js/pure.js";

const tools = document.getElementById("grant-tools");
const meR = await get("/api/me");
const me = meR.ok ? meR.data : null;
if (!me || !me.signed_in) {
  /* a visitor can still open every grant and start a project, which asks them to sign in */
} else {
  for (const card of document.querySelectorAll("[data-grant]")) {
    const id = card.getAttribute("data-grant");
    const row = card.querySelector(".row");
    if (!row || row.querySelector("[data-save]")) continue;
    const out = h("span", { class: "out" });
    const b = h("button", { class: "btn ghost small", type: "button", "data-save": "1" }, card.getAttribute("data-saved") === "true" ? "Saved" : "Save this grant");
    b.addEventListener("click", () => busy(b, async () => {
      out.replaceChildren();
      const saving = b.textContent !== "Saved";
      const r = await post(saving ? "/api/grants/save" : "/api/grants/unsave", { id });
      if (!r.ok) { out.append(msg(r.data.words || "Not saved. Try again.")); return; }
      b.textContent = r.data.saved ? "Saved" : "Save this grant";
    }));
    row.append(b, out);
  }
  if (me.steward && tools) tools.append(editor());
}

function editor() {
  let editing = "";
  const form = h("form", { class: "card formcard", id: "grant-form", novalidate: true },
    h("h2", {}, "Add a grant"),
    h("p", { class: "note" }, "Add only what you know. Leave a blank where you do not."),
    h("div", { class: "formgrid" },
      field("Name", text("title", "", { max: 200, required: true })),
      field("Funder, if you know it", text("funder", "", { max: 160 })),
      field("Due date", text("deadline", "", { type: "date" })),
      field("Due, in words", text("deadline_note", "", { max: 160 })),
      field("Award, in their words", text("award_note", "", { max: 80 })),
      field("Focus", select("focus", GRANT_FOCUS, "", "No focus")),
      field("Who can apply", text("eligibility", "", { max: 300 }), null, "full"),
      field("What they ask for", areaSafe(), null, "full"),
      field("Official page", text("official_url", "", { type: "url", max: 300, placeholder: "https://" })),
      h("label", { class: "checkline" }, h("input", { type: "checkbox", name: "urgent" }), " Urgent priority")),
    h("div", { class: "out" }),
    h("p", { class: "row" }, h("button", { class: "btn", type: "submit" }, "Save grant")));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const out = form.querySelector(".out"); const btn = form.querySelector("button[type=submit]");
    out.replaceChildren();
    const body = values(form);
    body.requirements = form.elements.requirements.value;
    body.urgent = form.elements.urgent.checked;
    if (editing) body.id = editing;
    await busy(btn, async () => {
      const r = await post("/api/grants", body);
      if (!r.ok) { out.append(msg(r.data.words || "Not saved. Try again.")); return; }
      location.assign("/grants/" + r.data.id);
    });
  });
  return form;
}
function areaSafe() {
  const t = h("textarea", { name: "requirements", maxlength: "800" });
  return t;
}
