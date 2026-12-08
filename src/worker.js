// School Finder worker: serves the static site in docs/ and handles inquiries at POST /api/inquiry.
//
// Bindings and secrets (see README "Inquiries"):
//   ASSETS          static files (docs/), set in wrangler.jsonc
//   DB              D1 database for saving inquiries (optional but recommended)
//   AI              Workers AI, used to translate messages into Japanese and English (optional)
//   RESEND_API_KEY  secret, API key from resend.com (needed to send email)
//   INQUIRY_TO      secret, the inbox that receives inquiries
//   MAIL_FROM       optional, sender address once you verify a domain in Resend
//   INQUIRY_ENABLED variable, set to "true" to switch /api/inquiry back on (off by default: the page doesn't use it)
//   IP_SALT         secret, random text mixed into IP hashes so they can't be reversed (set it in the dashboard)
//   TURNSTILE_SITE_KEY / TURNSTILE_SECRET  optional, Cloudflare Turnstile bot check on the Inquire form
//   MAX_TRANSLATIONS_PER_DAY  optional, site-wide cap on AI translations per day (default 1500)
//   PREPARE_LIMIT   rate limit binding in wrangler.jsonc, a fast per-IP burst limit
//   ADMIN_TOKEN     secret, long random password for the review moderation page (/admin.html). Unset = moderation API off.

