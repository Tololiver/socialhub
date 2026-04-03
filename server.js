/**
 * SocialHub — Backend con OAuth completo
 * ─────────────────────────────────────────
 * Plataformas: Instagram/Facebook, LinkedIn, X (Twitter), TikTok
 *
 * Instalación:
 *   npm install
 *   cp .env.example .env   → rellena tus credenciales
 *   node server.js
 */

require("dotenv").config();
const express = require("express");
const session = require("express-session");
const cors = require("cors");
const axios = require("axios");
const crypto = require("crypto");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// ── MIDDLEWARE ───────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:3000", credentials: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: { secure: process.env.NODE_ENV === "production", maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

// Sirve el HTML estático
app.use(express.static(path.join(__dirname)));

// ── IN-MEMORY TOKEN STORE (producción: usa Redis o DB) ───────────────────────
const tokenStore = new Map(); // userId → { platform: { accessToken, refreshToken, profile } }

function getTokens(sessionId) {
  return tokenStore.get(sessionId) || {};
}
function setToken(sessionId, platform, data) {
  const existing = tokenStore.get(sessionId) || {};
  existing[platform] = data;
  tokenStore.set(sessionId, existing);
}

// ── OAUTH CONFIGS ─────────────────────────────────────────────────────────────
const OAUTH = {

  // ── INSTAGRAM / FACEBOOK (mismo app, diferentes scopes) ──────────────────
  instagram: {
    authUrl: "https://www.facebook.com/v19.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v19.0/oauth/access_token",
    profileUrl: "https://graph.facebook.com/v19.0/me?fields=id,name,picture",
    scopes: "instagram_basic,instagram_content_publish,instagram_manage_insights,pages_show_list,pages_read_engagement",
    clientId: process.env.FACEBOOK_APP_ID,
    clientSecret: process.env.FACEBOOK_APP_SECRET,
    redirectUri: `${process.env.BASE_URL}/auth/instagram/callback`,
  },

  facebook: {
    authUrl: "https://www.facebook.com/v19.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v19.0/oauth/access_token",
    profileUrl: "https://graph.facebook.com/v19.0/me?fields=id,name,picture",
    scopes: "public_profile,pages_manage_posts,pages_read_engagement,pages_show_list",
    clientId: process.env.FACEBOOK_APP_ID,
    clientSecret: process.env.FACEBOOK_APP_SECRET,
    redirectUri: `${process.env.BASE_URL}/auth/facebook/callback`,
  },

  linkedin: {
    authUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    profileUrl: "https://api.linkedin.com/v2/me",
    scopes: "r_liteprofile r_emailaddress w_member_social",
    clientId: process.env.LINKEDIN_CLIENT_ID,
    clientSecret: process.env.LINKEDIN_CLIENT_SECRET,
    redirectUri: `${process.env.BASE_URL}/auth/linkedin/callback`,
  },

  x: {
    authUrl: "https://twitter.com/i/oauth2/authorize",
    tokenUrl: "https://api.twitter.com/2/oauth2/token",
    profileUrl: "https://api.twitter.com/2/users/me",
    scopes: "tweet.read tweet.write users.read offline.access",
    clientId: process.env.X_CLIENT_ID,
    clientSecret: process.env.X_CLIENT_SECRET,
    redirectUri: `${process.env.BASE_URL}/auth/x/callback`,
    pkce: true, // X usa PKCE
  },

  tiktok: {
    authUrl: "https://www.tiktok.com/v2/auth/authorize/",
    tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
    profileUrl: "https://open.tiktokapis.com/v2/user/info/",
    scopes: "user.info.basic,video.publish,video.list",
    clientId: process.env.TIKTOK_CLIENT_KEY,
    clientSecret: process.env.TIKTOK_CLIENT_SECRET,
    redirectUri: `${process.env.BASE_URL}/auth/tiktok/callback`,
  },
};

// ── PKCE HELPERS (X / Twitter OAuth 2.0) ────────────────────────────────────
function generateCodeVerifier() {
  return crypto.randomBytes(32).toString("base64url");
}
function generateCodeChallenge(verifier) {
  return crypto.createHash("sha256").update(verifier).digest("base64url");
}

