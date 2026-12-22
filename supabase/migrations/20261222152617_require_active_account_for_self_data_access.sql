-- Os tokens JWT existentes podem continuar válidos até expirarem.
-- Todas as leituras próprias de Jogadoras passam a exigir conta ativa.

alter policy players_read_sports_staff_and_self on public.players
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and profile_id = (select auth.uid())
  )
);

alter policy player_academic_grades_read on public.player_academic_grades
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_academic_grades.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy player_career_read_staff_and_self on public.player_career_history
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_career_history.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy player_education_read on public.player_education
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_education.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy player_employment_read on public.player_employment
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_employment.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy player_guardian_contacts_read on public.player_guardian_contacts
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_guardian_contacts.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy player_guardians_read_staff_and_self on public.player_guardians
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_guardians.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy medical_records_read_staff_and_self on public.player_medical_records
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_medical_records.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy physical_evaluations_read_staff_and_self on public.player_physical_evaluations
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_physical_evaluations.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy player_sports_activities_read on public.player_sports_activities
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_sports_activities.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy tactical_evaluations_read_staff_and_self on public.player_tactical_evaluations
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_tactical_evaluations.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy technical_evaluations_read_staff_and_self on public.player_technical_evaluations
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = player_technical_evaluations.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy match_lineups_read_player_own on public.match_lineups
using (
  public.current_user_has_role('jogadora'::public.app_role)
  and exists (select 1 from public.players p where p.id = match_lineups.player_id and p.profile_id = (select auth.uid()))
);

alter policy match_player_position_periods_read_player_own on public.match_player_position_periods
using (
  public.current_user_has_role('jogadora'::public.app_role)
  and exists (select 1 from public.players p where p.id = match_player_position_periods.player_id and p.profile_id = (select auth.uid()))
);

alter policy match_squad_read_player_own on public.match_squad
using (
  public.current_user_has_role('jogadora'::public.app_role)
  and exists (select 1 from public.players p where p.id = match_squad.player_id and p.profile_id = (select auth.uid()))
);

alter policy match_player_ratings_read on public.match_player_ratings
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = match_player_ratings.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy training_attendance_read on public.training_attendance
using (
  public.current_user_can_read_players()
  or (
    public.current_user_has_role('jogadora'::public.app_role)
    and exists (select 1 from public.players p where p.id = training_attendance.player_id and p.profile_id = (select auth.uid()))
  )
);

alter policy "Users register own access activity" on public.access_activity
with check (
  profile_id = (select auth.uid())
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
);

alter policy profiles_update_own_display_name on public.profiles
using (id = (select auth.uid()) and status = 'ativo'::public.account_status)
with check (id = (select auth.uid()) and status = 'ativo'::public.account_status);

alter policy "Users read own push notifications" on public.push_notifications
using (
  profile_id = (select auth.uid())
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
);

alter policy "Users mark own push notifications read" on public.push_notifications
using (
  profile_id = (select auth.uid())
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
)
with check (
  profile_id = (select auth.uid())
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
);

alter policy profile_photos_owner_delete on storage.objects
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
);

alter policy profile_photos_owner_insert on storage.objects
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
);

alter policy profile_photos_owner_select on storage.objects
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
);

alter policy profile_photos_owner_update on storage.objects
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
)
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'ativo'::public.account_status)
);

alter policy profile_photos_player_own_select on storage.objects
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'players'
  and public.current_user_has_role('jogadora'::public.app_role)
  and exists (
    select 1 from public.players player
    where player.id::text = (storage.foldername(objects.name))[2]
      and player.profile_id = (select auth.uid())
  )
);