const LANGS = { en: 'English', ja: 'Japanese', ne: 'Nepali', zh: 'Chinese', vi: 'Vietnamese', my: 'Burmese' };
const MAX_PER_HOUR = 5;          // per sender, to stop spam floods
const KEEP_DAYS = 365;           // privacy notice promises deletion after 12 months
const TRANSLATE_MODEL = '@cf/meta/m2m100-1.2b';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS inquiries (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, school_id TEXT, school_name TEXT, school_name_en TEXT, prefecture TEXT, student_name TEXT, student_email TEXT, country TEXT, planned_start TEXT, lang TEXT, message TEXT, message_ja TEXT, message_en TEXT, consent INTEGER NOT NULL DEFAULT 0, ip_hash TEXT, email_status TEXT)`,
  `CREATE INDEX IF NOT EXISTS inquiries_created ON inquiries(created_at)`,
  `CREATE INDEX IF NOT EXISTS inquiries_school ON inquiries(school_id)`,
  `CREATE INDEX IF NOT EXISTS inquiries_ip ON inquiries(ip_hash, created_at)`,
  // One row per inquiry a student prepares. No name, email or message is kept: only which school, when and how.
  `CREATE TABLE IF NOT EXISTS inquiry_clicks (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, school_id TEXT NOT NULL, lang TEXT, route TEXT, ip_hash TEXT)`,
  `CREATE INDEX IF NOT EXISTS inquiry_clicks_school ON inquiry_clicks(school_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS inquiry_clicks_ip ON inquiry_clicks(ip_hash, created_at)`,
  `CREATE INDEX IF NOT EXISTS inquiry_clicks_created ON inquiry_clicks(created_at)`,
  // Student reviews. No name or email is collected. Every review starts as 'pending' and only shows once approved.
  `CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, school_id TEXT NOT NULL, lang TEXT, status TEXT NOT NULL DEFAULT 'pending', relation TEXT, start_year INTEGER, end_year INTEGER, jlpt TEXT, next TEXT, next_field TEXT, next_name TEXT, r_teach INTEGER, r_exam INTEGER, r_career INTEGER, r_life INTEGER, r_value INTEGER, title TEXT, body TEXT, ip_hash TEXT, moderated_at TEXT, reply TEXT, reply_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS reviews_school ON reviews(school_id, status)`,
  `CREATE INDEX IF NOT EXISTS reviews_status ON reviews(status, created_at)`,
  `CREATE INDEX IF NOT EXISTS reviews_ip ON reviews(ip_hash, created_at)`,
  // Reports on a review, and schools asking to reply. Contact is optional and meant for schools.
  `CREATE TABLE IF NOT EXISTS review_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, review_id INTEGER NOT NULL, role TEXT, reason TEXT, contact TEXT, ip_hash TEXT, done INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS review_reports_open ON review_reports(done, created_at)`,
];
let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((q) => db.prepare(q)));
  schemaReady = true;
}

const API_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: API_HEADERS });

// Requests must come from a page on this same site. Browsers always send Origin on a POST made with fetch(),
// so a missing or foreign Origin means a script or another website, not our page.
function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

// Reads a JSON body of at most maxBytes, whatever the content-length header claims.
async function readJson(request, maxBytes) {
  if (!(request.headers.get('content-type') || '').includes('application/json')) return { error: json({ ok: false, error: 'bad content type' }, 415) };
  if (Number(request.headers.get('content-length') || 0) > maxBytes) return { error: json({ ok: false, error: 'too large' }, 413) };
  const text = await request.text();
  if (text.length > maxBytes) return { error: json({ ok: false, error: 'too large' }, 413) };
  try { return { body: JSON.parse(text) }; } catch { return { error: json({ ok: false, error: 'bad json' }, 400) }; }
}

async function ipHashOf(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || '';
  if (!ip) return '';
  if (!env.IP_SALT) console.log('IP_SALT is not set: IP hashes use a public default salt');
  return (await sha256(`${env.IP_SALT || 'school-finder'}|${ip}`)).slice(0, 32);
}

// Fast burst limit from the rate limit binding (no database read). Missing binding = no limit here.
async function burstLimited(env, key) {
  if (!env.PREPARE_LIMIT || !key) return false;
  try { const { success } = await env.PREPARE_LIMIT.limit({ key }); return !success; } catch { return false; }
}

// Cloudflare Turnstile: only enforced once TURNSTILE_SECRET is set in the dashboard.
async function turnstileOk(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token || typeof token !== 'string' || token.length > 2048) return false;
  try {
    const form = new FormData();
    form.append('secret', env.TURNSTILE_SECRET);
    form.append('response', token);
    if (ip) form.append('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    const out = await r.json();
    return !!(out && out.success);
  } catch (e) {
    console.log('turnstile verify failed', String(e));
    return false;
  }
}

const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function translate(env, text, source, target) {
  if (!env.AI || !text || source === target) return '';
  try {
    const out = await Promise.race([
      env.AI.run(TRANSLATE_MODEL, { text, source_lang: source, target_lang: target }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000)),
    ]);
    return clip(out && out.translated_text, 8000);
  } catch (e) {
    console.log('translate failed', source, target, String(e));
    return '';
  }
}

function buildEmail(q) {
  const school = q.schoolNameEn ? `${q.schoolName} (${q.schoolNameEn})` : q.schoolName;
  const rows = [
    ['School', `${school} · ${q.schoolId}`],
    ['Prefecture', q.prefecture],
    ['School website', q.website || 'not known'],
    ['Student', q.name],
    ['Student email', q.email],
    ['Country', q.country || 'not given'],
    ['Planned start', q.startLabel || q.start],
    ['Site language', LANGS[q.lang] || q.lang],
  ];
  const blocks = [[`Message (original, ${LANGS[q.lang] || q.lang})`, q.message]];
  if (q.messageJa) blocks.push(['日本語訳（機械翻訳）', q.messageJa]);
  if (q.messageEn) blocks.push(['English translation (machine)', q.messageEn]);

  const text =
    `New inquiry from School Finder\n\n` +
    rows.map(([k, v]) => `${k}: ${v}`).join('\n') +
    '\n\n' + blocks.map(([k, v]) => `--- ${k} ---\n${v}`).join('\n\n') +
    `\n\nReply to this email to answer the student directly. The school has NOT been contacted yet: forward this to the school or contact them yourself.\n`;

  const html =
    `<div style="font:15px/1.5 -apple-system,Segoe UI,sans-serif;color:#121624;max-width:640px">` +
    `<h2 style="margin:0 0 12px">New inquiry: ${esc(school)}</h2>` +
    `<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:3px 12px 3px 0;color:#525a70;vertical-align:top">${esc(k)}</td><td style="padding:3px 0">${esc(v)}</td></tr>`).join('')}</table>` +
    blocks.map(([k, v]) => `<h3 style="margin:18px 0 6px;font-size:15px">${esc(k)}</h3><div style="white-space:pre-wrap;background:#f3f4f8;border-radius:8px;padding:10px 12px">${esc(v)}</div>`).join('') +
    `<p style="color:#525a70;font-size:13px;margin-top:18px">Reply to this email to answer the student directly. The school has <b>not</b> been contacted yet: forward this to the school or contact them yourself.</p></div>`;

  return { subject: `Inquiry: ${q.schoolNameEn || q.schoolName} from ${q.name}`, text, html };
}

