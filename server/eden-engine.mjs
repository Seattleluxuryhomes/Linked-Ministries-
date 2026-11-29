/* eden-engine.mjs — the one file that names the models and the companies behind them. Nothing a person reads (a page, a script, an
   email, a setting's help text) carries either name: tests/unit-test.mjs fails if either appears anywhere else.
   The call is only from the server. A key is never in the repository, the log, a page or a script.
   Two ways, in this order, so a free tier is used first:
     1. EDEN_ROUTER_KEY, an OpenAI-compatible chat endpoint. EDEN_ROUTER_BASE_URL (optional) replaces the default. The default
        is Gemini's free tier, at the compatible path below, model gemini-2.5-flash. EDEN_ROUTER_MODEL (optional) replaces the model.
     2. ANTHROPIC_API_KEY, the Messages endpoint. Used when the router key is unset, and as the fallback when the router key is set
        but that call fails. EDEN_MODEL and ANTHROPIC_BASE_URL (optional) change it. The tests point the base at a stand-in on this
        machine, so no test spends money or reaches the internet.
   Neither call uses a vendor SDK. The router request is POST {base}/chat/completions with a bearer key. The other request is
   POST /v1/messages with x-api-key and anthropic-version. createMessage always returns the Messages shape, so the rest of the
   server does not care which one answered. */
export const DEFAULT_MODEL = "claude-opus-5-5";
export const API_VERSION = "2023-06-01";
/* the free-tier default: Gemini, spoken as a compatible chat endpoint. Named only in this file. */
export const ROUTER_MODEL_DEFAULT = "gemini-2.5-flash";
export const ROUTER_BASE_DEFAULT = "https://generativelanguage.googleapis.com/v1beta/openai";

const trim = (v) => String(v == null ? "" : v).trim();
export const anthropicKey = (env = process.env) => trim(env.ANTHROPIC_API_KEY);
export const routerKey = (env = process.env) => trim(env.EDEN_ROUTER_KEY);
export const routerOn = (env = process.env) => routerKey(env).length >= 10;
export const keyIsSet = (env = process.env) => routerOn(env) || anthropicKey(env).length >= 10;
export const modelName = (env = process.env) => trim(env.EDEN_MODEL) || DEFAULT_MODEL;
export const routerModel = (env = process.env) => trim(env.EDEN_ROUTER_MODEL) || ROUTER_MODEL_DEFAULT;
const baseUrl = (env) => trim(env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/+$/, "");

/** An error from the model's server, carrying only its status (never its words, which could echo what a person typed). */
export class EngineError extends Error { constructor(status, kind) { super("engine " + status); this.status = status; this.kind = kind; } }
export const isAuthError = (e) => e instanceof EngineError && (e.status === 401 || e.status === 403);
export const isBusyError = (e) => e instanceof EngineError && (e.status === 429 || e.status === 529);

/** the chat body for the compatible endpoint. The model is the server's, never the request's. */
export function chatBody(request, env = process.env) {
  const schema = request && request.output_config && request.output_config.format && request.output_config.format.schema;
  const system = String((request && request.system) || "") + (schema ? "\n\nReturn one JSON object and nothing else. Its shape:\n" + JSON.stringify(schema) : "");
  const messages = [{ role: "system", content: system }];
  for (const m of (request && request.messages) || []) {
    const content = typeof m.content === "string" ? m.content : JSON.stringify(m.content == null ? "" : m.content);
    messages.push({ role: m.role === "assistant" ? "assistant" : "user", content });
  }
  return { model: routerModel(env), max_tokens: request && request.max_tokens || 2000, messages, response_format: { type: "json_object" } };
}

/** a chat answer, rewritten into the Messages shape the rest of the server already reads */
export function fromChat(j) {
  const choice = j && Array.isArray(j.choices) ? j.choices[0] : null;
  const text = choice && choice.message ? choice.message.content : null;
  if (typeof text !== "string") throw new EngineError(502, "unreadable");
  const finish = String(choice.finish_reason || "");
  const stop = finish === "stop" || finish === "end_turn" ? "end_turn" : finish === "content_filter" ? "refusal" : finish || "end_turn";
  const u = (j && j.usage) || {};
  return {
    content: [{ type: "text", text }],
    stop_reason: stop,
    usage: { input_tokens: Number(u.prompt_tokens || u.input_tokens) || 0, output_tokens: Number(u.completion_tokens || u.output_tokens) || 0 },
  };
}

function routerUrl(env) {
  const raw = trim(env.EDEN_ROUTER_BASE_URL) || ROUTER_BASE_DEFAULT;
  let u;
  try { u = new URL(raw); } catch (e) { throw new EngineError(0, "bad_url"); }
  const loop = u.hostname === "127.0.0.1" || u.hostname === "localhost";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loop)) throw new EngineError(0, "bad_url");
  const b = raw.replace(/\/+$/, "");
  return /\/chat\/completions$/.test(b) ? b : b + "/chat/completions";
}

async function postJson(url, headers, body, timeoutMs) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let r;
  try { r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: ctl.signal, redirect: "error" }); }
  catch (e) { throw new EngineError(0, e && e.name === "AbortError" ? "timeout" : "network"); }
  finally { clearTimeout(timer); }
  if (!r.ok) { try { await r.arrayBuffer(); } catch (e) { /* the body is not kept: it could echo what a person typed */ } throw new EngineError(r.status, "http"); }
  let j = null; try { j = await r.json(); } catch (e) { throw new EngineError(502, "unreadable"); }
  return j;
}

async function createAnthropic(request, env, timeoutMs) {
  const key = anthropicKey(env);
  if (!key) throw new EngineError(0, "no_key");
  return postJson(baseUrl(env) + "/v1/messages", { "content-type": "application/json", "x-api-key": key, "anthropic-version": API_VERSION }, request, timeoutMs);
}

async function createRouter(request, env, timeoutMs) {
  const key = routerKey(env);
  if (!key) throw new EngineError(0, "no_key");
  return fromChat(await postJson(routerUrl(env), { "content-type": "application/json", authorization: "Bearer " + key }, chatBody(request, env), timeoutMs));
}

/** send one request; returns the parsed answer ({ content, stop_reason, usage }) or throws EngineError.
    The router key is tried first. A failure there, with the other key set, tries that key. */
export async function createMessage(request, env = process.env, { timeoutMs = 60000 } = {}) {
  if (routerOn(env)) {
    try { return await createRouter(request, env, timeoutMs); }
    catch (e) {
      if (anthropicKey(env).length >= 10 && e instanceof EngineError && e.kind !== "bad_url") return createAnthropic(request, env, timeoutMs);
      throw e;
    }
  }
  return createAnthropic(request, env, timeoutMs);
}
