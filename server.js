const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const QRCode = require("qrcode");
const config = require("./config");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "adam-admin-2026"; // CHANGE ME (see README)
const SESSION_SECRET = process.env.SESSION_SECRET || "change-this-secret-too";
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "loyalty.db");

// ---------- database (SQLite via Node's built-in node:sqlite) ----------
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec(`
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  member_code TEXT NOT NULL UNIQUE,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  price REAL NOT NULL,
  full_day INTEGER NOT NULL DEFAULT 0,
  tier TEXT,
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS progress (
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  tier TEXT NOT NULL,
  stamps INTEGER NOT NULL DEFAULT 0,
  voucher_active INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (client_id, tier)
);
CREATE TABLE IF NOT EXISTS redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  tier TEXT NOT NULL,
  discount_percent INTEGER NOT NULL,
  redeemed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portfolio (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  style TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// ---------- tier configuration (defaults from config.js, editable in Admin) ----------
function getSetting(key, fallback) {
  const r = db.prepare("SELECT value FROM settings WHERE key=?").get(key);
  return r ? r.value : fallback;
}
function tierConfig() {
  const out = {};
  for (const [key, def] of Object.entries(config.TIERS)) {
    out[key] = {
      label: def.label,
      target: parseInt(getSetting("target_" + key, def.target), 10),
      discount: parseInt(getSetting("discount_" + key, def.discount), 10)
    };
  }
  return out;
}

// ---------- helpers ----------
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(pin), salt, 32).toString("hex");
  return salt + ":" + hash;
}
function verifyPin(pin, stored) {
  const [salt, hash] = stored.split(":");
  const test = crypto.scryptSync(String(pin), salt, 32).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(test));
}
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  return body + "." + sig;
}
function unsign(token) {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expect = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  if (sig !== expect) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return null; }
}
function setCookie(res, name, value) {
  res.setHeader("Set-Cookie", `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`);
}
function getCookie(req, name) {
  const raw = req.headers.cookie || "";
  const m = raw.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}
function normPhone(p) { return String(p || "").replace(/[\s()-]/g, ""); }

function tierFor(price, fullDay) {
  if (fullDay) return "FULL_DAY";
  if (price >= 150) return "T150";
  if (price >= 100) return "T100";
  return null;
}
function getProgress(clientId) {
  const tiers = tierConfig();
  const rows = db.prepare("SELECT * FROM progress WHERE client_id = ?").all(clientId);
  const out = {};
  for (const key of Object.keys(tiers)) {
    const r = rows.find(x => x.tier === key);
    out[key] = {
      label: tiers[key].label,
      target: tiers[key].target,
      discount: tiers[key].discount,
      stamps: r ? r.stamps : 0,
      voucher_active: r ? !!r.voucher_active : false
    };
  }
  return out;
}
function clientView(c) {
  return {
    id: c.id, name: c.name, phone: c.phone, member_code: c.member_code,
    is_demo: !!c.is_demo, member_since: c.created_at,
    progress: getProgress(c.id),
    sessions: db.prepare("SELECT * FROM sessions WHERE client_id=? ORDER BY date DESC, id DESC").all(c.id),
    redemptions: db.prepare("SELECT * FROM redemptions WHERE client_id=? ORDER BY id DESC").all(c.id)
  };
}
function makeMemberCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = "ATA-" + Array.from({ length: 6 }, () => chars[crypto.randomInt(chars.length)]).join("");
  } while (db.prepare("SELECT 1 FROM clients WHERE member_code=?").get(code));
  return code;
}
function requireClient(req, res, next) {
  const data = unsign(getCookie(req, "client_session"));
  if (!data || !data.clientId) return res.status(401).json({ error: "Not logged in" });
  req.clientId = data.clientId;
  next();
}
function requireAdmin(req, res, next) {
  const data = unsign(getCookie(req, "admin_session"));
  if (!data || data.role !== "admin") return res.status(401).json({ error: "Admin login required" });
  next();
}
function addSession(clientId, { date, price, full_day, note }) {
  const tier = tierFor(price, full_day);
  const info = db.prepare("INSERT INTO sessions (client_id, date, price, full_day, tier, note) VALUES (?,?,?,?,?,?)")
    .run(clientId, date, price, full_day ? 1 : 0, tier, note || "");
  let voucherUnlocked = false;
  if (tier) {
    db.prepare("INSERT OR IGNORE INTO progress (client_id, tier, stamps, voucher_active) VALUES (?,?,0,0)").run(clientId, tier);
    db.prepare("UPDATE progress SET stamps = stamps + 1 WHERE client_id=? AND tier=?").run(clientId, tier);
    const p = db.prepare("SELECT * FROM progress WHERE client_id=? AND tier=?").get(clientId, tier);
    if (p.stamps >= tierConfig()[tier].target && !p.voucher_active) {
      db.prepare("UPDATE progress SET voucher_active=1 WHERE client_id=? AND tier=?").run(clientId, tier);
      voucherUnlocked = true;
    }
  }
  return { sessionId: Number(info.lastInsertRowid), tier, voucherUnlocked };
}

// ---------- seed demo client ----------
function seedDemo() {
  const existing = db.prepare("SELECT id FROM clients WHERE phone='07000000000'").get();
  if (existing) return;
  const info = db.prepare("INSERT INTO clients (name, phone, pin_hash, member_code, is_demo) VALUES (?,?,?,?,1)")
    .run("Demo Client (DEMO)", "07000000000", hashPin("1234"), "ATA-DEMO01");
  const id = Number(info.lastInsertRowid);
  const demoSessions = [
    { date: "2026-11-20", price: 450, full_day: 1, note: "DEMO full-day sleeve session" },
    { date: "2026-11-27", price: 180, full_day: 0, note: "DEMO forearm piece" },
    { date: "2026-12-04", price: 120, full_day: 0, note: "DEMO small flash" },
    { date: "2026-12-08", price: 80, full_day: 0, note: "DEMO under £100 — no stamp" }
  ];
  for (const s of demoSessions) addSession(id, s);
}
seedDemo();

// ---------- portfolio ("My Work") ----------
const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(__dirname, "public", "uploads");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB

function portfolioView(w) {
  return {
    id: w.id, title: w.title, style: w.style, description: w.description,
    image_url: "/uploads/" + w.filename, sort_order: w.sort_order, created_at: w.created_at
  };
}
function listPortfolio() {
  return db.prepare("SELECT * FROM portfolio ORDER BY sort_order ASC, id DESC").all().map(portfolioView);
}
// Detect image type from magic bytes; returns file extension or null.
function imageExt(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf.length >= 6 && buf.toString("ascii", 0, 6).startsWith("GIF8")) return "gif";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}
function decodeImage(input) {
  if (typeof input !== "string" || !input) return null;
  const b64 = input.includes(",") && input.startsWith("data:") ? input.split(",")[1] : input;
  let buf;
  try { buf = Buffer.from(b64, "base64"); } catch { return null; }
  if (!buf.length || buf.length > MAX_IMAGE_BYTES) return { error: "Image must be an image file of at most 8 MB." };
  const ext = imageExt(buf);
  if (!ext) return { error: "Only JPG, PNG, WebP or GIF images are accepted." };
  return { buf, ext };
}

// Seed the gallery with the owner's real work photos (files shipped in public/uploads).
const SEED_WORKS = [
  { filename: "seed-hannya.jpg", title: "Hannya", style: "Japanese / Black & Grey", description: "Black & grey Hannya mask with flowing waves, thigh piece.", sort_order: 1 },
  { filename: "seed-japanese-smoke-filler.jpg", title: "Japanese smoke filler", style: "Japanese", description: "Smoke filler above the knee, flowing with the Hannya piece above.", sort_order: 2 },
  { filename: "seed-sun-smoke-filler.jpg", title: "Sun & smoke filler", style: "Japanese", description: "Fresh sun & smoke filler tying the leg together — front piece healed, back still healing.", sort_order: 3 },
  { filename: "seed-sun-smoke-filler-detail.jpg", title: "Sun & smoke filler — detail", style: "Japanese", description: "Detail of the sun & smoke filler on the leg.", sort_order: 4 },
  { filename: "seed-lettering-butterfly.jpg", title: "Lettering & butterfly", style: "Fine Line", description: "Fine-line lettering with a blue butterfly, on the collarbone.", sort_order: 5 }
];
function seedPortfolio() {
  const n = db.prepare("SELECT COUNT(*) n FROM portfolio").get().n;
  if (n > 0) return;
  const shippedDir = path.join(__dirname, "public", "uploads");
  for (const w of SEED_WORKS) {
    const inUploads = path.join(UPLOADS_DIR, w.filename);
    const shipped = path.join(shippedDir, w.filename);
    if (!fs.existsSync(inUploads)) {
      if (!fs.existsSync(shipped)) continue; // photo not present — skip
      fs.copyFileSync(shipped, inUploads);
    }
    db.prepare("INSERT INTO portfolio (title, style, description, filename, sort_order) VALUES (?,?,?,?,?)")
      .run(w.title, w.style, w.description, w.filename, w.sort_order);
  }
}
seedPortfolio();

// ---------- app ----------
const app = express();
app.use(express.json({ limit: "12mb" })); // room for base64 image uploads (8 MB max image)
app.use("/uploads", express.static(UPLOADS_DIR));
app.use("/uploads", (req, res) => res.status(404).json({ error: "Image not found" }));
app.use(express.static(path.join(__dirname, "public")));

// ---- client API ----
app.post("/api/register", (req, res) => {
  const { name, phone, pin } = req.body || {};
  if (!name || !phone || !/^\d{4}$/.test(String(pin || "")))
    return res.status(400).json({ error: "Name, mobile number and a 4-digit PIN are required." });
  const p = normPhone(phone);
  if (db.prepare("SELECT 1 FROM clients WHERE phone=?").get(p))
    return res.status(409).json({ error: "This mobile number is already registered. Please log in." });
  const code = makeMemberCode();
  const info = db.prepare("INSERT INTO clients (name, phone, pin_hash, member_code) VALUES (?,?,?,?)")
    .run(String(name).trim(), p, hashPin(pin), code);
  setCookie(res, "client_session", sign({ clientId: Number(info.lastInsertRowid) }));
  res.json({ ok: true, member_code: code });
});

app.post("/api/login", (req, res) => {
  const { phone, pin } = req.body || {};
  const c = db.prepare("SELECT * FROM clients WHERE phone=?").get(normPhone(phone));
  if (!c || !verifyPin(pin || "", c.pin_hash))
    return res.status(401).json({ error: "Wrong mobile number or PIN." });
  setCookie(res, "client_session", sign({ clientId: c.id }));
  res.json({ ok: true });
});

app.post("/api/logout", (req, res) => {
  res.setHeader("Set-Cookie", "client_session=; Path=/; HttpOnly; Max-Age=0");
  res.json({ ok: true });
});

app.get("/api/me", requireClient, (req, res) => {
  const c = db.prepare("SELECT * FROM clients WHERE id=?").get(req.clientId);
  if (!c) return res.status(404).json({ error: "Client not found" });
  const view = clientView(c);
  view.booking_url = config.BOOKING_URL;
  res.json(view);
});

app.get("/api/me/qr", requireClient, async (req, res) => {
  const c = db.prepare("SELECT member_code FROM clients WHERE id=?").get(req.clientId);
  if (!c) return res.status(404).json({ error: "Client not found" });
  const dataUrl = await QRCode.toDataURL(config.APP_URL + "/admin?code=" + encodeURIComponent(c.member_code), { width: 320, margin: 2 });
  res.json({ member_code: c.member_code, qr: dataUrl });
});

// ---- admin API ----
app.post("/api/admin/login", (req, res) => {
  if (!req.body || req.body.password !== ADMIN_PASSWORD)
    return res.status(401).json({ error: "Wrong admin password." });
  setCookie(res, "admin_session", sign({ role: "admin" }));
  res.json({ ok: true });
});
app.post("/api/admin/logout", (req, res) => {
  res.setHeader("Set-Cookie", "admin_session=; Path=/; HttpOnly; Max-Age=0");
  res.json({ ok: true });
});
app.get("/api/admin/clients", requireAdmin, (req, res) => {
  const q = "%" + String(req.query.search || "").trim() + "%";
  const rows = db.prepare(
    "SELECT * FROM clients WHERE name LIKE ? OR phone LIKE ? OR member_code LIKE ? ORDER BY created_at DESC"
  ).all(q, q, q);
  res.json(rows.map(clientView));
});
app.post("/api/admin/clients/:id/sessions", requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const c = db.prepare("SELECT * FROM clients WHERE id=?").get(id);
  if (!c) return res.status(404).json({ error: "Client not found" });
  const { price, full_day, date, note } = req.body || {};
  const p = parseFloat(price);
  if (isNaN(p) || p < 0) return res.status(400).json({ error: "Enter a valid price." });
  const result = addSession(id, {
    date: date || new Date().toISOString().slice(0, 10),
    price: p, full_day: !!full_day, note: note || ""
  });
  res.json({ ok: true, ...result, client: clientView(db.prepare("SELECT * FROM clients WHERE id=?").get(id)) });
});
app.post("/api/admin/clients/:id/redeem", requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const tier = req.body && req.body.tier;
  if (!config.TIERS[tier]) return res.status(400).json({ error: "Unknown tier." });
  const p = db.prepare("SELECT * FROM progress WHERE client_id=? AND tier=?").get(id, tier);
  if (!p || !p.voucher_active) return res.status(400).json({ error: "No active voucher for this tier." });
  const pct = tierConfig()[tier].discount;
  db.prepare("UPDATE progress SET stamps=0, voucher_active=0 WHERE client_id=? AND tier=?").run(id, tier);
  db.prepare("INSERT INTO redemptions (client_id, tier, discount_percent) VALUES (?,?,?)").run(id, tier, pct);
  res.json({ ok: true, discount_percent: pct, client: clientView(db.prepare("SELECT * FROM clients WHERE id=?").get(id)) });
});
app.get("/api/admin/settings", requireAdmin, (req, res) => res.json({ tiers: tierConfig() }));
app.put("/api/admin/settings", requireAdmin, (req, res) => {
  const tiers = req.body && req.body.tiers;
  if (!tiers) return res.status(400).json({ error: "Missing tiers." });
  for (const key of Object.keys(config.TIERS)) {
    const t = tiers[key];
    if (!t) continue;
    const target = parseInt(t.target, 10);
    const discount = parseInt(t.discount, 10);
    if (isNaN(target) || target < 1 || target > 20) return res.status(400).json({ error: `Stamp target for ${key} must be 1–20.` });
    if (isNaN(discount) || discount < 1 || discount > 90) return res.status(400).json({ error: `Discount for ${key} must be 1–90%.` });
    db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run("target_" + key, String(target));
    db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run("discount_" + key, String(discount));
  }
  res.json({ ok: true, tiers: tierConfig() });
});
app.get("/api/admin/stats", requireAdmin, (req, res) => {
  const totalClients = db.prepare("SELECT COUNT(*) n FROM clients WHERE is_demo=0").get().n;
  const activeVouchers = db.prepare("SELECT COUNT(*) n FROM progress WHERE voucher_active=1").get().n;
  const redeemed = db.prepare("SELECT COUNT(*) n FROM redemptions").get().n;
  const totalSessions = db.prepare("SELECT COUNT(*) n FROM sessions").get().n;
  res.json({ total_clients: totalClients, active_vouchers: activeVouchers, vouchers_redeemed: redeemed, total_sessions: totalSessions, tiers: tierConfig() });
});
app.delete("/api/admin/demo", requireAdmin, (req, res) => {
  const demos = db.prepare("SELECT id FROM clients WHERE is_demo=1").all();
  for (const d of demos) {
    db.prepare("DELETE FROM sessions WHERE client_id=?").run(d.id);
    db.prepare("DELETE FROM progress WHERE client_id=?").run(d.id);
    db.prepare("DELETE FROM redemptions WHERE client_id=?").run(d.id);
    db.prepare("DELETE FROM clients WHERE id=?").run(d.id);
  }
  res.json({ ok: true, deleted: demos.length });
});
app.delete("/api/admin/sessions/:id", requireAdmin, (req, res) => {
  db.prepare("DELETE FROM sessions WHERE id=?").run(parseInt(req.params.id, 10));
  res.json({ ok: true, note: "Session deleted. Stamps are not auto-adjusted — use with care." });
});

// ---- portfolio API ----
// Public gallery (visible before login too)
app.get("/api/portfolio", (req, res) => {
  res.json({ works: listPortfolio() });
});
app.post("/api/admin/portfolio", requireAdmin, (req, res) => {
  const { title, style, description, image } = req.body || {};
  if (!String(title || "").trim()) return res.status(400).json({ error: "Give the work a title." });
  const decoded = decodeImage(image);
  if (!decoded) return res.status(400).json({ error: "Please choose an image file." });
  if (decoded.error) return res.status(400).json({ error: decoded.error });
  const filename = `work-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${decoded.ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), decoded.buf);
  const maxRow = db.prepare("SELECT COALESCE(MAX(sort_order),0) m FROM portfolio").get();
  const info = db.prepare("INSERT INTO portfolio (title, style, description, filename, sort_order) VALUES (?,?,?,?,?)")
    .run(String(title).trim().slice(0, 120), String(style || "").trim().slice(0, 60),
         String(description || "").trim().slice(0, 500), filename, maxRow.m + 1);
  const row = db.prepare("SELECT * FROM portfolio WHERE id=?").get(Number(info.lastInsertRowid));
  res.json({ ok: true, work: portfolioView(row), works: listPortfolio() });
});
app.put("/api/admin/portfolio/:id", requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = db.prepare("SELECT * FROM portfolio WHERE id=?").get(id);
  if (!row) return res.status(404).json({ error: "Work not found." });
  const { title, style, description, sort_order } = req.body || {};
  const newTitle = title !== undefined ? String(title).trim().slice(0, 120) : row.title;
  if (!newTitle) return res.status(400).json({ error: "Give the work a title." });
  db.prepare("UPDATE portfolio SET title=?, style=?, description=?, sort_order=? WHERE id=?").run(
    newTitle,
    style !== undefined ? String(style).trim().slice(0, 60) : row.style,
    description !== undefined ? String(description).trim().slice(0, 500) : row.description,
    sort_order !== undefined && !isNaN(parseInt(sort_order, 10)) ? parseInt(sort_order, 10) : row.sort_order,
    id
  );
  res.json({ ok: true, works: listPortfolio() });
});
app.post("/api/admin/portfolio/:id/move", requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const dir = req.body && req.body.direction === "down" ? "down" : "up";
  const rows = db.prepare("SELECT * FROM portfolio ORDER BY sort_order ASC, id DESC").all();
  const idx = rows.findIndex(r => r.id === id);
  if (idx === -1) return res.status(404).json({ error: "Work not found." });
  const swapIdx = dir === "up" ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= rows.length) return res.json({ ok: true, works: listPortfolio() });
  // normalise sort orders, then swap the two neighbours
  rows.forEach((r, i) => db.prepare("UPDATE portfolio SET sort_order=? WHERE id=?").run(i + 1, r.id));
  db.prepare("UPDATE portfolio SET sort_order=? WHERE id=?").run(swapIdx + 1, rows[idx].id);
  db.prepare("UPDATE portfolio SET sort_order=? WHERE id=?").run(idx + 1, rows[swapIdx].id);
  res.json({ ok: true, works: listPortfolio() });
});
app.delete("/api/admin/portfolio/:id", requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = db.prepare("SELECT * FROM portfolio WHERE id=?").get(id);
  if (!row) return res.status(404).json({ error: "Work not found." });
  db.prepare("DELETE FROM portfolio WHERE id=?").run(id);
  try { fs.unlinkSync(path.join(UPLOADS_DIR, row.filename)); } catch { /* file already gone */ }
  res.json({ ok: true, works: listPortfolio() });
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => console.log(`Adam Tattoo Art loyalty app running on http://localhost:${PORT}`));
