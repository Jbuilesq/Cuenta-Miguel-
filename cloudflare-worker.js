/**
 * Cloudflare Worker + KV — Backend gratuito para Cuenta Miguel (sin tarjeta ni GitHub Token)
 *
 * Configuracion en Cloudflare Workers:
 *   1. Binding KV (Settings -> Bindings -> Add -> KV Namespace):
 *      - Variable name: CUENTA_KV
 *   2. Variables y Secretos (Settings -> Variables and Secrets):
 *      - ADMIN_USER = Builes
 *      - ADMIN_PASS = Builes123.  (marcar como Secret)
 */

const ALLOWED_ORIGINS = [
  "https://jbuilesq.github.io",
  "http://127.0.0.1:8765",
  "http://localhost:8765"
];

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : "https://jbuilesq.github.io";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };
}

function jsonResponse(obj, status, origin) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function sanitizeFilename(name) {
  const base = String(name || "").split("/").pop() || "";
  if (!/^[A-Za-z0-9_.-]+\.(jpg|jpeg|png)$/i.test(base)) return null;
  return base;
}

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (!env.CUENTA_KV) {
      return jsonResponse({ error: "Falta enlazar el KV Namespace llamado CUENTA_KV en Cloudflare." }, 500, origin);
    }

    // 1. Health check
    if (request.method === "GET" && url.pathname === "/health") {
      return jsonResponse({ ok: true, storage: "cloudflare-kv" }, 200, origin);
    }

    // 2. Read current pagos JSON
    if (request.method === "GET" && url.pathname === "/pagos") {
      const saved = await env.CUENTA_KV.get("pagos_json");
      if (!saved) {
        return jsonResponse({ empty: true }, 404, origin);
      }
      return new Response(saved, {
        status: 200,
        headers: {
          ...corsHeaders(origin),
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      });
    }

    // 3. Read receipt image: GET /receipt/Abril_2020.jpg
    if (request.method === "GET" && url.pathname.startsWith("/receipt/")) {
      const rawName = decodeURIComponent(url.pathname.slice("/receipt/".length));
      const safeName = sanitizeFilename(rawName);
      if (!safeName) {
        return jsonResponse({ error: "Nombre de comprobante inválido." }, 400, origin);
      }
      const imgBuf = await env.CUENTA_KV.get(`receipt:${safeName}`, { type: "arrayBuffer" });
      if (!imgBuf) {
        return jsonResponse({ error: "Comprobante no encontrado." }, 404, origin);
      }
      return new Response(imgBuf, {
        status: 200,
        headers: {
          ...corsHeaders(origin),
          "Content-Type": "image/jpeg",
          "Cache-Control": "public, max-age=86400"
        }
      });
    }

    // 4. Publish changes & photos (Admin Builes only)
    if (request.method === "POST" && (url.pathname === "/publish" || url.pathname === "/")) {
      try {
        const body = await request.json();

        if (!env.ADMIN_USER || !env.ADMIN_PASS || body.user !== env.ADMIN_USER || body.pass !== env.ADMIN_PASS) {
          return jsonResponse({ error: "Usuario o contraseña incorrectos." }, 401, origin);
        }

        if (Array.isArray(body.images)) {
          for (const img of body.images) {
            const safeName = sanitizeFilename(img.filename || img.path);
            if (!safeName || !img.base64) continue;
            const bytes = base64ToUint8Array(img.base64);
            await env.CUENTA_KV.put(`receipt:${safeName}`, bytes);
          }
        }

        if (body.pagosJson) {
          await env.CUENTA_KV.put("pagos_json", body.pagosJson);
        }

        return jsonResponse({ ok: true }, 200, origin);
      } catch (err) {
        return jsonResponse({ error: err.message }, 500, origin);
      }
    }

    return jsonResponse({ error: "Ruta no encontrada." }, 404, origin);
  }
};
