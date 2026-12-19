-- Rollback for 302_seed_verified_agent_social_links.sql
-- Restores each of the 11 agents' social_links (and updated_at) to the values saved before the seed.
-- Then remove the record so the seed could be re-applied if ever wanted:
--   DELETE FROM schema_migrations WHERE filename = '302_seed_verified_agent_social_links.sql';
-- Keep agent_social_seed_20261219_backup until the rollback has been checked.

UPDATE agents a
SET social_links = b.previous_social_links,
    updated_at = b.previous_updated_at
FROM agent_social_seed_20261219_backup b
WHERE a.id = b.agent_id;