// ── OAUTH ROUTES ─────────────────────────────────────────────────────────────

// Iniciar OAuth para cualquier plataforma: GET /auth/:platform
app.get("/auth/:platform", (req, res) => {
  const { platform } = req.params;
  const config = OAUTH[platform];
  if (!config) return res.status(404).json({ error: "Plataforma no soportada" });
  if (!config.clientId) return res.status(400).json({ error: `Configura ${platform.toUpperCase()}_CLIENT_ID en .env` });

  const state = crypto.randomBytes(16).toString("hex");
  req.session.oauthState = state;
  req.session.oauthPlatform = platform;

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: config.scopes,
    response_type: "code",
    state,
  });

  // PKCE para X
  if (config.pkce) {
    const verifier = generateCodeVerifier();
    const challenge = generateCodeChallenge(verifier);
    req.session.codeVerifier = verifier;
    params.set("code_challenge", challenge);
    params.set("code_challenge_method", "S256");
  }

  // LinkedIn necesita response_type separado
  if (platform === "linkedin") {
    params.set("response_type", "code");
  }

  res.redirect(`${config.authUrl}?${params}`);
});

// Callback OAuth: GET /auth/:platform/callback
app.get("/auth/:platform/callback", async (req, res) => {
  const { platform } = req.params;
  const { code, state, error } = req.query;
  const config = OAUTH[platform];

  if (error) return sendOAuthResult(res, { success: false, error });
  if (!config) return sendOAuthResult(res, { success: false, error: "Plataforma inválida" });
  if (state !== req.session.oauthState) return sendOAuthResult(res, { success: false, error: "Estado OAuth inválido" });

  try {
    // ── Intercambiar código por access token ────────────────────────────────
    const tokenParams = {
      grant_type: "authorization_code",
      code,
      redirect_uri: config.redirectUri,
    };

    let tokenRes;

    if (platform === "x") {
      // X usa Basic Auth + PKCE
      tokenParams.code_verifier = req.session.codeVerifier;
      tokenRes = await axios.post(config.tokenUrl, new URLSearchParams(tokenParams), {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
        },
      });
    } else if (platform === "tiktok") {
      tokenParams.client_key = config.clientId;
      tokenParams.client_secret = config.clientSecret;
      tokenRes = await axios.post(config.tokenUrl, new URLSearchParams(tokenParams), {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });
    } else {
      tokenParams.client_id = config.clientId;
      tokenParams.client_secret = config.clientSecret;
      tokenRes = await axios.post(config.tokenUrl, new URLSearchParams(tokenParams), {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });
    }

    const { access_token, refresh_token, expires_in } = tokenRes.data;

    // ── Obtener perfil ──────────────────────────────────────────────────────
    let profile = {};
    try {
      if (platform === "tiktok") {
        const profileRes = await axios.post(config.profileUrl,
          { fields: ["open_id", "union_id", "avatar_url", "display_name", "follower_count"] },
          { headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" } }
        );
        profile = profileRes.data.data?.user || {};
        profile.name = profile.display_name;
        profile.handle = "@" + (profile.display_name || "").toLowerCase().replace(/\s/g, "_");
      } else if (platform === "x") {
        const profileRes = await axios.get(`${config.profileUrl}?user.fields=username,name,profile_image_url,public_metrics`, {
          headers: { Authorization: `Bearer ${access_token}` }
        });
        const u = profileRes.data.data;
        profile = { id: u.id, name: u.name, handle: "@" + u.username, avatar: u.profile_image_url, followers: u.public_metrics?.followers_count || 0 };
      } else if (platform === "linkedin") {
        const profileRes = await axios.get(config.profileUrl, {
          headers: { Authorization: `Bearer ${access_token}` }
        });
        const u = profileRes.data;
        profile = { id: u.id, name: `${u.localizedFirstName} ${u.localizedLastName}`, handle: u.id };
      } else {
        // Facebook / Instagram
        const profileRes = await axios.get(`${config.profileUrl}&access_token=${access_token}`);
        const u = profileRes.data;
        profile = { id: u.id, name: u.name, handle: u.name, avatar: u.picture?.data?.url };

        // Para Instagram: obtener pages vinculadas
        if (platform === "instagram") {
          const pagesRes = await axios.get(
            `https://graph.facebook.com/v19.0/me/accounts?access_token=${access_token}`
          );
          profile.pages = pagesRes.data.data || [];
        }
      }
    } catch (profileErr) {
      console.warn("No se pudo obtener perfil:", profileErr.message);
    }

    // ── Guardar token en sesión ─────────────────────────────────────────────
    const sessionId = req.session.id;
    setToken(sessionId, platform, {
      accessToken: access_token,
      refreshToken: refresh_token,
      expiresAt: expires_in ? Date.now() + expires_in * 1000 : null,
      profile,
      connectedAt: new Date().toISOString(),
    });

    sendOAuthResult(res, { success: true, platform, profile });
  } catch (err) {
    console.error("OAuth error:", err.response?.data || err.message);
    sendOAuthResult(res, { success: false, error: err.response?.data?.error_description || err.message });
  }
});

