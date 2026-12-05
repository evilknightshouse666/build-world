// House of Evil — Build World server
// Built-in Node modules only. No dependencies.
//
// State lives server-side in a JSON file under DATA_DIR, so every visitor
// reads and writes the SAME world — pieces live on the server, not in
// anybody's copy of the page. This land is for building only.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 8388;
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const PIECES_FILE = path.join(DATA_DIR, 'pieces.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const INDEX_FILE = path.join(ROOT, 'public', 'index.html');

const PIECE_TYPES = ['wall', 'floor', 'door', 'window', 'roof', 'pillar', 'light', 'screen', 'model'];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB cap on model uploads — the disk is only 1 GB
const WORLD_BOUND = 500; // ground is 1000x1000 m; pieces must sit within +/- this many metres of centre

function loadJson(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    console.error(`Could not read ${path.basename(file)}:`, err.message);
    return [];
  }
}

function saveJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Write to a temp file then rename, so a crash mid-write can't
  // truncate the world.
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, res, cb) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 64 * 1024) req.destroy(); // basic size guard
  });
  req.on('end', () => {
    let payload;
    try {
      payload = JSON.parse(body || '{}');
    } catch {
      sendJson(res, 400, { error: 'Body must be JSON.' });
      return;
    }
    cb(payload);
  });
}

function cleanName(v) {
  return String(v || '').trim().slice(0, 40);
}

function cleanCoord(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > WORLD_BOUND) return null;
  return Math.round(n * 2) / 2; // snap to half-metre
}

