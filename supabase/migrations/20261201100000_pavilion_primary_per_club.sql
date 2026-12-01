-- Permite definir um pavilhão principal por clube.
alter table public.pavilion_clubs
  add column if not exists is_primary boolean not null default false;

with ranked_associations as (
  select
    club_id,
    pavilion_id,
    row_number() over (
      partition by club_id
      order by created_at asc, pavilion_id asc
    ) as position
  from public.pavilion_clubs
)
update public.pavilion_clubs as association
set is_primary = (ranked_associations.position = 1)
from ranked_associations
where association.club_id = ranked_associations.club_id
  and association.pavilion_id = ranked_associations.pavilion_id
  and association.is_primary = false;

create unique index if not exists pavilion_clubs_one_primary_per_club
  on public.pavilion_clubs (club_id)
  where is_primary;

comment on column public.pavilion_clubs.is_primary is
  'Indica o pavilhão principal do clube; só pode existir um por clube.';
