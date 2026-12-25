-- Cloudflare D1 schema for AMianSleepy.me blog comments & reactions
-- Apply in Cloudflare Dashboard (D1 -> Console) or via Wrangler:
--   npx wrangler d1 execute <DB_NAME> --remote --file=backend/contact-worker/schema.sql

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  parent_id TEXT,
  reply_to_name TEXT,
  name TEXT NOT NULL,
  email TEXT,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comments_slug_status_created
  ON comments (slug, status, created_at);

CREATE INDEX IF NOT EXISTS idx_comments_parent_id
  ON comments (parent_id);

CREATE TABLE IF NOT EXISTS reactions (
  slug TEXT NOT NULL,
  emoji TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (slug, emoji)
);