async function sendEmail(env, q) {
  const missing = ['RESEND_API_KEY', 'INQUIRY_TO'].filter((k) => !env[k]);
  if (missing.length) return `not configured: missing ${missing.join(' and ')}`;
  const { subject, text, html } = buildEmail(q);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM || 'School Finder <onboarding@resend.dev>',
      to: String(env.INQUIRY_TO).split(',').map((s) => s.trim()).filter(Boolean),
      reply_to: q.email,
      subject: subject.slice(0, 200),
      text,
      html,
    }),
  });
  if (res.ok) return 'sent';
  const detail = (await res.text()).slice(0, 300);
  console.log('resend failed', res.status, detail);
  return `failed ${res.status}`;
}

// Student-to-school inquiries: translate the message into Japanese and count the click.
// The student then sends the email from their own mail app, so nothing personal is stored here.
const MAX_PREPARE_PER_HOUR = 20;           // per IP, counted in D1
const DEFAULT_TRANSLATIONS_PER_DAY = 1500; // whole site, keeps Workers AI use inside the free allowance
async function handlePrepare(request, env) {
  if (!sameOrigin(request)) return json({ ok: false, error: 'origin' }, 403);
  const { body: b, error } = await readJson(request, 20000);
  if (error) return error;
  if (!b || typeof b !== 'object') return json({ ok: false, error: 'bad json' }, 400);
  const schoolId = clip(b.schoolId, 20);
  const lang = Object.hasOwn(LANGS, b.lang) ? b.lang : 'en';
  const route = ['email', 'site', 'none'].includes(b.route) ? b.route : 'none';
  const message = clip(b.message, 3000);
  if (!/^(MOJ|MEXT)-\d+$/.test(schoolId)) return json({ ok: false, error: 'bad school' }, 400);

  const ip = request.headers.get('cf-connecting-ip') || '';
  const ipHash = await ipHashOf(request, env);
  if (await burstLimited(env, ipHash || ip)) return json({ ok: false, error: 'too many' }, 429);
  if (!(await turnstileOk(env, b.ts, ip))) return json({ ok: false, error: 'bot check failed' }, 403);

  let overDailyCap = false;
  if (env.DB) {
    await ensureSchema(env.DB);
    if (ipHash) {
      const since = new Date(Date.now() - 3600e3).toISOString();
      const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM inquiry_clicks WHERE ip_hash = ? AND created_at > ?').bind(ipHash, since).first();
      if (row && row.n >= MAX_PREPARE_PER_HOUR) return json({ ok: false, error: 'too many' }, 429);
    }
    const cap = Number(env.MAX_TRANSLATIONS_PER_DAY) || DEFAULT_TRANSLATIONS_PER_DAY;
    const day = await env.DB.prepare('SELECT COUNT(*) AS n FROM inquiry_clicks WHERE created_at > ?').bind(new Date(Date.now() - 864e5).toISOString()).first();
    overDailyCap = !!(day && day.n >= cap);
    await env.DB.prepare('INSERT INTO inquiry_clicks (created_at, school_id, lang, route, ip_hash) VALUES (?,?,?,?,?)')
      .bind(new Date().toISOString(), schoolId, lang, route, ipHash).run();
  }
  if (overDailyCap) console.log('daily translation cap reached, skipping translation');
  const ja = lang === 'ja' || !message || overDailyCap ? '' : await translate(env, message, lang, 'ja');
  return json({ ok: true, ja });
}

