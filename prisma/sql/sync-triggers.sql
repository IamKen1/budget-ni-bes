-- Sync tombstones for the phone app.
--
-- Every DELETE on a synced table records the row in "SyncTombstone", so the
-- phone's next /api/sync/pull tells it to delete its copy. Re-inserting the
-- same id (Settings > Recent Actions > Undo of a delete) clears the tombstone,
-- since the row is back.
--
-- `prisma db push` doesn't create or touch triggers, so apply this by hand
-- after the "SyncTombstone" table exists. Safe to run again:
--   npx prisma db execute --file prisma/sql/sync-triggers.sql

CREATE OR REPLACE FUNCTION sync_record_tombstone() RETURNS trigger AS $$
BEGIN
  INSERT INTO "SyncTombstone" ("model", "id", "deletedAt")
  VALUES (TG_TABLE_NAME, OLD."id", now())
  ON CONFLICT ("model", "id") DO UPDATE SET "deletedAt" = EXCLUDED."deletedAt";
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sync_clear_tombstone() RETURNS trigger AS $$
BEGIN
  DELETE FROM "SyncTombstone" WHERE "model" = TG_TABLE_NAME AND "id" = NEW."id";
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Account', 'Category', 'CategoryHint', 'Transaction', 'LoanPayment', 'CutoffAdvance'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS sync_tombstone_on_delete ON %I', t);
    EXECUTE format(
      'CREATE TRIGGER sync_tombstone_on_delete AFTER DELETE ON %I FOR EACH ROW EXECUTE FUNCTION sync_record_tombstone()',
      t
    );
    EXECUTE format('DROP TRIGGER IF EXISTS sync_tombstone_on_insert ON %I', t);
    EXECUTE format(
      'CREATE TRIGGER sync_tombstone_on_insert AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION sync_clear_tombstone()',
      t
    );
  END LOOP;
END;
$$;
