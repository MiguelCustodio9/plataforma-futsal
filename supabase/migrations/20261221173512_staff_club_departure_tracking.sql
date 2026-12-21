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
    'account_deleted',
    'account_activated',
    'player_account_created',
    'player_account_deleted',
    'player_account_email_updated',
    'player_account_suspended',
    'player_account_reactivated',
    'player_left_club',
    'player_returned_to_club',
    'staff_left_club',
    'staff_returned_to_club'
  ));
