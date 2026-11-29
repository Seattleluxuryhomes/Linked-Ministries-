/* projects.js — folders for grant projects. List or grid, search, a path of links, and one project you can write,
   save, and fill with files. "Saved" is shown only after the server says the save landed. */
import { h, get, post, msg, field, text, select, busy } from "/js/common.js";
import { installCard } from "/js/install.js";
import { APP_STATUS, GRANT_FOCUS } from "/js/pure.js";

const app = document.getElementById("app");
const place = (...nodes) => app.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false));
const params = new URLSearchParams(location.search);
const seg = location.pathname.split("/").filter(Boolean);
const projectId = seg[0] === "projects" && seg[1] ? seg[1] : "";
const from = params.get("from") || "";
const q = params.get("q") || "";

const crumb = (...items) => {
  const nav = h("nav", { class: "crumbs", "aria-label": "Where you are" });
  items.forEach((it, i) => {
    if (i) nav.append(h("span", { class: "quiet", "aria-hidden": "true" }, " / "));
    nav.append(it.href ? h("a", { href: it.href }, it.text) : h("span", {}, it.text));
  });
  return nav;
};
const signIn = () => {
  const next = location.pathname + location.search;
  place(h("h1", {}, "Projects"), h("p", { class: "lead" }, "Sign in to start a project, save a grant, or open your files."), h("p", {}, h("a", { class: "btn", href: "/join?next=" + encodeURIComponent(next) }, "Sign in")));
};
async function sendFile(path, file) {
  let r;
  try { r = await fetch(path, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file, credentials: "same-origin" }); }
  catch (e) { return { ok: false, status: 0, data: { words: "We could not reach the site. Check your connection and try again." } }; }
  let data = null; try { data = await r.json(); } catch (e) { data = null; }
  return { ok: r.ok, status: r.status, data: data || {} };
}

const meR = await get("/api/me");
if (!meR.ok || !meR.data.signed_in) signIn();
else if (projectId) await openProject(meR.data, projectId);
else if (from) await confirmNew(meR.data, from);
else await openList(meR.data);

function focusName(id) { return (GRANT_FOCUS.find((x) => x[0] === id) || ["", ""])[1]; }

async function openList(me) {
  const home = await get("/api/projects?q=" + encodeURIComponent(q));
  if (!home.ok) { place(msg(home.data.words || "We could not open your projects.")); return; }
  const data = home.data || {};
  let view = "grid";
  const drive = h("div", { class: "drive grid" });
  const paint = () => {
    drive.className = "drive " + view;
    drive.replaceChildren(...(data.projects || []).map(folder));
    if (!(data.projects || []).length) drive.append(h("div", { class: "empty card" }, h("h2", {}, q ? "No projects match" : "No projects yet"), h("p", {}, q ? "Try a different word." : "Find a grant, then start a project from it."), h("p", {}, h("a", { class: "btn", href: "/grants" }, "Find grants"))));
  };
  paint();
  const recent = (data.recent || []).length ? h("section", {}, h("h2", {}, "Recent"), h("ul", { class: "filelist" }, data.recent.map((r) => h("li", {}, h("a", { href: "/projects/" + r.id }, r.title), " ", h("span", { class: "quiet" }, APP_STATUS[r.status] || ""))))) : null;
  place(
    crumb({ text: "Projects" }),
    h("div", { class: "row between" }, h("h1", {}, "Projects"), h("a", { class: "btn", href: "/grants" }, "New project")),
    h("p", { class: "lead" }, "Each project is one grant you are writing. The list is in due-date order."),
    me.steward ? h("p", { class: "note" }, "The shared list is for the Linked Ministries team. Your ministry's own projects are here too, when you have one.") : null,
    h("div", { class: "install-slot" }),
    h("form", { class: "filters card", method: "get", action: "/projects" },
      field("Search", text("q", q, { type: "search", max: 80 })),
      h("p", { class: "row" }, h("button", { class: "btn", type: "submit" }, "Find"))),
    h("div", { class: "viewbar" },
      h("button", { class: "btn ghost small", type: "button", on: { click: () => { view = "grid"; paint(); } } }, "Show as a grid"),
      h("button", { class: "btn ghost small", type: "button", on: { click: () => { view = "list"; paint(); } } }, "Show as a list")),
    recent,
    h("h2", {}, "By due date"),
    drive);
  const slot = app.querySelector(".install-slot"); if (slot) installCard(slot);
}

function folder(p) {
  const url = /^https:\/\/\S+$/i.test(p.official_url || "") ? p.official_url : "";
  return h("article", { class: "card folder" },
    h("h2", {}, h("a", { href: "/projects/" + p.id }, p.title)),
    p.urgent ? h("p", {}, h("span", { class: "pill" }, "Urgent priority")) : null,
    p.deadline_note ? h("p", {}, p.deadline_note) : null,
    p.award_note ? h("p", {}, p.award_note) : null,
    p.eligibility ? h("p", {}, p.eligibility) : null,
    focusName(p.focus) ? h("p", { class: "quiet" }, focusName(p.focus)) : null,
    h("p", {}, h("span", { class: "pill" }, APP_STATUS[p.status] || p.status)),
    url ? h("p", {}, h("a", { href: url, rel: "noopener" }, "Official page")) : null,
    h("p", { class: "quiet" }, (p.files === 1 ? "1 file" : String(p.files || 0) + " files")));
}

