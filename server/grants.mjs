/* grants.mjs — the public read of the outside-grant catalog. It runs as the anon role, so the database, not this file,
   decides which columns come back. The queue and the drafts are not here. */
import { asAnon } from "./db.mjs";
import { GRANT_FOCUS_IDS } from "../public/js/pure.js";

const one = (v) => (Array.isArray(v) ? v[0] : v);
const s = (v, n) => String(one(v) == null ? "" : one(v)).trim().slice(0, n);

/** the filters from a query string, cleaned: an unknown value is ignored, never trusted */
export function cleanGrantFilters(q = {}) {
  const focus = s(q.focus, 20), kind = s(q.kind, 8), by = s(q.by, 10), urgent = s(q.urgent, 8);
  return {
    q: s(q.q, 120),
    focus: GRANT_FOCUS_IDS.includes(focus) ? focus : "",
    kind: kind === "due" || kind === "loi" ? kind : "",
    urgent: urgent === "1" || urgent === "true" || urgent === "yes",
    by: /^\d{4}-\d{2}-\d{2}$/.test(by) ? by : "",
  };
}

/** public grants, soonest deadline first. Returns { grants, total, filters } */
export async function catalogQuery(input = {}) {
  const f = cleanGrantFilters(input);
  const row = await asAnon(async (c) => (await c.query("select lm.catalog_public($1,$2,$3,$4,$5::date) as g", [f.q, f.focus, f.kind, f.urgent, f.by || null])).rows[0]);
  const grants = row && Array.isArray(row.g) ? row.g : [];
  return { grants, total: grants.length, filters: f };
}
