# ⚡ SocialHub — Gestión de Redes Sociales con IA

Dashboard completo para gestionar, publicar y monitorizar tus redes sociales con inteligencia artificial integrada (Claude de Anthropic).

![Demo](https://img.shields.io/badge/status-demo%20ready-brightgreen)
![Node](https://img.shields.io/badge/node-%3E%3D18-blue)
![License](https://img.shields.io/badge/license-MIT-blue)

---

## ✨ Funcionalidades

| Módulo | Descripción |
|--------|-------------|
| **Dashboard** | Métricas globales de todos tus perfiles |
| **Crear contenido** | Editor con IA: genera, corrige y revisa posts |
| **Programar** | Calendariza publicaciones con fecha y hora |
| **Analytics** | Engagement, alcance e impresiones por plataforma |
| **Escucha activa** | Monitorización tipo Brandwatch con sentimiento, keywords y resultados web |
| **Inspiración** | Sigue perfiles de referencia de tu sector |
| **OAuth real** | Conexión directa con Instagram, Facebook, LinkedIn, X y TikTok |
| **Modo oscuro/claro** | Toggle con persistencia |

---

## 🚀 Instalación

```bash
# 1. Clona el repositorio
git clone https://github.com/TU_USUARIO/socialhub.git
cd socialhub

# 2. Instala dependencias
npm install

# 3. Configura las variables de entorno
cp .env.example .env
# → Edita .env con tus credenciales

# 4. Inicia el servidor
node server.js

# 5. Abre en el navegador
# http://localhost:3000
```

> **Sin servidor:** abre `index.html` directamente en el navegador para usar el modo demo (sin publicación real, con datos simulados).

---

## 🔑 Variables de entorno

Copia `.env.example` a `.env` y rellena:

```env
# Servidor
PORT=3000
BASE_URL=http://localhost:3000
SESSION_SECRET=cadena_aleatoria_larga

# IA
ANTHROPIC_API_KEY=sk-ant-...

# Facebook / Instagram (misma app)
FACEBOOK_APP_ID=
FACEBOOK_APP_SECRET=

# LinkedIn
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=

# X / Twitter
X_CLIENT_ID=
X_CLIENT_SECRET=

# TikTok
TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=
```

---

## 🔐 Configurar OAuth por plataforma

### Instagram & Facebook
1. [developers.facebook.com](https://developers.facebook.com/apps/) → Nueva app → Business
2. Añade: **Facebook Login** + **Instagram Graph API**
3. Callback URLs:
   ```
   http://localhost:3000/auth/facebook/callback
   http://localhost:3000/auth/instagram/callback
   ```

### LinkedIn
1. [linkedin.com/developers](https://www.linkedin.com/developers/apps/new)
2. Callback URL: `http://localhost:3000/auth/linkedin/callback`
3. Permisos: `r_liteprofile`, `r_emailaddress`, `w_member_social`

### X / Twitter
1. [developer.twitter.com](https://developer.twitter.com/en/portal/dashboard)
2. Activa OAuth 2.0 · Callback: `http://localhost:3000/auth/x/callback`
3. Permisos: Read and Write

### TikTok
1. [developers.tiktok.com](https://developers.tiktok.com/)
2. Productos: Login Kit + Content Posting API
3. Callback: `http://localhost:3000/auth/tiktok/callback`

---

## 📁 Estructura del proyecto

```
socialhub/
├── index.html        ← Frontend SPA completo (vanilla JS)
├── server.js         ← Backend Node.js + OAuth + proxy IA
├── package.json
├── .env.example      ← Plantilla de configuración
├── .gitignore
└── README.md
```

---

## 🛡️ Seguridad en producción

- Usa HTTPS con certificado SSL
- Cambia `SESSION_SECRET` por una cadena segura aleatoria
- Almacena tokens OAuth en Redis o base de datos (no en memoria)
- Configura CORS con tu dominio real en `server.js`
- Añade rate limiting a los endpoints

---

## 📄 Licencia

MIT © 2025