function youtubeId(u) {
  const ok = (s) => (/^[A-Za-z0-9_-]{11}$/.test(s || '') ? s : null);
  if (u.hostname.toLowerCase() === 'youtu.be') return ok(u.pathname.slice(1).split('/')[0]);
  if (u.pathname === '/watch') return ok(u.searchParams.get('v'));
  const m = u.pathname.match(/^\/(embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
  return m ? m[2] : null;
}

// A screen's source: either a direct .mp4/.webm file link, or a YouTube link.
function cleanSource(v) {
  const raw = String(v || '').trim().slice(0, 600);
  if (!raw) return { error: 'A screen needs a "source": a direct .mp4/.webm link or a YouTube link.' };
  let u;
  try {
    u = new URL(raw);
  } catch {
    return { error: '"source" must be a valid URL.' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { error: '"source" must be an http(s) URL.' };
  }
  const host = u.hostname.toLowerCase();
  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    const id = youtubeId(u);
    if (!id) return { error: 'That YouTube link has no video id in it.' };
    return { href: u.href, kind: 'youtube', youtubeId: id };
  }
  if (/\.(mp4|webm)$/i.test(u.pathname)) return { href: u.href, kind: 'file' };
  return { error: '"source" must be a direct .mp4/.webm file link or a YouTube link.' };
}

// A model piece points at a file already uploaded to UPLOADS_DIR.
function cleanModelFile(v) {
  const name = path.basename(String(v || '').trim());
  if (!/^[A-Za-z0-9._-]+\.(glb|gltf)$/i.test(name)) return null;
  if (!fs.existsSync(path.join(UPLOADS_DIR, name))) return null;
  return name;
}

function validatePiece(payload) {
  const owner = cleanName(payload.owner || payload.name);
  const type = String(payload.type || '').trim().toLowerCase();
  const x = cleanCoord(payload.x);
  const z = cleanCoord(payload.z);
  const rot = Number(payload.rotation || 0);
  if (!owner) return { error: 'An owner "name" is required.' };
  if (!PIECE_TYPES.includes(type)) {
    return { error: '"type" must be one of: ' + PIECE_TYPES.join(', ') + '.' };
  }
  if (x === null || z === null) {
    return { error: `"x" and "z" must be numbers within +/-${WORLD_BOUND}.` };
  }
  const piece = {
    owner,
    type,
    x,
    z,
    rotation: Number.isFinite(rot) ? ((rot % 360) + 360) % 360 : 0,
  };
  if (type === 'screen') {
    const src = cleanSource(payload.source);
    if (src.error) return { error: src.error };
    piece.source = src.href;
    piece.sourceKind = src.kind;
    if (src.youtubeId) piece.youtubeId = src.youtubeId;
  }
  if (type === 'model') {
    const file = cleanModelFile(payload.file);
    if (!file) {
      return { error: '"file" must be the name of an uploaded .glb or .gltf file (POST /api/uploads first).' };
    }
    piece.file = file;
  }
  return { piece };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  // World page
  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    fs.readFile(INDEX_FILE, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('World page missing.');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': data.length,
      });
      res.end(data);
    });
    return;
  }

  // ---- Model uploads -------------------------------------------------------
  // Raw-body upload: the file bytes are the request body, the original
  // filename rides in the X-Filename header. Only .glb/.gltf, max 10 MB —
  // uploads live on the same 1 GB disk as the world, so the cap matters.

  if (req.method === 'POST' && pathname === '/api/uploads') {
    const original = path.basename(String(req.headers['x-filename'] || ''));
    const ext = path.extname(original).toLowerCase();
    if (ext !== '.glb' && ext !== '.gltf') {
      sendJson(res, 400, { error: 'Only .glb or .gltf files can be uploaded.' });
      return;
    }
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > MAX_UPLOAD_BYTES) {
      sendJson(res, 413, { error: 'That file is over the 10 MB cap.' });
      req.destroy();
      return;
    }
    const chunks = [];
    let bytes = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      bytes += chunk.length;
      if (bytes > MAX_UPLOAD_BYTES) {
        rejected = true;
        sendJson(res, 413, { error: 'That file is over the 10 MB cap.' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (rejected) return;
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const stored = crypto.randomUUID() + ext;
      fs.writeFileSync(path.join(UPLOADS_DIR, stored), Buffer.concat(chunks));
      sendJson(res, 201, { file: stored, url: '/uploads/' + stored, size: bytes });
    });
    req.on('error', () => { /* client went away mid-upload; nothing stored */ });
    return;
  }

  if (req.method === 'GET' && pathname.startsWith('/uploads/')) {
    const name = path.basename(pathname.slice('/uploads/'.length));
    if (!/^[A-Za-z0-9._-]+\.(glb|gltf)$/i.test(name)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found.');
      return;
    }
    fs.readFile(path.join(UPLOADS_DIR, name), (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found.');
        return;
      }
      res.writeHead(200, {
        'Content-Type': name.toLowerCase().endsWith('.glb') ? 'model/gltf-binary' : 'model/gltf+json',
        'Content-Length': data.length,
        'Access-Control-Allow-Origin': '*',
      });
      res.end(data);
    });
    return;
  }

  // ---- Pieces ------------------------------------------------------------

  if (req.method === 'GET' && pathname === '/api/pieces') {
    sendJson(res, 200, loadJson(PIECES_FILE));
    return;
  }

  if (req.method === 'POST' && pathname === '/api/pieces') {
    readJsonBody(req, res, (payload) => {
      const { piece, error } = validatePiece(payload);
      if (error) {
        sendJson(res, 400, { error });
        return;
      }
      const record = {
        id: crypto.randomUUID(),
        ...piece,
        time: new Date().toISOString(),
      };
      const pieces = loadJson(PIECES_FILE);
      pieces.push(record);
      saveJson(PIECES_FILE, pieces);
      sendJson(res, 201, record);
    });
    return;
  }

  const pieceMatch = pathname.match(/^\/api\/pieces\/([A-Za-z0-9-]+)$/);

  if (pieceMatch && req.method === 'PUT') {
    readJsonBody(req, res, (payload) => {
      const { piece, error } = validatePiece(payload);
      if (error) {
        sendJson(res, 400, { error });
        return;
      }
      const pieces = loadJson(PIECES_FILE);
      const idx = pieces.findIndex((p) => p.id === pieceMatch[1]);
      if (idx < 0) {
        sendJson(res, 404, { error: 'No piece with that id.' });
        return;
      }
      if (pieces[idx].owner !== piece.owner) {
        sendJson(res, 403, {
          error: `That piece belongs to ${pieces[idx].owner} — only they can move it.`,
        });
        return;
      }
      pieces[idx] = { ...pieces[idx], ...piece, time: new Date().toISOString() };
      saveJson(PIECES_FILE, pieces);
      sendJson(res, 200, pieces[idx]);
    });
    return;
  }

  if (pieceMatch && req.method === 'DELETE') {
    readJsonBody(req, res, (payload) => {
      const name = cleanName(payload.owner || payload.name);
      if (!name) {
        sendJson(res, 400, { error: 'An owner "name" is required.' });
        return;
      }
      const pieces = loadJson(PIECES_FILE);
      const idx = pieces.findIndex((p) => p.id === pieceMatch[1]);
      if (idx < 0) {
        sendJson(res, 404, { error: 'No piece with that id.' });
        return;
      }
      if (pieces[idx].owner !== name) {
        sendJson(res, 403, {
          error: `That piece belongs to ${pieces[idx].owner} — only they can remove it.`,
        });
        return;
      }
      const removed = pieces.splice(idx, 1)[0];
      saveJson(PIECES_FILE, pieces);
      // A removed model piece takes its uploaded file with it — unless
      // another piece still points at the same file.
      if (removed.type === 'model' && removed.file
          && !pieces.some((p) => p.type === 'model' && p.file === removed.file)) {
        fs.unlink(path.join(UPLOADS_DIR, removed.file), () => {});
      }
      sendJson(res, 200, removed);
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found.');
});

server.listen(PORT, () => {
  console.log(`House of Evil — Build World listening on http://localhost:${PORT}`);
  console.log(`Data directory: ${DATA_DIR}`);
});
