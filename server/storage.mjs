/* storage.mjs — where a project's files live. The default is the database, the same place pictures already live,
   so a deploy keeps them. `local` is a folder on disk for a development machine. `s3` is any store that speaks the
   same signed requests, named by GRANT_S3_* and never written into the repository. */
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const ALLOWED_EXT = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "rtf", "odt", "ods", "odp", "png", "jpg", "jpeg", "gif", "webp", "heic", "tif", "tiff", "zip"];

const str = (v) => String(v == null ? "" : v).trim();

export function storageKind(env = process.env) {
  const k = str(env.GRANT_STORAGE || "db").toLowerCase();
  return ["db", "local", "s3"].includes(k) ? k : "db";
}

export function safeName(name) {
  const base = path.basename(String(name || "")).replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, "").trim().slice(0, 180);
  const ext = (/\.([A-Za-z0-9]{1,8})$/.exec(base) || [])[1];
  if (!base || !ext || !ALLOWED_EXT.includes(ext.toLowerCase())) return null;
  return base;
}

export function newKey() { return crypto.randomUUID(); }

function localDir(env) {
  const d = str(env.GRANT_FILES_DIR);
  if (!d) throw Object.assign(new Error("no_dir"), { status: 500 });
  return path.resolve(d);
}
function localPath(env, key) {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(String(key || ""))) throw Object.assign(new Error("bad_key"), { status: 400 });
  const dir = localDir(env);
  const dest = path.resolve(dir, key);
  if (path.dirname(dest) !== dir) throw Object.assign(new Error("bad_key"), { status: 400 });
  return dest;
}

function s3conf(env) {
  const endpoint = str(env.GRANT_S3_ENDPOINT).replace(/\/+$/, "");
  const bucket = str(env.GRANT_S3_BUCKET);
  const region = str(env.GRANT_S3_REGION) || "us-east-1";
  const access = str(env.GRANT_S3_ACCESS_KEY_ID);
  const secret = str(env.GRANT_S3_SECRET_ACCESS_KEY);
  if (!endpoint || !bucket || !access || !secret) throw Object.assign(new Error("s3_not_set_up"), { status: 500 });
  return { endpoint, bucket, region, access, secret };
}

function hmac(key, data) { return crypto.createHmac("sha256", key).update(data).digest(); }
function sha256hex(buf) { return crypto.createHash("sha256").update(buf).digest("hex"); }

function signedHeaders({ method, url, body, access, secret, region }) {
  const u = new URL(url);
  const now = new Date();
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amz.slice(0, 8);
  const payload = sha256hex(body || Buffer.alloc(0));
  const canonHeaders = `host:${u.host}\nx-amz-content-sha256:${payload}\nx-amz-date:${amz}\n`;
  const canon = [method, u.pathname, u.search.replace(/^\?/, ""), canonHeaders, "host;x-amz-content-sha256;x-amz-date", payload].join("\n");
  const scope = `${day}/${region}/s3/aws4_request`;
  const sts = `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${sha256hex(canon)}`;
  const key = hmac(hmac(hmac(hmac("AWS4" + secret, day), region), "s3"), "aws4_request");
  const sig = crypto.createHmac("sha256", key).update(sts).digest("hex");
  return {
    host: u.host,
    "x-amz-date": amz,
    "x-amz-content-sha256": payload,
    authorization: `AWS4-HMAC-SHA256 Credential=${access}/${scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${sig}`,
  };
}

async function s3send(method, key, body, env) {
  const c = s3conf(env);
  const url = `${c.endpoint}/${encodeURIComponent(c.bucket)}/${encodeURIComponent(key)}`;
  const headers = signedHeaders({ method, url, body, access: c.access, secret: c.secret, region: c.region });
  const send = { "x-amz-date": headers["x-amz-date"], "x-amz-content-sha256": headers["x-amz-content-sha256"], authorization: headers.authorization };
  const r = await fetch(url, { method, headers: send, body: body && body.length ? body : undefined });
  if (!r.ok) { try { await r.arrayBuffer(); } catch (e) { /* not kept */ } throw Object.assign(new Error("s3"), { status: 502 }); }
  return r;
}

/** write bytes for local or s3. The database kind stores them in the row, so this returns only the key. */
export async function putBytes(key, bytes, env = process.env) {
  const kind = storageKind(env);
  if (kind === "db") return key;
  if (kind === "local") {
    const dest = localPath(env, key);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, bytes);
    return key;
  }
  await s3send("PUT", key, bytes, env);
  return key;
}

export async function getBytes(kind, key, env = process.env) {
  if (kind === "local") return fs.readFile(localPath(env, key));
  if (kind === "s3") {
    const r = await s3send("GET", key, Buffer.alloc(0), env);
    return Buffer.from(await r.arrayBuffer());
  }
  return null;
}

export async function removeBytes(kind, key, env = process.env) {
  if (!key || kind === "db") return;
  if (kind === "local") { await fs.unlink(localPath(env, key)).catch(() => {}); return; }
  if (kind === "s3") await s3send("DELETE", key, Buffer.alloc(0), env).catch(() => {});
}
