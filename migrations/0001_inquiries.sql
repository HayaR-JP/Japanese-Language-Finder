-- Inquiries sent from the site. The worker also creates this table by itself on first use,
-- so running this file is optional.
CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  school_id TEXT,
  school_name TEXT,
  school_name_en TEXT,
  prefecture TEXT,
  student_name TEXT,
  student_email TEXT,
  country TEXT,
  planned_start TEXT,
  lang TEXT,
  message TEXT,
  message_ja TEXT,
  message_en TEXT,
  consent INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT,
  email_status TEXT
);
CREATE INDEX IF NOT EXISTS inquiries_created ON inquiries(created_at);
CREATE INDEX IF NOT EXISTS inquiries_school ON inquiries(school_id);
CREATE INDEX IF NOT EXISTS inquiries_ip ON inquiries(ip_hash, created_at);