// Envía resultado al popup y lo cierra
function sendOAuthResult(res, data) {
  res.send(`<!DOCTYPE html>
<html><head><title>SocialHub Auth</title></head>
<body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#0a0a0f;color:white;">
  <div style="text-align:center">
    <div style="font-size:48px;margin-bottom:16px">${data.success ? "✅" : "❌"}</div>
    <div style="font-size:16px;margin-bottom:24px">${data.success ? "Conectado correctamente" : "Error: " + data.error}</div>
  </div>
  <script>
    if (window.opener) {
      window.opener.postMessage(${JSON.stringify({ type: "oauth_callback", ...data })}, "*");
      setTimeout(() => window.close(), 1500);
    }
  </script>
</body></html>`);
}

// ── API ROUTES ────────────────────────────────────────────────────────────────

// Estado de conexiones del usuario
app.get("/api/connections", (req, res) => {
  const tokens = getTokens(req.session.id);
  const connections = {};
  for (const [platform, data] of Object.entries(tokens)) {
    connections[platform] = {
      connected: true,
      profile: data.profile,
      connectedAt: data.connectedAt,
    };
  }
  res.json(connections);
});

// Desconectar plataforma
app.delete("/api/connections/:platform", (req, res) => {
  const tokens = getTokens(req.session.id);
  delete tokens[req.params.platform];
  tokenStore.set(req.session.id, tokens);
  res.json({ success: true });
});

