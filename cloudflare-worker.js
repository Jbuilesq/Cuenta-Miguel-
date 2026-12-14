/**
 * Cloudflare Worker — Puente seguro (.env en la nube) para Cuenta Miguel
 *
 * Variables secretas a configurar en Cloudflare Workers (Settings -> Variables and Secrets):
 *   - ADMIN_USER   (texto normal: Builes)
 *   - ADMIN_PASS   (texto/secret: Builes123.)
 *   - GITHUB_TOKEN (Secret cifrado: tu token github_pat_... con permiso Contents Read & Write en Cuenta-Miguel-)
 */

const REPO_OWNER = "Jbuilesq";
const REPO_NAME = "Cuenta-Miguel-";
const REPO_BRANCH = "main";
const ALLOWED_ORIGIN = "https://jbuilesq.github.io";

function corsHeaders(origin) {
  const allow = origin === ALLOWED_ORIGIN ? origin : ALLOWED_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8"
  };
}

async function putGitHubFile(path, base64Content, message, token) {
  const url = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${path}`;
  const headers = {
    "Authorization": `Bearer ${token}`,
    "Accept": "application/vnd.github+json",
    "User-Agent": "Cuenta-Miguel-Worker"
  };

  let sha = null;
  const getRes = await fetch(`${url}?ref=${REPO_BRANCH}`, { headers });
  if (getRes.ok) {
    const existing = await getRes.json();
    sha = existing.sha || null;
  }

  const body = { message, content: base64Content, branch: REPO_BRANCH };
  if (sha) body.sha = sha;

  const putRes = await fetch(url, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  if (!putRes.ok) {
    const errText = await putRes.text();
    throw new Error(`GitHub error (${putRes.status}) en ${path}: ${errText.slice(0, 120)}`);
  }
}

function toBase64UTF8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });
    }

    try {
      const body = await request.json();

      if (!env.ADMIN_USER || !env.ADMIN_PASS || body.user !== env.ADMIN_USER || body.pass !== env.ADMIN_PASS) {
        return new Response(JSON.stringify({ error: "Usuario o contraseña incorrectos." }), { status: 401, headers });
      }

      if (!env.GITHUB_TOKEN) {
        return new Response(JSON.stringify({ error: "Falta configurar GITHUB_TOKEN en Cloudflare." }), { status: 500, headers });
      }

      if (Array.isArray(body.images)) {
        for (const img of body.images) {
          await putGitHubFile(img.path, img.base64, `Subir comprobante ${img.filename}`, env.GITHUB_TOKEN);
        }
      }

      if (body.pagosJson) {
        await putGitHubFile("pagos.json", toBase64UTF8(body.pagosJson), "Actualizar pagos y comprobantes", env.GITHUB_TOKEN);
      }

      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), { status: 500, headers });
    }
  }
};
