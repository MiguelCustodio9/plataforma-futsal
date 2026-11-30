-- O registo de auditoria deve aceitar novos tipos de evento sem bloquear
-- a criação de contas. A autorização de escrita continua restrita ao service_role.
alter table public.platform_access_audit
  drop constraint if exists platform_access_audit_event_type_check;