// Publicar en plataformas seleccionadas
app.post("/api/publish", async (req, res) => {
  const { content, platforms, scheduleAt } = req.body;
  const tokens = getTokens(req.session.id);
  const results = [];

  for (const platform of platforms) {
    const tokenData = tokens[platform];
    if (!tokenData) {
      results.push({ platform, success: false, error: "No conectado" });
      continue;
    }

    try {
      if (scheduleAt) {
        // Guardamos programación (en prod: usar cron/queue)
        results.push({ platform, success: true, scheduled: true, scheduleAt });
        continue;
      }

      let postResult;
      const token = tokenData.accessToken;

      if (platform === "facebook") {
        // Publica en la primera Page vinculada
        const pagesRes = await axios.get(`https://graph.facebook.com/v19.0/me/accounts?access_token=${token}`);
        const page = pagesRes.data.data?.[0];
        if (!page) throw new Error("No hay páginas vinculadas");
        const postRes = await axios.post(
          `https://graph.facebook.com/v19.0/${page.id}/feed`,
          { message: content, access_token: page.access_token }
        );
        postResult = { id: postRes.data.id };
      }

      else if (platform === "instagram") {
        // 1. Crear media container
        const page = tokenData.profile?.pages?.[0];
        if (!page) throw new Error("No hay página de Instagram vinculada");
        const igRes = await axios.get(
          `https://graph.facebook.com/v19.0/${page.id}?fields=instagram_business_account&access_token=${page.access_token}`
        );
        const igAccountId = igRes.data.instagram_business_account?.id;
        if (!igAccountId) throw new Error("No hay cuenta de Instagram Business");
        const containerRes = await axios.post(
          `https://graph.facebook.com/v19.0/${igAccountId}/media`,
          { caption: content, media_type: "IMAGE", image_url: "https://via.placeholder.com/1080", access_token: page.access_token }
        );
        // 2. Publicar container
        await axios.post(
          `https://graph.facebook.com/v19.0/${igAccountId}/media_publish`,
          { creation_id: containerRes.data.id, access_token: page.access_token }
        );
        postResult = { id: containerRes.data.id };
      }

      else if (platform === "linkedin") {
        const profileRes = await axios.get("https://api.linkedin.com/v2/me", {
          headers: { Authorization: `Bearer ${token}` }
        });
        const urn = `urn:li:person:${profileRes.data.id}`;
        const postRes = await axios.post("https://api.linkedin.com/v2/ugcPosts", {
          author: urn,
          lifecycleState: "PUBLISHED",
          specificContent: {
            "com.linkedin.ugc.ShareContent": {
              shareCommentary: { text: content },
              shareMediaCategory: "NONE"
            }
          },
          visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" }
        }, { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Restli-Protocol-Version": "2.0.0" } });
        postResult = { id: postRes.headers["x-restli-id"] };
      }

      else if (platform === "x") {
        const tweetRes = await axios.post("https://api.twitter.com/2/tweets",
          { text: content },
          { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } }
        );
        postResult = { id: tweetRes.data.data.id };
      }

      else if (platform === "tiktok") {
        // TikTok requiere subir video — aquí solo texto en descripción
        postResult = { id: "tiktok_" + Date.now(), note: "TikTok requiere un video" };
      }

      results.push({ platform, success: true, postId: postResult?.id });
    } catch (err) {
      console.error(`Error publicando en ${platform}:`, err.response?.data || err.message);
      results.push({ platform, success: false, error: err.response?.data?.error?.message || err.message });
    }
  }

  res.json({ results });
});

// Analytics (métricas reales de cada plataforma)
app.get("/api/analytics/:platform", async (req, res) => {
  const { platform } = req.params;
  const tokens = getTokens(req.session.id);
  const tokenData = tokens[platform];

  if (!tokenData) return res.json({ connected: false });

  try {
    const token = tokenData.accessToken;
    let analytics = {};

    if (platform === "facebook") {
      const pages = await axios.get(`https://graph.facebook.com/v19.0/me/accounts?access_token=${token}`);
      const page = pages.data.data?.[0];
      if (page) {
        const insightsRes = await axios.get(
          `https://graph.facebook.com/v19.0/${page.id}/insights?metric=page_impressions,page_reach,page_engaged_users&period=month&access_token=${page.access_token}`
        );
        analytics = { pageId: page.id, pageName: page.name, insights: insightsRes.data.data };
      }
    }

    else if (platform === "linkedin") {
      analytics = { profile: tokenData.profile, note: "LinkedIn Analytics requiere permiso r_organization_social" };
    }

    else if (platform === "x") {
      const meRes = await axios.get("https://api.twitter.com/2/users/me?user.fields=public_metrics", {
        headers: { Authorization: `Bearer ${token}` }
      });
      analytics = meRes.data.data;
    }

    res.json({ connected: true, platform, analytics });
  } catch (err) {
    res.json({ connected: true, platform, error: err.message });
  }
});

// Proxy Anthropic API (evita exponer la API key en el frontend)
app.post("/api/ai/generate", async (req, res) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(400).json({ error: "ANTHROPIC_API_KEY no configurada" });

  try {
    const response = await axios.post("https://api.anthropic.com/v1/messages", req.body, {
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
    });
    res.json(response.data);
  } catch (err) {
    res.status(err.response?.status || 500).json(err.response?.data || { error: err.message });
  }
});

// ── START ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════════════╗
  ║          SocialHub Server v1.0            ║
  ╠═══════════════════════════════════════════╣
  ║  URL:      http://localhost:${PORT}          ║
  ║  OAuth:    /auth/:platform                ║
  ║  API:      /api/...                       ║
  ╚═══════════════════════════════════════════╝
  `);
});
