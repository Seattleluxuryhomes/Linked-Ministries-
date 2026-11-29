/* grant-template.mjs — the shape of a new grant project. The headings follow the seven parts of the master proposal,
   and the program part names one of its four tracks. The words are short on purpose. Facts are copied from the grant
   that was saved; a blank fact is left blank. */
export const SECTIONS = [
  { key: "summary", heading: "Executive summary" },
  { key: "overview", heading: "Who we are and how we are run" },
  { key: "need", heading: "The need" },
  { key: "program", heading: "The work we would do" },
  { key: "outcomes", heading: "Goals and how we will know" },
  { key: "budget", heading: "Budget and care of the money" },
  { key: "checklist", heading: "Checklist before we send" },
];

export const TRACKS = {
  youth: "Track A, for youth. Mentors, skills, and a safe path for young people in Washington.",
  faith: "Track B, for community projects. Local help with churches and neighbors.",
  tech: "Track C, for the kids tech lab. Devices and classes so young people can learn online.",
  housing: "Track D, for housing. Help with a stable home and recovery support.",
};

const sentence = (s) => { const t = String(s || "").trim(); if (!t) return ""; return /[.!?]$/.test(t) ? t : t + "."; };

/** sections for a new project. `facts` is a catalog row, or null when the project is not tied to one. */
export function buildSections(facts) {
  const f = facts || {};
  const bits = [sentence(f.deadline_note), f.urgent ? "Urgent priority." : "", sentence(f.award_note), sentence(f.eligibility), sentence(f.funder), sentence(f.requirements)].filter(Boolean);
  const track = TRACKS[f.focus] || "";
  return SECTIONS.map((s) => ({
    key: s.key,
    heading: s.heading,
    body: s.key === "summary" ? bits.join(" ") : s.key === "program" ? track : "",
  }));
}

export const FOCUS_IDS = ["youth", "tech", "faith", "housing"];
export const WHENS = ["", "soon", "later", "urgent"];

/** the public filters, cleaned the same way the board's filters are */
export function cleanGrantQuery(q = {}) {
  const one = (v, n) => String(Array.isArray(v) ? v[0] : v == null ? "" : v).trim().slice(0, n);
  const focus = one(q.focus, 20).toLowerCase();
  const when = one(q.when, 20).toLowerCase();
  return {
    q: one(q.q, 80),
    focus: FOCUS_IDS.includes(focus) ? focus : "",
    when: ["soon", "later", "urgent"].includes(when) ? when : "",
  };
}
