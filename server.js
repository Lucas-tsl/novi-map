// Serveur de la ville du Groupe Novi : sert la page et relie les visiteurs en ligne
// (positions, chat de proximité, mise en relation pour la voix en pair-à-pair).
// Lancer : npm install puis npm start  →  http://localhost:5173
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 5173;
const ROOT = __dirname;
const MAX_PLAYERS = 40, MAX_PER_IP = 4;
const { cleanMessage, nameAllowed } = require('./moderation');
// Sites autorisés à se connecter au chat (séparés par des virgules), ex. https://lucas-troteseil.fr. Vide = tous.
const ALLOWED = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.woff2':'font/woff2', '.glb':'model/gltf-binary' };
const HIDDEN = /(^|[\\/])(\.|node_modules|server\.js|package(-lock)?\.json)/;

const server = http.createServer((req, res) => {
  // réveil du serveur (offre gratuite de Render) : réponse vide, appelable depuis le portfolio
  if (req.url === '/ping' || req.url.startsWith('/ping?')) { res.writeHead(204, { 'Access-Control-Allow-Origin':'*', 'Cache-Control':'no-store' }); return res.end(); }
  if (req.url.startsWith('/api/')) { res.writeHead(204); return res.end(); }   // statistiques : ignorées en local
  let rel;
  try { rel = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep) || HIDDEN.test(path.relative(ROOT, file))) { res.writeHead(404); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type':TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length':st.size, 'Cache-Control':'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
});

