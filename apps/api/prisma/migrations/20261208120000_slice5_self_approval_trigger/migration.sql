-- Slice 5: nobody approves their own request (system design, steps 5 and 10).
--
-- The API checks this first (assertNotSelfApproval); this trigger is the
-- backstop, so a code path that forgets the check, or a hand-written INSERT,
-- still can't store a self-approval. It also covers UPDATE, so an existing
-- decision can't be moved onto the requester afterwards.
--
-- Prisma's schema language has no syntax for triggers, so this is raw SQL and
-- schema.prisma doesn't know it exists.

CREATE FUNCTION "decisions_block_self_approval"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "access_requests"
    WHERE "id" = NEW."request_id" AND "requester_id" = NEW."approver_id"
  ) THEN
    RAISE EXCEPTION 'self-approval blocked: the approver is the requester of request %', NEW."request_id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'decisions_no_self_approval';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "decisions_no_self_approval"
  BEFORE INSERT OR UPDATE OF "approver_id", "request_id" ON "decisions"
  FOR EACH ROW EXECUTE FUNCTION "decisions_block_self_approval"();