async function confirmNew(me, catalogId) {
  const g = await get("/api/grants/" + encodeURIComponent(catalogId));
  if (!g.ok) { place(crumb({ href: "/projects", text: "Projects" }, { text: "New" }), msg(g.data.words || "That grant was not found."), h("p", {}, h("a", { href: "/grants" }, "Find grants"))); return; }
  const grant = g.data.grant;
  const canTeam = !!me.steward;
  const canMine = !!me.ministry;
  if (!canTeam && !canMine) {
    place(crumb({ href: "/projects", text: "Projects" }, { text: grant.title }), h("h1", {}, grant.title), msg("Add your ministry first. Then you can start a project."), h("p", {}, h("a", { class: "btn", href: "/me" }, "Your ministry")));
    return;
  }
  const scope = select("scope", [canTeam ? ["team", "The shared list"] : null, canMine ? ["ministry", "My ministry"] : null].filter(Boolean), canTeam ? "team" : "ministry");
  const out = h("div", { class: "out" });
  const btn = h("button", { class: "btn", type: "button" }, "Create project");
  btn.addEventListener("click", () => busy(btn, async () => {
    out.replaceChildren();
    const r = await post("/api/projects", { catalog: grant.id, scope: scope.value, title: grant.title });
    if (!r.ok) { out.append(msg(r.data.words || "Not saved. Try again.")); return; }
    location.assign("/projects/" + r.data.id);
  }));
  const url = /^https:\/\/\S+$/i.test(grant.official_url || "") ? grant.official_url : "";
  place(
    crumb({ href: "/projects", text: "Projects" }, { href: "/grants/" + grant.id, text: grant.title }, { text: "New project" }),
    h("h1", {}, "New project"),
    h("p", { class: "lead" }, grant.title),
    grant.deadline_note ? h("p", {}, grant.deadline_note) : null,
    grant.urgent ? h("p", {}, "Urgent priority") : null,
    grant.award_note ? h("p", {}, grant.award_note) : null,
    grant.eligibility ? h("p", {}, grant.eligibility) : null,
    url ? h("p", {}, h("a", { href: url, rel: "noopener" }, "Official page")) : h("p", { class: "quiet" }, "No official page is on file yet."),
    h("p", { class: "note" }, "The draft starts from this grant and from the master outline. You can change every word."),
    canTeam && canMine ? field("Where it lives", scope) : null,
    out,
    h("p", { class: "row" }, btn, h("a", { class: "btn ghost", href: "/grants/" + grant.id }, "Back")));
}

async function openProject(me, id) {
  const r = await get("/api/projects/" + id);
  if (!r.ok) { place(crumb({ href: "/projects", text: "Projects" }), msg(r.data.words || "That project was not found.")); return; }
  draw(me, r.data);
}

