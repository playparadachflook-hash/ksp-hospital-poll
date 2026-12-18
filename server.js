const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3050;
const ADMIN_USER = 'admin';
const ADMIN_PASS = 'admin11101';
const adminSessions = new Set();
const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DB_PATH = path.join(DATA_DIR, 'poll.db');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS poll_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    title TEXT NOT NULL DEFAULT 'โปรแกรมโหวตคะแนน โรงพยาบาลโคกศรีสุพรรณ',
    is_closed INTEGER NOT NULL DEFAULT 0,
    closed_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    normalized_name TEXT NOT NULL UNIQUE,
    votes_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS voters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    display_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL UNIQUE,
    candidate_id INTEGER NOT NULL,
    voted_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    max_votes INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id INTEGER NOT NULL,
    voter_display_name TEXT NOT NULL,
    voter_normalized_name TEXT NOT NULL,
    candidate_id INTEGER NOT NULL,
    voted_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE,
    FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
  );
`);

// Initialize default poll settings if missing
db.prepare(`
  INSERT OR IGNORE INTO poll_settings (id, title, is_closed)
  VALUES (1, 'โปรแกรมโหวตคะแนน โรงพยาบาลโคกศรีสุพรรณ', 0)
`).run();

db.prepare(`
  UPDATE poll_settings
  SET title = 'โปรแกรมโหวตคะแนน โรงพยาบาลโคกศรีสุพรรณ'
  WHERE id = 1 AND title = 'โพลโหวตสะสมคะแนน'
