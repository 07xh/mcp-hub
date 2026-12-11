CREATE TABLE IF NOT EXISTS bilibili_accounts (
  owner TEXT PRIMARY KEY,
  revision TEXT NOT NULL,
  cipher TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
