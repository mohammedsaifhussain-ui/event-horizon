import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PORT = 3001;
const STATE_FILE = path.resolve('server/state.json');

let state = {
  palette: 0,
  polytope: 0,
  wSpeed: 0.45,
  exposure: 0.92,
  lensing: 1.0,
  diskSpeed: 0.9,
  quality: 1,
  totalShockwaves: 0
};

if (fs.existsSync(STATE_FILE)) {
  try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }; } catch {}
}

const ALLOWED = new Set(['palette', 'polytope', 'wSpeed', 'exposure', 'lensing', 'diskSpeed', 'quality']);
const saveState = () => {
  try { fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); } catch {}
};

const clients = new Map(); // clientId -> res
const cursors = new Map(); // clientId -> { x, y, t }

const send = (res, event, data) => {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

const broadcast = (event, data, excludeId = null) => {
  for (const [id, res] of clients) {
    if (id === excludeId) continue;
    try { send(res, event, data); } catch {}
  }
};

const readBody = (req) => new Promise((resolve, reject) => {
  let body = '';
  req.on('data', (c) => {
    body += c;
    if (body.length > 16384) reject(new Error('Too large'));
  });
  req.on('end', () => {
    try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(e); }
  });
});

// Real OS memory & live peer heartbeat every 1s
setInterval(() => {
  const now = Date.now();
  for (const [id, c] of cursors) {
    if (now - c.t > 5000) cursors.delete(id);
  }
  const memUsedPct = Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100);
  broadcast('heartbeat', {
    uptime: Math.floor(process.uptime()),
    peers: clients.size,
    memUsedPct,
    totalShockwaves: state.totalShockwaves
  });
}, 1000);

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const p = url.pathname;

  if (p === '/' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      status: 'ok',
      service: 'event-horizon-4d-sync',
      hint: 'Open the Vite frontend URL (usually http://localhost:5173) in your browser.',
      peers: clients.size,
      totalShockwaves: state.totalShockwaves
    }));
  }

  if (p === '/api/stream' && req.method === 'GET') {
    const id = (url.searchParams.get('id') || Math.random().toString(36).slice(2, 10)).slice(0, 24);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive'
    });
    res.flushHeaders?.();
    clients.set(id, res);
    const memUsedPct = Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100);
    send(res, 'init', { ...state, peers: clients.size, memUsedPct });
    broadcast('peers', { peers: clients.size });

    req.on('close', () => {
      clients.delete(id);
      cursors.delete(id);
      broadcast('peerLeave', { id, peers: clients.size });
    });
    return;
  }

  if (p === '/api/state' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ...state, peers: clients.size }));
  }

  if (p === '/api/cursor' && req.method === 'POST') {
    try {
      const data = await readBody(req);
      if (data.id && typeof data.x === 'number' && typeof data.y === 'number') {
        const entry = {
          id: String(data.id).slice(0, 24),
          x: Math.max(-1, Math.min(1, data.x)),
          y: Math.max(-1, Math.min(1, data.y)),
          t: Date.now()
        };
        cursors.set(entry.id, entry);
        broadcast('cursor', entry, entry.id);
      }
      res.writeHead(204);
      return res.end();
    } catch {
      res.writeHead(400);
      return res.end('Bad JSON');
    }
  }

  if (p === '/api/click' && req.method === 'POST') {
    try {
      const data = await readBody(req);
      state.totalShockwaves++;
      saveState();
      broadcast('pulse', {
        id: data.id || null,
        x: typeof data.x === 'number' ? data.x : 0,
        y: typeof data.y === 'number' ? data.y : 0,
        totalShockwaves: state.totalShockwaves
      }, data.id || null);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ totalShockwaves: state.totalShockwaves }));
    } catch {
      res.writeHead(400);
      return res.end('Bad JSON');
    }
  }

  if (p === '/api/preset' && req.method === 'POST') {
    try {
      const data = await readBody(req);
      for (const [k, v] of Object.entries(data)) {
        if (ALLOWED.has(k) && typeof v === 'number' && Number.isFinite(v)) {
          state[k] = v;
        }
      }
      saveState();
      broadcast('preset', state, data.id || null);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ saved: true, state }));
    } catch {
      res.writeHead(400);
      return res.end('Bad JSON');
    }
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, () => console.log(`[4D SYNC BACKEND] Live on http://localhost:${PORT}`));