async function handleInquiry(request, env) {
  // Off unless switched on: the page doesn't use this endpoint now, and it stores personal data and sends email.
  if (env.INQUIRY_ENABLED !== 'true') return json({ ok: false, error: 'not available' }, 410);
  // Only accept posts from this site.
  if (!sameOrigin(request)) return json({ ok: false, error: 'origin' }, 403);
  const { body: b, error } = await readJson(request, 20000);
  if (error) return error;
  if (!b || typeof b !== 'object') return json({ ok: false, error: 'bad json' }, 400);

  // Hidden field that people never fill in; bots often do. Pretend success.
  if (clip(b.hp, 200)) return json({ ok: true });

  const q = {
    schoolId: clip(b.schoolId, 20),
    schoolName: clip(b.schoolName, 200),
    schoolNameEn: clip(b.schoolNameEn, 200),
    prefecture: clip(b.prefecture, 20),
    website: /^https?:\/\//.test(String(b.website || '')) ? clip(b.website, 300) : '',
    name: clip(b.name, 120),
    email: clip(b.email, 200),
    country: clip(b.country, 80),
    start: clip(b.start, 20),
    startLabel: clip(b.startLabel, 60),
    message: clip(b.message, 4000),
    lang: Object.hasOwn(LANGS, b.lang) ? b.lang : 'en',
  };
  if (!q.schoolId || !q.schoolName || !q.name || !EMAIL_RE.test(q.email) || !q.message) return json({ ok: false, error: 'missing fields' }, 400);
  if (b.consent !== true) return json({ ok: false, error: 'consent required' }, 400);
  if (!env.DB && !(env.RESEND_API_KEY && env.INQUIRY_TO)) return json({ ok: false, error: 'inquiries are not set up yet' }, 503);

  const ip = request.headers.get('cf-connecting-ip') || '';
  const ipHash = await ipHashOf(request, env);
  if (await burstLimited(env, ipHash || ip)) return json({ ok: false, error: 'too many' }, 429);
  if (!(await turnstileOk(env, b.ts, ip))) return json({ ok: false, error: 'bot check failed' }, 403);
  const now = new Date().toISOString();

  if (env.DB) {
    await ensureSchema(env.DB);
    if (ipHash) {
      const since = new Date(Date.now() - 3600e3).toISOString();
      const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM inquiries WHERE ip_hash = ? AND created_at > ?').bind(ipHash, since).first();
      if (row && row.n >= MAX_PER_HOUR) return json({ ok: false, error: 'too many' }, 429);
    }
  }

  [q.messageJa, q.messageEn] = await Promise.all([
    translate(env, q.message, q.lang, 'ja'),
    translate(env, q.message, q.lang, 'en'),
  ]);

  let rowId = null;
  if (env.DB) {
    const r = await env.DB.prepare(
      'INSERT INTO inquiries (created_at, school_id, school_name, school_name_en, prefecture, student_name, student_email, country, planned_start, lang, message, message_ja, message_en, consent, ip_hash, email_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)'
    ).bind(now, q.schoolId, q.schoolName, q.schoolNameEn, q.prefecture, q.name, q.email, q.country, q.start, q.lang, q.message, q.messageJa, q.messageEn, ipHash, 'pending').run();
    rowId = r.meta && r.meta.last_row_id;
  }

  let status;
  try { status = await sendEmail(env, q); } catch (e) { status = 'failed'; console.log('email error', String(e)); }
  if (env.DB && rowId) await env.DB.prepare('UPDATE inquiries SET email_status = ? WHERE id = ?').bind(status, rowId).run();

  // Saved in the database counts as received even if the email failed: it can be read from D1.
  if (status === 'sent' || rowId) return json({ ok: true });
  return json({ ok: false, error: 'could not deliver' }, 502);
}

// ---- Student reviews
const REVIEW_PER_DAY = 3;          // per IP
const REPORT_PER_DAY = 10;         // per IP
const RELATIONS = ['current', 'graduate', 'left'];
const JLPT = ['N1', 'N2', 'N3', 'N4', 'N5', 'none'];
const NEXT = ['uni', 'grad', 'voc', 'job', 'home', 'study', 'other'];
const FIELDS = ['it', 'care', 'hospitality', 'business', 'engineering', 'design', 'food', 'education', 'other'];
const pick = (v, list) => (list.includes(v) ? v : null);
const stars = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null; };
const year = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1990 && n <= new Date().getUTCFullYear() + 1 ? n : null; };
const PUBLIC_COLS = 'id, created_at, school_id, lang, relation, start_year, end_year, jlpt, next, next_field, next_name, r_teach, r_exam, r_career, r_life, r_value, title, body, reply, reply_at';