function draw(me, project) {
  const title = text("title", project.title, { max: 200 });
  const boxes = new Map();
  let gen = 0; let timer = 0;
  const status = h("p", { class: "savestatus", role: "status" }, project.saved_at ? "Saved " + String(project.saved_at).slice(0, 10) : "Not saved yet");
  const readSections = () => (project.sections || []).map((s) => ({ key: s.key, heading: s.heading, body: boxes.get(s.key) ? boxes.get(s.key).value : s.body || "" }));
  async function save() {
    const n = ++gen;
    status.textContent = "Saving";
    const res = await post("/api/projects/" + project.id + "/save", { title: title.value, sections: readSections() });
    if (n !== gen) return;
    if (res.ok && res.data && res.data.saved_at) {
      status.textContent = "Saved " + String(res.data.saved_at).slice(0, 10);
      const sel = document.querySelector("select[name=status]");
      if (sel && res.data.status) sel.value = res.data.status;
    } else status.textContent = (res.data && res.data.words) || "Not saved. Try again.";
  }
  const wait = () => { status.textContent = "Waiting to save"; clearTimeout(timer); timer = setTimeout(save, 700); };
  title.addEventListener("input", wait);
  const sections = (project.sections || []).map((s) => {
    const box = h("textarea", { name: s.key, maxlength: "4000", "data-key": s.key }, s.body || "");
    boxes.set(s.key, box);
    box.addEventListener("input", wait);
    return field(s.heading, box, null, "full");
  });
  const saveBtn = h("button", { class: "btn", type: "button" }, "Save");
  saveBtn.addEventListener("click", () => { clearTimeout(timer); busy(saveBtn, save); });
  const draftOut = h("div", { class: "out" });
  const draftBtn = h("button", { class: "btn ghost", type: "button" }, "Write from the facts");
  draftBtn.addEventListener("click", () => busy(draftBtn, async () => {
    draftOut.replaceChildren(h("p", { class: "note" }, "Writing."));
    const d = await post("/api/projects/" + project.id + "/draft", {});
    draftOut.replaceChildren();
    if (!d.ok && !(d.data && d.data.words)) { draftOut.append(msg("Eden could not write that now. Nothing was written. Try again in a minute.")); return; }
    if (d.data.crisis) { draftOut.append(msg(d.data.words)); return; }
    if (!d.ok || d.data.ok === false) { draftOut.append(msg(d.data.words || "Not saved. Try again.")); return; }
    const use = h("button", { class: "btn", type: "button" }, "Use this draft");
    use.addEventListener("click", () => {
      for (const s of d.data.sections || []) { if (s.body && boxes.get(s.key)) boxes.get(s.key).value = s.body; }
      clearTimeout(timer); save();
      draftOut.replaceChildren(msg("The draft is in the sections. It is saved when the line above says saved.", "ok"));
    });
    draftOut.append(h("div", { class: "card" }, h("p", {}, d.data.words || d.data.mark || ""), use));
  }));
  const statusSel = select("status", Object.entries(APP_STATUS), project.status);
  const statusBtn = h("button", { class: "btn ghost", type: "button" }, "Update status");
  const statusOut = h("div", { class: "out" });
  statusBtn.addEventListener("click", () => busy(statusBtn, async () => {
    statusOut.replaceChildren();
    const s = await post("/api/projects/" + project.id + "/status", { status: statusSel.value });
    statusOut.append(msg(s.ok ? "Status updated." : (s.data.words || "Not saved. Try again."), s.ok ? "ok" : undefined));
  }));
  const fileOut = h("div", { class: "out" });
  const fileInput = h("input", { type: "file", "aria-label": "Choose a file" });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    fileOut.replaceChildren(h("p", { class: "note" }, "Sending the file."));
    const up = await sendFile("/api/projects/" + project.id + "/files?name=" + encodeURIComponent(file.name), file);
    if (!up.ok) { fileOut.replaceChildren(msg(up.data.words || "That file was not kept.")); return; }
    const again = await get("/api/projects/" + project.id);
    if (again.ok) draw(me, again.data);
  });
  const files = (project.files || []).map((f) => h("li", {},
    h("a", { href: "/api/projects/" + project.id + "/files/" + f.id }, f.name),
    h("span", { class: "quiet" }, " " + Math.max(1, Math.round((f.byte_size || 0) / 1024)) + " KB"),
    h("button", { class: "btn ghost small", type: "button", on: { click: (ev) => busy(ev.currentTarget, async () => {
      const gone = await post("/api/projects/" + project.id + "/files/" + f.id + "/remove", {});
      if (!gone.ok) { fileOut.replaceChildren(msg(gone.data.words || "That file was not found.")); return; }
      const again = await get("/api/projects/" + project.id);
      if (again.ok) draw(me, again.data);
    }) } }, "Remove")));
  const url = /^https:\/\/\S+$/i.test(project.official_url || "") ? project.official_url : "";
  place(
    crumb({ href: "/projects", text: "Projects" }, { text: project.title }),
    h("h1", {}, "Project"),
    h("div", { class: "install-slot" }),
    url ? h("p", {}, h("a", { href: url, rel: "noopener" }, "Official page")) : h("p", { class: "quiet" }, "No official page is on file yet."),
    project.deadline_note ? h("p", {}, project.deadline_note) : null,
    project.urgent ? h("p", {}, h("span", { class: "pill" }, "Urgent priority")) : null,
    project.award_note ? h("p", {}, project.award_note) : null,
    project.eligibility ? h("p", {}, project.eligibility) : null,
    status,
    h("p", { class: "note" }, "Type here. This saves on its own, and you can press Save too."),
    h("div", { class: "card" }, field("Project name", title), ...sections, h("p", { class: "row" }, saveBtn, draftBtn)),
    draftOut,
    h("div", { class: "card" }, h("h2", {}, "Status"), h("div", { class: "row" }, statusSel, statusBtn), statusOut),
    h("div", { class: "card" },
      h("h2", {}, "Files"),
      h("p", { class: "note" }, "Add a document or a picture, up to 8 MB. You can download it again from here."),
      fileInput, fileOut,
      files.length ? h("ul", { class: "filelist" }, files) : h("p", { class: "quiet" }, "No files yet.")),
    h("p", { class: "row" },
      h("a", { class: "btn ghost", href: "/api/projects/" + project.id + "/export?format=docx" }, "Download document"),
      h("a", { class: "btn ghost", href: "/api/projects/" + project.id + "/export?format=pdf" }, "Download PDF")));
  const slot = app.querySelector(".install-slot"); if (slot) installCard(slot);
}
