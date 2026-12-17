/**
 * Serves the static page and forwards Steam Web API calls.
 * The browser cannot read api.steampowered.com. This worker can.
 * It accepts only that host, does not follow redirects, and does not log the URL.
 * The Steam key is in the query string. It is not stored here.
 */

const STEAM_HOST = "api.steampowered.com";
const CHAT_HOSTS = new Set([
  "open.bigmodel.cn",
  "api.moonshot.cn",
  "api.moonshot.ai",
  "api.deepseek.com",
  "dashscope.aliyuncs.com",
  "api.openai.com"
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/steam") {
      if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }));
      if (request.method !== "GET") return json(405, { error: "Method not allowed." });
      return cors(await forwardSteam(url));
    }
    if (url.pathname === "/chat") {
      if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }));
      if (request.method !== "POST") return json(405, { error: "Method not allowed." });
      return cors(await forwardChat(request, url));
    }
    const assetUrl = new URL(url.pathname + url.search, "https://assets.local");
    return env.ASSETS.fetch(new Request(assetUrl, request));
  }
};

async function forwardSteam(url) {
  const raw = url.searchParams.get("url") || "";
  let target;
  try {
    target = new URL(raw);
  } catch {
    return json(400, { error: "Only https://api.steampowered.com is allowed." });
  }
  if (
    target.protocol !== "https:"
    || target.hostname.toLowerCase() !== STEAM_HOST
    || target.username
    || target.password
  ) {
    return json(400, { error: "Only https://api.steampowered.com is allowed." });
  }
  let response;
  try {
    response = await fetch(target.toString(), {
      method: "GET",
      redirect: "manual",
      headers: { Accept: "application/json", "User-Agent": "Quest2Resume" }
    });
  } catch {
    return json(502, { error: "Could not reach Steam." });
  }
  if (response.status >= 300 && response.status < 400) {
    return json(502, { error: "Steam redirect was not followed." });
  }
  const headers = new Headers();
  headers.set("Content-Type", response.headers.get("Content-Type") || "application/json");
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

async function forwardChat(request, url) {
  const target = allowedChatUrl(url.searchParams.get("url") || "");
  if (!target) return json(400, { error: "That model address is not allowed." });
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ") || authorization.length > 500) {
    return json(400, { error: "The model key is missing." });
  }
  const declared = Number(request.headers.get("Content-Length") || "0");
  if (declared > 500000) return json(400, { error: "The resume request was too large." });
  const payload = await request.arrayBuffer();
  if (payload.byteLength <= 0 || payload.byteLength > 500000) {
    return json(400, { error: "The resume request was too large." });
  }
  let response;
  try {
    response = await fetch(target, {
      method: "POST",
      redirect: "manual",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authorization,
        "User-Agent": "Quest2Resume"
      },
      body: payload
    });
  } catch {
    return json(502, { error: "Could not reach the model provider." });
  }
  if (response.status >= 300 && response.status < 400) {
    return json(502, { error: "The model provider redirect was not followed." });
  }
  const headers = new Headers();
  headers.set("Content-Type", response.headers.get("Content-Type") || "application/json");
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

function allowedChatUrl(raw) {
  let target;
  try {
    target = new URL(raw);
  } catch {
    return "";
  }
  if (
    target.protocol !== "https:"
    || !CHAT_HOSTS.has(target.hostname.toLowerCase())
    || !target.pathname.endsWith("/chat/completions")
    || target.username
    || target.password
    || target.search
  ) {
    return "";
  }
  return target.toString();
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

function cors(response) {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  return new Response(response.body, { status: response.status, headers });
}