async function handleReviewList(url, env) {
  if (!env.DB) return json({ ok: true, reviews: [] });
  await ensureSchema(env.DB);
  const school = clip(url.searchParams.get('school'), 20);
  if (!/^(MOJ|MEXT)-\d+$/.test(school)) return json({ ok: false, error: 'bad school' }, 400);
  const { results } = await env.DB.prepare(`SELECT ${PUBLIC_COLS} FROM reviews WHERE school_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 100`).bind(school).all();
  return new Response(JSON.stringify({ ok: true, reviews: results }), { headers: { ...API_HEADERS, 'cache-control': 'public, max-age=30' } });
}

// Count, average rating and what reviewers did next, per school: shown on cards.
async function handleReviewSummary(env) {
  if (!env.DB) return json({ ok: true, schools: {} });
  await ensureSchema(env.DB);
  const { results } = await env.DB.prepare(
    `SELECT school_id, COUNT(*) AS n, AVG((COALESCE(r_teach,0)+COALESCE(r_exam,0)+COALESCE(r_career,0)+COALESCE(r_life,0)+COALESCE(r_value,0)) * 1.0 /
       NULLIF((r_teach IS NOT NULL)+(r_exam IS NOT NULL)+(r_career IS NOT NULL)+(r_life IS NOT NULL)+(r_value IS NOT NULL),0)) AS avg,
       GROUP_CONCAT(next) AS nexts FROM reviews WHERE status = 'approved' GROUP BY school_id`).all();
  const schools = {};
  for (const r of results) {
    const next = {};
    for (const x of String(r.nexts || '').split(',').filter(Boolean)) next[x] = (next[x] || 0) + 1;
    schools[r.school_id] = { n: r.n, avg: r.avg == null ? null : Math.round(r.avg * 10) / 10, next };
  }
  return new Response(JSON.stringify({ ok: true, schools }), { headers: { ...API_HEADERS, 'cache-control': 'public, max-age=60' } });
}

