-- Slice 6: the audit log is append-only (system design, steps 5 and 10).
--
-- Rows can be inserted, never changed or removed: UPDATE, DELETE and TRUNCATE
-- on audit_events all raise insufficient_privilege. The app only ever INSERTs
-- (AuditService.record), and the seed inserts with ON CONFLICT DO NOTHING,
-- which doesn't fire the UPDATE trigger.
--
-- This is a safety net against bugs and hand-written SQL, not a security
-- boundary: the app's database user owns the table and could drop the
-- trigger. Milestone 7 adds a limited database user with no UPDATE, DELETE,
-- TRUNCATE or DDL rights on it. `prisma migrate reset` still works: it drops
-- the schema, which fires no row or TRUNCATE trigger.
--
-- Prisma's schema language has no syntax for triggers, so this is raw SQL and
-- schema.prisma doesn't know it exists.

CREATE FUNCTION "audit_events_refuse_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "audit_events_no_update_delete"
  BEFORE UPDATE OR DELETE ON "audit_events"
  FOR EACH ROW EXECUTE FUNCTION "audit_events_refuse_change"();

-- TRUNCATE triggers can only be statement-level.
CREATE TRIGGER "audit_events_no_truncate"
  BEFORE TRUNCATE ON "audit_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "audit_events_refuse_change"();
