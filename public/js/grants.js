/* grants.js — the public grant list. Search is a plain form. This script only tries a draft, and only after a person is signed in.
   The draft is not saved. The button says so by showing the mark the server sent. */
import { h, post, msg } from "/js/common.js";
import { WORDS } from "/js/pure.js";

const PARTS = [["summary", WORDS.grantsSummary], ["need", WORDS.grantsNeed], ["plan", WORDS.grantsPlan], ["close", WORDS.grantsClose]];

function draftView(data) {
  const parts = [h("p", { class: "note" }, data.mark || WORDS.grantsSample)];
  for (const [k, label] of PARTS) if (data.draft && data.draft[k]) parts.push(h("h3", {}, label), h("p", { class: "words" }, data.draft[k]));
  parts.push(h("p", { class: "quiet" }, "This draft was not saved."));
  return parts;
}

for (const btn of document.querySelectorAll("[data-try]")) {
  btn.addEventListener("click", async () => {
    const id = btn.getAttribute("data-try");
    const slot = document.getElementById("try-" + id);
    if (!slot) return;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = WORDS.grantsWriting;
    slot.replaceChildren(msg(WORDS.grantsWriting));
    slot.setAttribute("aria-busy", "true");
    try {
      const r = await post("/api/grants/" + id + "/try", {});
      slot.removeAttribute("aria-busy");
      if (!r.ok || !r.data.ok) return slot.replaceChildren(msg((r.data && r.data.words) || WORDS.tryAgain));
      if (r.data.crisis) return slot.replaceChildren(msg(r.data.words));
      slot.replaceChildren(...draftView(r.data));
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });
}