`).run();

// Ensure at least one topic exists on initial setup
const topicCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM topics').get();
if (topicCountRow.cnt === 0) {
  const settingsRow = db.prepare('SELECT title FROM poll_settings WHERE id = 1').get();
  const defaultTitle = settingsRow && settingsRow.title ? settingsRow.title : 'โหวตทั่วไป';
  const info = db
    .prepare('INSERT INTO topics (title, max_votes, sort_order) VALUES (?, 1, 1)')
    .run(defaultTitle);
  const firstTopicId = Number(info.lastInsertRowid);

  // Migrate any legacy rows from voters into votes
  const legacyVoters = db.prepare('SELECT display_name, normalized_name, candidate_id, voted_at FROM voters').all();
  const insertVote = db.prepare(
    'INSERT INTO votes (topic_id, voter_display_name, voter_normalized_name, candidate_id, voted_at) VALUES (?, ?, ?, ?, ?)'
  );
  for (const v of legacyVoters) {
    insertVote.run(firstTopicId, v.display_name, v.normalized_name, v.candidate_id, v.voted_at);
  }
}

// Seed initial sample candidates only if database has never been seeded and is empty
const candidateCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM candidates').get();
const voterCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM voters').get();
if (candidateCountRow.cnt === 0 && voterCountRow.cnt === 0) {
  const sampleNames = [
    'สมชาย ใจดี',
    'สมหญิง รักเรียน',
    'อนันต์ พัฒนา',
    'กัญญา สุขสันต์',
    'ปกรณ์ วีระชัย',
    'นภัสสร แสงทอง',
  ];
  const insertStmt = db.prepare(
    'INSERT OR IGNORE INTO candidates (name, normalized_name) VALUES (?, ?)'
  );
  for (const name of sampleNames) {
    insertStmt.run(name, normalizeName(name));
  }
}

function normalizeName(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function stripThaiPrefix(name) {
  return String(name || '')
    .trim()
    .replace(/^(?:นางสาว|น\.ส\.|น\.ส|นาง|นาย)\s*/u, '')
    .trim();
}

function normalizeVoterKey(name) {
  return normalizeName(stripThaiPrefix(name));
}

function findPersonnelByName(name) {
  const key = normalizeVoterKey(name);
  if (!key) return null;
  const rows = db.prepare('SELECT id, name FROM candidates').all();
  return rows.find((row) => normalizeVoterKey(row.name) === key) || null;
}

function cleanDisplayName(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function isAdmin(req) {
  const cookies = parseCookies(req);
  return Boolean(cookies.admin_session && adminSessions.has(cookies.admin_session));
}

function requireAdmin(req, res) {
  if (!isAdmin(req)) {
    sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบแอดมินก่อนใช้งานส่วนนี้' });
    return false;
  }
  return true;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function getPollState() {
  const settings = db
    .prepare('SELECT id, title, is_closed, closed_at, updated_at FROM poll_settings WHERE id = 1')
    .get();
  const candidateCountRow = db
    .prepare('SELECT COUNT(*) AS candidate_count FROM candidates')
    .get();
  const voteStats = db
    .prepare('SELECT COUNT(*) AS total_votes, COUNT(DISTINCT voter_normalized_name) AS total_voters FROM votes')
    .get();
  const topics = db
    .prepare('SELECT id, title, max_votes AS maxVotes, sort_order AS sortOrder FROM topics ORDER BY sort_order ASC, id ASC')
    .all();
  return {
    title: settings.title,
    isClosed: Boolean(settings.is_closed),
    closedAt: settings.closed_at,
    updatedAt: settings.updated_at,
    candidateCount: candidateCountRow.candidate_count,
    totalVotes: voteStats.total_votes,
    totalVoters: voteStats.total_voters,
    topics,
  };
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const fullPath = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(fullPath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      res.writeHead(500);
      res.end('Internal Server Error');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  try {
    // Admin Auth
    if (pathname === '/api/admin/me' && req.method === 'GET') {
      return sendJson(res, 200, { isAdmin: isAdmin(req) });
    }

    if (pathname === '/api/admin/login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');

      if (username !== ADMIN_USER || password !== ADMIN_PASS) {
        return sendJson(res, 401, { error: 'ชื่อผู้ใช้หรือรหัสผ่านแอดมินไม่ถูกต้อง' });
      }

      const token = crypto.randomBytes(24).toString('hex');
      adminSessions.add(token);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': `admin_session=${token}; HttpOnly; SameSite=Lax; Path=/`,
      });
      res.end(JSON.stringify({ ok: true, isAdmin: true }));
      return;
    }

    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      const cookies = parseCookies(req);
      if (cookies.admin_session) {
        adminSessions.delete(cookies.admin_session);
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': 'admin_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
      });
      res.end(JSON.stringify({ ok: true, isAdmin: false }));
      return;
    }

    // Poll state
    if (pathname === '/api/poll' && req.method === 'GET') {
      return sendJson(res, 200, getPollState());
    }

    if (pathname === '/api/poll' && req.method === 'PUT') {
      if (!requireAdmin(req, res)) return;
      const body = await readJsonBody(req);
      const current = db.prepare('SELECT title, is_closed, closed_at FROM poll_settings WHERE id = 1').get();
      const nextTitle = typeof body.title === 'string' && body.title.trim()
        ? cleanDisplayName(body.title)
        : current.title;
      const nextClosed = typeof body.isClosed === 'boolean'
        ? (body.isClosed ? 1 : 0)
        : current.is_closed;
      const closedAtSql = nextClosed === 1
        ? (current.is_closed === 1 ? current.closed_at : new Date().toISOString())
        : null;

      db.prepare(`
        UPDATE poll_settings
        SET title = ?, is_closed = ?, closed_at = ?, updated_at = datetime('now', 'localtime')
        WHERE id = 1
      `).run(nextTitle, nextClosed, closedAtSql);

      return sendJson(res, 200, getPollState());
    }

    if (pathname === '/api/poll/reset' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec('DELETE FROM votes');
        db.exec('DELETE FROM voters');
        db.exec('UPDATE candidates SET votes_count = 0');
        db.exec(`
          UPDATE poll_settings
          SET is_closed = 0, closed_at = NULL, updated_at = datetime('now', 'localtime')
          WHERE id = 1
        `);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return sendJson(res, 200, { ok: true, poll: getPollState() });
    }

    // Topics CRUD (GET is public, POST/PUT/DELETE are Admin only)
    if (pathname === '/api/topics' && req.method === 'GET') {
      const topics = db
        .prepare('SELECT id, title, max_votes AS maxVotes, sort_order AS sortOrder FROM topics ORDER BY sort_order ASC, id ASC')
        .all();
      return sendJson(res, 200, { topics });
    }

    if (pathname === '/api/topics' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const body = await readJsonBody(req);
      const title = cleanDisplayName(body.title);
      const maxVotes = Number(body.maxVotes);

      if (!title) {
        return sendJson(res, 400, { error: 'กรุณาระบุชื่อหัวเรื่องที่โหวต' });
      }
      if (!Number.isInteger(maxVotes) || maxVotes < 1 || maxVotes > 100) {
        return sendJson(res, 400, { error: 'จำนวนโหวตต้องเป็นตัวเลขตั้งแต่ 1 ถึง 100' });
      }

      const maxOrderRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM topics').get();
      const info = db
        .prepare('INSERT INTO topics (title, max_votes, sort_order) VALUES (?, ?, ?)')
        .run(title, maxVotes, maxOrderRow.m + 1);

      const created = db
        .prepare('SELECT id, title, max_votes AS maxVotes, sort_order AS sortOrder FROM topics WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      return sendJson(res, 201, { topic: created, poll: getPollState() });
    }

    const topicIdMatch = pathname.match(/^\/api\/topics\/(\d+)$/);
    if (topicIdMatch && req.method === 'PUT') {
      if (!requireAdmin(req, res)) return;
      const id = Number(topicIdMatch[1]);
      const body = await readJsonBody(req);
      const title = cleanDisplayName(body.title);
      const maxVotes = Number(body.maxVotes);

      if (!title) {
        return sendJson(res, 400, { error: 'กรุณาระบุชื่อหัวเรื่องที่โหวต' });
      }
      if (!Number.isInteger(maxVotes) || maxVotes < 1 || maxVotes > 100) {
        return sendJson(res, 400, { error: 'จำนวนโหวตต้องเป็นตัวเลขตั้งแต่ 1 ถึง 100' });
      }

      const result = db
        .prepare('UPDATE topics SET title = ?, max_votes = ? WHERE id = ?')
        .run(title, maxVotes, id);
      if (result.changes === 0) {
        return sendJson(res, 404, { error: 'ไม่พบหัวเรื่องนี้ในระบบ' });
      }
      const updated = db
        .prepare('SELECT id, title, max_votes AS maxVotes, sort_order AS sortOrder FROM topics WHERE id = ?')
        .get(id);
      return sendJson(res, 200, { topic: updated, poll: getPollState() });
    }

    if (topicIdMatch && req.method === 'DELETE') {
      if (!requireAdmin(req, res)) return;
      const id = Number(topicIdMatch[1]);
      const result = db.prepare('DELETE FROM topics WHERE id = ?').run(id);
      if (result.changes === 0) {
        return sendJson(res, 404, { error: 'ไม่พบหัวเรื่องนี้ในระบบ' });
      }
      return sendJson(res, 200, { ok: true, poll: getPollState() });
    }

    // Candidates list & autocomplete search
    if (pathname === '/api/candidates' && req.method === 'GET') {
      const q = normalizeName(reqUrl.searchParams.get('q') || '');
      const qStripped = normalizeVoterKey(reqUrl.searchParams.get('q') || '');
      const admin = isAdmin(req);
      const all = db
        .prepare('SELECT id, name, votes_count, created_at FROM candidates ORDER BY votes_count DESC, name ASC')
        .all();

      const formatItem = (item) =>
        admin ? item : { id: item.id, name: item.name };

      if (!q) {
        return sendJson(res, 200, { candidates: all.map(formatItem) });
      }

      const matched = all
        .filter((item) => {
          const full = normalizeName(item.name);
          const noPrefix = normalizeVoterKey(item.name);
          return full.includes(q) || (qStripped && noPrefix.includes(qStripped));
        })
        .sort((a, b) => {
          const aStarts = (normalizeName(a.name).startsWith(q) || (qStripped && normalizeVoterKey(a.name).startsWith(qStripped))) ? 0 : 1;
          const bStarts = (normalizeName(b.name).startsWith(q) || (qStripped && normalizeVoterKey(b.name).startsWith(qStripped))) ? 0 : 1;
          if (aStarts !== bStarts) return aStarts - bStarts;
          return a.name.localeCompare(b.name, 'th');
        })
        .map(formatItem);

      return sendJson(res, 200, { candidates: matched });
    }

    // Add single or multiple candidates
    if (pathname === '/api/candidates' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const body = await readJsonBody(req);
      const rawList = Array.isArray(body.names)
        ? body.names
        : typeof body.name === 'string'
          ? [body.name]
          : [];

      const cleaned = rawList
        .map(cleanDisplayName)
        .filter((n) => n.length > 0);

      if (cleaned.length === 0) {
        return sendJson(res, 400, { error: 'กรุณาระบุชื่ออย่างน้อย 1 ชื่อ' });
      }

      const insertStmt = db.prepare(
        'INSERT OR IGNORE INTO candidates (name, normalized_name) VALUES (?, ?)'
      );
      let added = 0;
      let skipped = 0;
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const name of cleaned) {
          const result = insertStmt.run(name, normalizeName(name));
          if (result.changes > 0) added += 1;
          else skipped += 1;
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return sendJson(res, 201, { added, skipped });
    }

    // Delete all candidates
    if (pathname === '/api/candidates' && req.method === 'DELETE') {
      if (!requireAdmin(req, res)) return;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec('DELETE FROM votes');
        db.exec('DELETE FROM voters');
        db.exec('DELETE FROM candidates');
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return sendJson(res, 200, { ok: true });
    }

    // Delete one candidate
    const candidateIdMatch = pathname.match(/^\/api\/candidates\/(\d+)$/);
    if (candidateIdMatch && req.method === 'DELETE') {
      if (!requireAdmin(req, res)) return;
      const id = Number(candidateIdMatch[1]);
      const result = db.prepare('DELETE FROM candidates WHERE id = ?').run(id);
      if (result.changes === 0) {
        return sendJson(res, 404, { error: 'ไม่พบรายชื่อนี้ในระบบ' });
      }
      return sendJson(res, 200, { ok: true });
    }

    // Check voter eligibility before entering voting screen
    if (pathname === '/api/voter/check' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const displayName = cleanDisplayName(body.voterName);
      const key = normalizeVoterKey(displayName);

      if (!key) {
        return sendJson(res, 400, { error: 'กรุณากรอกชื่อผู้โหวตก่อนเข้าใช้งาน' });
      }

      const poll = getPollState();
      if (poll.isClosed) {
        return sendJson(res, 200, {
          allowed: false,
          pollClosed: true,
          alreadyVoted: false,
          notPersonnel: false,
          message: 'ขณะนี้ปิดรับการโหวตแล้ว',
        });
      }

      const personnel = findPersonnelByName(displayName);
      if (!personnel) {
        return sendJson(res, 200, {
          allowed: false,
          pollClosed: false,
          alreadyVoted: false,
          notPersonnel: true,
          message: 'คุณไม่ใช่บุคลากรโรงพยาบาลโคกศรีสุพรรณ',
        });
      }

      if (!poll.topics || poll.topics.length === 0) {
        return sendJson(res, 200, {
          allowed: false,
          pollClosed: false,
          alreadyVoted: false,
          message: 'ยังไม่มีหัวเรื่องที่เปิดให้โหวต กรุณาติดต่อแอดมิน',
        });
      }

      const voteCounts = db
        .prepare('SELECT topic_id, COUNT(*) AS cnt FROM votes WHERE voter_normalized_name = ? GROUP BY topic_id')
        .all(key);
      const countMap = new Map(voteCounts.map((r) => [r.topic_id, r.cnt]));

      const topicsProgress = poll.topics.map((t) => {
        const usedVotes = countMap.get(t.id) || 0;
        const remainingVotes = Math.max(0, t.maxVotes - usedVotes);
        return {
          id: t.id,
          title: t.title,
          maxVotes: t.maxVotes,
          usedVotes,
          remainingVotes,
        };
      });

      const hasRemaining = topicsProgress.some((t) => t.remainingVotes > 0);
      if (!hasRemaining) {
        return sendJson(res, 200, {
          allowed: false,
          pollClosed: false,
          alreadyVoted: true,
          message: `ชื่อ "${displayName}" ได้ใช้สิทธิ์โหวตครบทุกหัวข้อแล้ว ไม่สามารถเข้าโหวตซ้ำได้`,
        });
      }

      return sendJson(res, 200, {
        allowed: true,
        pollClosed: false,
        alreadyVoted: false,
        voterName: displayName,
        topicsProgress,
      });
    }

    // Submit vote (+1 cumulative score for chosen topic)
    if (pathname === '/api/vote' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const displayName = cleanDisplayName(body.voterName);
      const key = normalizeVoterKey(displayName);
      const candidateId = Number(body.candidateId);
      const requestedTopicId = Number(body.topicId);

      if (!key) {
        return sendJson(res, 400, { error: 'กรุณากรอกชื่อผู้โหวต' });
      }
      if (!Number.isInteger(candidateId) || candidateId <= 0) {
        return sendJson(res, 400, { error: 'กรุณาเลือกชื่อผู้ที่จะโหวตจากฐานข้อมูล' });
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        const settings = db.prepare('SELECT is_closed FROM poll_settings WHERE id = 1').get();
        if (settings.is_closed) {
          db.exec('ROLLBACK');
          return sendJson(res, 403, { error: 'ปิดโหวตแล้ว ไม่สามารถบันทึกคะแนนได้' });
        }

        const personnel = findPersonnelByName(displayName);
        if (!personnel) {
          db.exec('ROLLBACK');
          return sendJson(res, 403, {
            error: 'คุณไม่ใช่บุคลากรโรงพยาบาลโคกศรีสุพรรณ',
            notPersonnel: true,
          });
        }

        const topic = Number.isInteger(requestedTopicId) && requestedTopicId > 0
          ? db.prepare('SELECT id, title, max_votes AS maxVotes FROM topics WHERE id = ?').get(requestedTopicId)
          : db.prepare('SELECT id, title, max_votes AS maxVotes FROM topics ORDER BY sort_order ASC, id ASC LIMIT 1').get();

        if (!topic) {
          db.exec('ROLLBACK');
          return sendJson(res, 404, { error: 'ไม่พบหัวเรื่องที่โหวตในระบบ' });
        }

        const usedRow = db
          .prepare('SELECT COUNT(*) AS cnt FROM votes WHERE topic_id = ? AND voter_normalized_name = ?')
          .get(topic.id, key);
        const usedBefore = usedRow ? usedRow.cnt : 0;

        if (usedBefore >= topic.maxVotes) {
          db.exec('ROLLBACK');
          return sendJson(res, 409, {
            error: `ชื่อ "${displayName}" ใช้สิทธิ์โหวตในหัวข้อ "${topic.title}" ครบ ${topic.maxVotes} ครั้งแล้ว`,
          });
        }

        const candidate = db
          .prepare('SELECT id, name FROM candidates WHERE id = ?')
          .get(candidateId);
        if (!candidate) {
          db.exec('ROLLBACK');
          return sendJson(res, 404, { error: 'ไม่พบชื่อผู้รับการโหวตในฐานข้อมูล' });
        }

        db.prepare(
          'INSERT INTO votes (topic_id, voter_display_name, voter_normalized_name, candidate_id) VALUES (?, ?, ?, ?)'
        ).run(topic.id, displayName, key, candidateId);

        db.prepare(
          'UPDATE candidates SET votes_count = votes_count + 1 WHERE id = ?'
        ).run(candidateId);

        const allTopics = db
          .prepare('SELECT id, title, max_votes AS maxVotes FROM topics ORDER BY sort_order ASC, id ASC')
          .all();
        const counts = db
          .prepare('SELECT topic_id, COUNT(*) AS cnt FROM votes WHERE voter_normalized_name = ? GROUP BY topic_id')
          .all(key);
        const countMap = new Map(counts.map((r) => [r.topic_id, r.cnt]));
        const topicsProgress = allTopics.map((t) => {
          const used = countMap.get(t.id) || 0;
          return {
            id: t.id,
            title: t.title,
            maxVotes: t.maxVotes,
            usedVotes: used,
            remainingVotes: Math.max(0, t.maxVotes - used),
          };
        });

        db.exec('COMMIT');

        const usedAfter = usedBefore + 1;
        return sendJson(res, 200, {
          ok: true,
          voterName: displayName,
          topicId: topic.id,
          topicTitle: topic.title,
          usedVotes: usedAfter,
          maxVotes: topic.maxVotes,
          remainingVotes: Math.max(0, topic.maxVotes - usedAfter),
          topicsProgress,
          candidate: {
            id: candidate.id,
            name: candidate.name,
          },
        });
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }

    // Results & Top 1-2-3-4 Summary per topic + overall (Admin only)
    if (pathname === '/api/results' && req.method === 'GET') {
      if (!requireAdmin(req, res)) return;
      const poll = getPollState();
      const candidates = db.prepare('SELECT id, name FROM candidates ORDER BY id ASC').all();

      const topicResults = poll.topics.map((topic) => {
        const voteRows = db
          .prepare('SELECT candidate_id, COUNT(*) AS cnt FROM votes WHERE topic_id = ? GROUP BY candidate_id')
          .all(topic.id);
        const scoreMap = new Map(voteRows.map((r) => [r.candidate_id, r.cnt]));
        const topicTotal = voteRows.reduce((sum, r) => sum + r.cnt, 0);

        const sorted = candidates
          .map((c) => ({
            id: c.id,
            name: c.name,
            votesCount: scoreMap.get(c.id) || 0,
          }))
          .filter((row) => row.votesCount > 0)
          .sort((a, b) => b.votesCount - a.votesCount || a.id - b.id)
          .map((row, idx) => ({
            rank: idx + 1,
            id: row.id,
            name: row.name,
            votesCount: row.votesCount,
            percentage: topicTotal > 0 ? Math.round((row.votesCount / topicTotal) * 1000) / 10 : 0,
          }));

        return {
          topic: { ...topic, totalVotes: topicTotal },
          top4: sorted.slice(0, 4),
          rankings: sorted.slice(0, 10),
        };
      });

      const overallRows = db
        .prepare('SELECT candidate_id, COUNT(*) AS cnt FROM votes GROUP BY candidate_id')
        .all();
      const overallMap = new Map(overallRows.map((r) => [r.candidate_id, r.cnt]));
      const overallSorted = candidates
        .map((c) => ({
          id: c.id,
          name: c.name,
          votesCount: overallMap.get(c.id) || 0,
        }))
        .filter((row) => row.votesCount > 0)
        .sort((a, b) => b.votesCount - a.votesCount || a.id - b.id)
        .map((row, idx) => ({
          rank: idx + 1,
          id: row.id,
          name: row.name,
          votesCount: row.votesCount,
          percentage: poll.totalVotes > 0 ? Math.round((row.votesCount / poll.totalVotes) * 1000) / 10 : 0,
        }));

      return sendJson(res, 200, {
        poll,
        topicResults,
        top4: overallSorted.slice(0, 4),
        rankings: overallSorted.slice(0, 10),
      });
    }

    // Voters log (Admin only)
    if (pathname === '/api/voters' && req.method === 'GET') {
      if (!requireAdmin(req, res)) return;
      const voters = db
        .prepare(`
          SELECT
            MIN(voter_display_name) AS display_name,
            COUNT(*) AS votes_used,
            MAX(voted_at) AS voted_at
          FROM votes
          GROUP BY voter_normalized_name
          ORDER BY MAX(id) DESC
        `)
        .all();
      return sendJson(res, 200, { voters });
    }

    // Fallback to static files
    if (req.method === 'GET') {
      return serveStatic(req, res, pathname);
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: 'เกิดข้อผิดพลาดในระบบ' });
  }
});

server.listen(PORT, () => {
  console.log(`Poll voting server running at http://localhost:${PORT}`);
});