async function perDay(env, table, ipHash) {
  if (!ipHash) return 0;
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ip_hash = ? AND created_at > ?`).bind(ipHash, new Date(Date.now() - 864e5).toISOString()).first();
  return row ? row.n : 0;
}

async function handleReviewSubmit(request, env) {
  if (!sameOrigin(request)) return json({ ok: false, error: 'origin' }, 403);
  if (!env.DB) return json({ ok: false, error: 'reviews are not set up yet' }, 503);
  const { body: b, error } = await readJson(request, 20000);
  if (error) return error;
  if (!b || typeof b !== 'object') return json({ ok: false, error: 'bad json' }, 400);
  if (clip(b.hp, 200)) return json({ ok: true });   // honeypot: pretend success
  const r = {
    school: clip(b.schoolId, 20),
    lang: Object.hasOwn(LANGS, b.lang) ? b.lang : 'en',
    relation: pick(b.relation, RELATIONS),
    start: year(b.startYear), end: year(b.endYear),
    jlpt: pick(b.jlpt, JLPT),
    next: pick(b.next, NEXT),
    field: pick(b.nextField, FIELDS),
    nextName: clip(b.nextName, 120),
    teach: stars(b.rTeach), exam: stars(b.rExam), career: stars(b.rCareer), life: stars(b.rLife), value: stars(b.rValue),
    title: clip(b.title, 100),
    body: clip(b.body, 3000),
  };
  if (!/^(MOJ|MEXT)-\d+$/.test(r.school) || !r.relation || !r.body || r.body.length < 30 || !r.teach)
    return json({ ok: false, error: 'missing fields' }, 400);
  if (b.firstHand !== true || b.independent !== true || b.rules !== true) return json({ ok: false, error: 'agree required' }, 400);
  if (r.start && r.end && r.end < r.start) return json({ ok: false, error: 'years' }, 400);

  const ip = request.headers.get('cf-connecting-ip') || '';
  const ipHash = await ipHashOf(request, env);
  if (await burstLimited(env, ipHash || ip)) return json({ ok: false, error: 'too many' }, 429);
  if (!(await turnstileOk(env, b.ts, ip))) return json({ ok: false, error: 'bot check failed' }, 403);
  await ensureSchema(env.DB);
  if ((await perDay(env, 'reviews', ipHash)) >= REVIEW_PER_DAY) return json({ ok: false, error: 'too many' }, 429);
  await env.DB.prepare(
    `INSERT INTO reviews (created_at, school_id, lang, status, relation, start_year, end_year, jlpt, next, next_field, next_name, r_teach, r_exam, r_career, r_life, r_value, title, body, ip_hash)
     VALUES (?,?,?,'pending',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(new Date().toISOString(), r.school, r.lang, r.relation, r.start, r.end, r.jlpt, r.next, r.field, r.nextName, r.teach, r.exam, r.career, r.life, r.value, r.title, r.body, ipHash).run();
  return json({ ok: true });
}

async function handleReviewReport(request, env) {
  if (!sameOrigin(request)) return json({ ok: false, error: 'origin' }, 403);
  if (!env.DB) return json({ ok: false, error: 'reviews are not set up yet' }, 503);
  const { body: b, error } = await readJson(request, 8000);
  if (error) return error;
  if (!b || typeof b !== 'object') return json({ ok: false, error: 'bad json' }, 400);
  const id = Number(b.reviewId);
  const role = pick(b.role, ['student', 'school', 'other']) || 'other';
  const reason = clip(b.reason, 2000);
  const contact = clip(b.contact, 200);
  if (!Number.isInteger(id) || id < 1 || !reason) return json({ ok: false, error: 'missing fields' }, 400);
  const ip = request.headers.get('cf-connecting-ip') || '';
  const ipHash = await ipHashOf(request, env);
  if (await burstLimited(env, ipHash || ip)) return json({ ok: false, error: 'too many' }, 429);
  if (!(await turnstileOk(env, b.ts, ip))) return json({ ok: false, error: 'bot check failed' }, 403);
  await ensureSchema(env.DB);
  if ((await perDay(env, 'review_reports', ipHash)) >= REPORT_PER_DAY) return json({ ok: false, error: 'too many' }, 429);
  const exists = await env.DB.prepare("SELECT id FROM reviews WHERE id = ? AND status = 'approved'").bind(id).first();
  if (!exists) return json({ ok: false, error: 'not found' }, 404);
  await env.DB.prepare('INSERT INTO review_reports (created_at, review_id, role, reason, contact, ip_hash) VALUES (?,?,?,?,?,?)')
    .bind(new Date().toISOString(), id, role, reason, contact, ipHash).run();
  return json({ ok: true });
}

// ---- Moderation API for /admin.html, protected by the ADMIN_TOKEN secret.
async function adminOk(request, env) {
  if (!env.ADMIN_TOKEN || String(env.ADMIN_TOKEN).length < 16) return false;
  const got = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [a, b] = await Promise.all([sha256(got), sha256(String(env.ADMIN_TOKEN))]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function handleAdmin(request, env, url) {
  if (!env.ADMIN_TOKEN) return json({ ok: false, error: 'ADMIN_TOKEN is not set' }, 503);
  if (!(await adminOk(request, env))) {
    await new Promise((r) => setTimeout(r, 500));
    return json({ ok: false, error: 'wrong token' }, 401);
  }
  if (!env.DB) return json({ ok: false, error: 'no database' }, 503);
  await ensureSchema(env.DB);
  if (request.method === 'GET') {
    const status = pick(url.searchParams.get('status'), ['pending', 'approved', 'rejected']) || 'pending';
    const { results } = await env.DB.prepare(`SELECT ${PUBLIC_COLS}, status, moderated_at FROM reviews WHERE status = ? ORDER BY created_at DESC LIMIT 200`).bind(status).all();
    const reports = await env.DB.prepare('SELECT id, created_at, review_id, role, reason, contact FROM review_reports WHERE done = 0 ORDER BY created_at DESC LIMIT 200').all();
    return json({ ok: true, reviews: results, reports: reports.results });
  }
  if (request.method !== 'POST') return json({ ok: false, error: 'use GET or POST' }, 405);
  if (!sameOrigin(request)) return json({ ok: false, error: 'origin' }, 403);
  const { body: b, error } = await readJson(request, 20000);
  if (error) return error;
  const id = Number(b && b.id);
  if (!Number.isInteger(id) || id < 1) return json({ ok: false, error: 'bad id' }, 400);
  const now = new Date().toISOString();
  switch (b.action) {
    case 'approve':
    case 'reject':
      await env.DB.prepare('UPDATE reviews SET status = ?, moderated_at = ? WHERE id = ?').bind(b.action === 'approve' ? 'approved' : 'rejected', now, id).run();
      break;
    case 'edit': // remove personal details before approving
      await env.DB.prepare('UPDATE reviews SET title = ?, body = ?, next_name = ? WHERE id = ?').bind(clip(b.title, 100), clip(b.body, 3000), clip(b.nextName, 120), id).run();
      break;
    case 'reply': // the school's reply, added by the admin after the school asks
      await env.DB.prepare('UPDATE reviews SET reply = ?, reply_at = ? WHERE id = ?').bind(clip(b.reply, 2000) || null, b.reply ? now : null, id).run();
      break;
    case 'delete':
      await env.DB.batch([env.DB.prepare('DELETE FROM reviews WHERE id = ?').bind(id), env.DB.prepare('UPDATE review_reports SET done = 1 WHERE review_id = ?').bind(id)]);
      break;
    case 'report_done':
      await env.DB.prepare('UPDATE review_reports SET done = 1 WHERE id = ?').bind(id).run();
      break;
    default:
      return json({ ok: false, error: 'bad action' }, 400);
  }
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Public settings the page needs (the Turnstile site key is public by design).
    if (url.pathname === '/api/config') {
      if (request.method !== 'GET') return json({ ok: false, error: 'use GET' }, 405);
      return json({ ok: true, turnstile: env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY ? String(env.TURNSTILE_SITE_KEY) : '' });
    }
    if (url.pathname === '/api/prepare') {
      if (request.method !== 'POST') return json({ ok: false, error: 'use POST' }, 405);
      try { return await handlePrepare(request, env); }
      catch (e) { console.log('prepare error', String(e && e.stack || e)); return json({ ok: false, error: 'server error' }, 500); }
    }
    if (url.pathname === '/api/inquiry') {
      if (request.method !== 'POST') return json({ ok: false, error: 'use POST' }, 405);
      try { return await handleInquiry(request, env); }
      catch (e) { console.log('inquiry error', String(e && e.stack || e)); return json({ ok: false, error: 'server error' }, 500); }
    }
    if (url.pathname === '/api/reviews' || url.pathname === '/api/reviews/summary' || url.pathname === '/api/reviews/report' || url.pathname === '/api/admin/reviews') {
      try {
        if (url.pathname === '/api/admin/reviews') return await handleAdmin(request, env, url);
        if (url.pathname === '/api/reviews/summary') return request.method === 'GET' ? await handleReviewSummary(env) : json({ ok: false, error: 'use GET' }, 405);
        if (url.pathname === '/api/reviews/report') return request.method === 'POST' ? await handleReviewReport(request, env) : json({ ok: false, error: 'use POST' }, 405);
        if (request.method === 'GET') return await handleReviewList(url, env);
        if (request.method === 'POST') return await handleReviewSubmit(request, env);
        return json({ ok: false, error: 'use GET or POST' }, 405);
      } catch (e) { console.log('reviews error', String(e && e.stack || e)); return json({ ok: false, error: 'server error' }, 500); }
    }
    if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'not found' }, 404);
    return env.ASSETS.fetch(request);
  },

  // Daily clean-up: delete inquiries older than 12 months.
  async scheduled(event, env) {
    if (!env.DB) return;
    await ensureSchema(env.DB);
    const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
    await env.DB.prepare('DELETE FROM inquiries WHERE created_at < ?').bind(cutoff).run();
    await env.DB.prepare('UPDATE inquiry_clicks SET ip_hash = NULL WHERE created_at < ?').bind(new Date(Date.now() - 2 * 864e5).toISOString()).run();
    // IP hashes on reviews and reports are only for rate limits: drop them after 30 days.
    const month = new Date(Date.now() - 30 * 864e5).toISOString();
    await env.DB.prepare('UPDATE reviews SET ip_hash = NULL WHERE created_at < ?').bind(month).run();
    await env.DB.prepare('UPDATE review_reports SET ip_hash = NULL WHERE created_at < ?').bind(month).run();
  },
};
