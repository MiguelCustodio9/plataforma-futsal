-- Permitir registar a criação direta de contas na auditoria de acessos.
-- A função manage-platform-access usa este evento ao criar um Treinador Principal.
alter table public.platform_access_audit
  drop constraint if exists platform_access_audit_event_type_check;

alter table public.platform_access_audit
  add constraint platform_access_audit_event_type_check
  check (event_type in (
    'account_suspended',
    'account_reactivated',
    'account_invited',
    'account_invite_resent',
    'account_created',
    'account_deleted'
  ));