const wss = new WebSocketServer({ server, path:'/ws', maxPayload:32 * 1024,
  // accepté : les sites autorisés, la page servie par ce serveur lui-même, et localhost pour le développement
  verifyClient:({ origin, req }) => !ALLOWED.length || ALLOWED.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin || '')
    || (origin || '').replace(/^https?:\/\//, '') === req.headers.host });
const clients = new Map();
let nextId = 1;
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const broadcast = (m, except) => { const s = JSON.stringify(m); clients.forEach(c => { if (c !== except && c.ws.readyState === 1) c.ws.send(s); }); };
const pub = c => ({ id:c.id, name:c.name, x:c.x, z:c.z, gy:c.gy, yaw:c.yaw, seat:c.seat, voice:c.voice });
const num = (v, lo, hi, d = 0) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
function cleanName(raw) {
  let n = String(raw || '').replace(/[\u0000-\u001f\u007f<>"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  if (n.length < 2 || !nameAllowed(n)) n = 'Visiteur' + (100 + Math.floor(Math.random() * 900));
  const taken = new Set([...clients.values()].map(c => c.name.toLowerCase()));
  let out = n, k = 2; while (taken.has(out.toLowerCase())) out = n.slice(0, 13) + ' ' + k++;
  return out;
}

/* Relais TURN pour la voix : sans lui, deux visiteurs sur des réseaux fermés (4G, entreprise) ne s'entendent pas.
   Option 1 : Cloudflare Realtime TURN (0,05 $/Go relayé) → CF_TURN_KEY_ID (identifiant de la clé) + CF_TURN_API_TOKEN (secret de la clé)
   Option 2 : n'importe quel serveur TURN → TURN_URLS (séparées par des virgules) + TURN_USERNAME + TURN_CREDENTIAL */
const STUN = { urls:['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
let iceCache = { list:null, until:0 };
async function iceServers() {
  if (iceCache.list && Date.now() < iceCache.until) return iceCache.list;
  let list = [STUN];
  try {
    if (process.env.CF_TURN_KEY_ID && process.env.CF_TURN_API_TOKEN) {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${process.env.CF_TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method:'POST', headers:{ Authorization:`Bearer ${process.env.CF_TURN_API_TOKEN}`, 'Content-Type':'application/json' }, body:JSON.stringify({ ttl:86400 }) });
      if (r.ok) { const d = await r.json(); list = [STUN, ...[].concat(d.iceServers || [])]; }
      else console.warn('TURN Cloudflare : réponse', r.status);
    } else if (process.env.TURN_URLS) {
      list = [STUN, { urls:process.env.TURN_URLS.split(',').map(u => u.trim()).filter(Boolean), username:process.env.TURN_USERNAME, credential:process.env.TURN_CREDENTIAL }];
    }
  } catch (e) { console.warn('TURN :', e.message); }
  iceCache = { list, until:Date.now() + (list.length > 1 ? 12 * 3600e3 : 600e3) };   // identifiants valables 24 h : renouvelés toutes les 12 h
  return list;
}
const perIp = new Map();
const sys = (c, text) => send(c.ws, { t:'sys', text });
wss.on('connection', (ws, req) => {
  // derrière Render, l'adresse du visiteur est la première de x-forwarded-for
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (clients.size >= MAX_PLAYERS) { ws.close(1013, 'complet'); return; }
  if ((perIp.get(ip) || 0) >= MAX_PER_IP) { ws.close(1008, 'trop de connexions'); return; }
  perIp.set(ip, (perIp.get(ip) || 0) + 1);
  ws.once('close', () => { const n = (perIp.get(ip) || 1) - 1; if (n > 0) perIp.set(ip, n); else perIp.delete(ip); });
  const c = { id:String(nextId++), name:null, x:0, z:6, gy:0, yaw:0, seat:0, voice:false, alive:true, ws,
    lastChat:0, burst:[], lastText:'', repeats:0, strikes:[], mutedUntil:0, signals:[] };
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', async raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (!c.name) {
      if (m.t !== 'hello') return;
      c.name = cleanName(m.name);
      const ice = await iceServers();
      if (ws.readyState !== 1 || clients.has(c.id)) return;
      send(ws, { t:'welcome', id:c.id, name:c.name, players:[...clients.values()].map(pub), ice });
      clients.set(c.id, c);
      broadcast({ t:'join', ...pub(c) }, c);
      return;
    }
    switch (m.t) {
      case 'pos':
        c.x = num(m.x, -40, 40); c.z = num(m.z, -40, 40); c.gy = num(m.gy, -2, 12); c.yaw = num(m.yaw, -100, 100); c.seat = m.seat ? 1 : 0;
        broadcast({ t:'pos', id:c.id, x:c.x, z:c.z, gy:c.gy, yaw:c.yaw, seat:c.seat }, c);
        break;
      case 'chat': {
        const now = Date.now();
        if (now < c.mutedUntil) { sys(c, `Chat bloqué encore ${Math.ceil((c.mutedUntil - now) / 1000)} s.`); return; }
        if (now - c.lastChat < 700) return;
        c.burst = c.burst.filter(t => now - t < 10000);
        if (c.burst.length >= 5) { sys(c, 'Doucement : 5 messages maximum toutes les 10 secondes.'); return; }
        const { text, flagged } = cleanMessage(m.text);
        if (!text) return;
        const key = text.toLowerCase();
        c.repeats = key === c.lastText ? c.repeats + 1 : 0; c.lastText = key;
        if (c.repeats >= 2) { sys(c, 'Message identique déjà envoyé.'); return; }
        c.lastChat = now; c.burst.push(now);
        if (flagged) {
          c.strikes = c.strikes.filter(t => now - t < 120000); c.strikes.push(now);
          if (c.strikes.length >= 3) { c.mutedUntil = now + 5 * 60000; c.strikes = []; sys(c, 'Langage inapproprié : chat bloqué 5 minutes.'); return; }
          sys(c, 'Votre message a été filtré. Restez courtois, s’il vous plaît.');
        }
        broadcast({ t:'chat', id:c.id, name:c.name, text, x:c.x, z:c.z }, c);
        send(ws, { t:'echo', text });
        break; }
      case 'signal': {
        const now = Date.now(); c.signals = c.signals.filter(t => now - t < 10000);
        if (c.signals.length >= 60) return; c.signals.push(now);
        const target = clients.get(String(m.to));
        if (target && m.data && typeof m.data === 'object') send(target.ws, { t:'signal', from:c.id, data:m.data });
        break; }
      case 'voice':
        c.voice = !!m.on; broadcast({ t:'voice', id:c.id, on:c.voice }, c);
        break;
    }
  });
  ws.on('close', () => { if (clients.delete(c.id)) broadcast({ t:'leave', id:c.id }); });
});
setInterval(() => clients.forEach(c => { if (!c.alive) return c.ws.terminate(); c.alive = false; c.ws.ping(); }), 20000);

server.listen(PORT, () => console.log(`Ville Groupe Novi : http://localhost:${PORT}`));
