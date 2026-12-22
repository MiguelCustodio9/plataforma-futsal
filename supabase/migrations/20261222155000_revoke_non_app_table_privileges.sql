-- Keep application roles limited to row-level DML.
-- TRUNCATE bypasses RLS; REFERENCES and TRIGGER are schema-administration privileges.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- Apply the same restriction to future tables created by the postgres owner.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;
