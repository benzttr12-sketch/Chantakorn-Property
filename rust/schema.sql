PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS documents (
    kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    PRIMARY KEY(kind,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS property_slug ON documents(json_extract(data,'$.slug')) WHERE kind='properties';
CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL COLLATE NOCASE, hash TEXT NOT NULL,
    name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'USER'
        CHECK(role IN ('USER','AGENT','ADMIN'))
);
CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, private INTEGER NOT NULL, bytes BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS media_owner ON media(owner,private);
CREATE TABLE IF NOT EXISTS upload_sessions (
    id TEXT PRIMARY KEY, digest BLOB NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, received INTEGER NOT NULL);
INSERT OR IGNORE INTO documents(kind,id,data) VALUES('portfolio','v1',
'{"revision":0,"items":[{"id":"completed-2026-12-03","title":"ปิดงานรวดเร็ว ดูแลทุกขั้นตอน","description":"โพสต์ขาย 25 พฤศจิกายน 2569 และขายออก 3 ธันวาคม 2569","completedOn":"2026-12-03","published":true}]}');
