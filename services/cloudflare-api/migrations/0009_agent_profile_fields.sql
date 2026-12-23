-- Extended public advisor fields migrated from Firestore featured agents.
ALTER TABLE agents ADD COLUMN rank TEXT NOT NULL DEFAULT 'นายหน้า';
ALTER TABLE agents ADD COLUMN specialty TEXT NOT NULL DEFAULT '';
ALTER TABLE agents ADD COLUMN zone TEXT NOT NULL DEFAULT '';
ALTER TABLE agents ADD COLUMN experience_years REAL NOT NULL DEFAULT 0 CHECK(experience_years >= 0 AND experience_years <= 100);
ALTER TABLE agents ADD COLUMN closed_deals INTEGER NOT NULL DEFAULT 0 CHECK(closed_deals >= 0 AND closed_deals <= 1000000);
ALTER TABLE agents ADD COLUMN rating REAL NOT NULL DEFAULT 0 CHECK(rating >= 0 AND rating <= 5);
ALTER TABLE agents ADD COLUMN languages_json TEXT NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS idx_agents_public_id ON agents(is_public, id);
