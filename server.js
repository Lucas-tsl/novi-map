// Serveur de la ville du Groupe Novi : sert la page et relie les visiteurs en ligne
// (positions, chat de proximité, mise en relation pour la voix en pair-à-pair).
// Lancer : npm install puis npm start  →  http://localhost:5173
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 5173;
const ROOT = __dirname;
const MAX_PLAYERS = 40;
// Sites autorisés à se connecter au chat (séparés par des virgules), ex. https://lucas-troteseil.fr. Vide = tous.
const ALLOWED = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.woff2':'font/woff2', '.glb':'model/gltf-binary' };
const HIDDEN = /(^|[\\/])(\.|node_modules|server\.js|package(-lock)?\.json)/;

const server = http.createServer((req, res) => {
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
  verifyClient:({ origin }) => !ALLOWED.length || ALLOWED.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin || '') });
const clients = new Map();
let nextId = 1;
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const broadcast = (m, except) => { const s = JSON.stringify(m); clients.forEach(c => { if (c !== except && c.ws.readyState === 1) c.ws.send(s); }); };
const pub = c => ({ id:c.id, name:c.name, x:c.x, z:c.z, gy:c.gy, yaw:c.yaw, seat:c.seat, voice:c.voice });
const num = (v, lo, hi, d = 0) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
function cleanName(raw) {
  let n = String(raw || '').replace(/[\u0000-\u001f\u007f<>"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  if (n.length < 2) n = 'Visiteur' + (100 + Math.floor(Math.random() * 900));
  const taken = new Set([...clients.values()].map(c => c.name.toLowerCase()));
  let out = n, k = 2; while (taken.has(out.toLowerCase())) out = n.slice(0, 13) + ' ' + k++;
  return out;
}

wss.on('connection', ws => {
  if (clients.size >= MAX_PLAYERS) { ws.close(1013, 'complet'); return; }
  const c = { id:String(nextId++), name:null, x:0, z:6, gy:0, yaw:0, seat:0, voice:false, lastChat:0, alive:true, ws };
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (!c.name) {
      if (m.t !== 'hello') return;
      c.name = cleanName(m.name);
      send(ws, { t:'welcome', id:c.id, name:c.name, players:[...clients.values()].map(pub) });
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
        const text = String(m.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
        const now = Date.now(); if (!text || now - c.lastChat < 700) return; c.lastChat = now;
        broadcast({ t:'chat', id:c.id, name:c.name, text, x:c.x, z:c.z }, c);
        break; }
      case 'signal': {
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
