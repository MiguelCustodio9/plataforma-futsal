-- Consolidate permissive RLS policies without changing effective access.
-- SELECT and ALL policies are combined into one SELECT predicate per table.
-- ALL policies are then narrowed to equivalent INSERT, UPDATE and DELETE policies.

create temporary table _rls_select_access_to_merge on commit drop as
select
  tablename,
  string_agg('(' || qual || ')', ' OR ' order by policyname) as using_expression
from pg_policies
where schemaname = 'public'
  and cmd in ('SELECT', 'ALL')
  and roles = array['authenticated']::name[]
  and permissive = 'PERMISSIVE'
  and qual is not null
group by tablename;

create temporary table _rls_all_policies_to_split on commit drop as
select tablename, policyname, qual, with_check
from pg_policies
where schemaname = 'public'
  and cmd = 'ALL'
  and roles = array['authenticated']::name[]
  and permissive = 'PERMISSIVE';

do $$
declare
  v_row record;
  v_policy record;
  v_sql text;
begin
  -- Remove the original SELECT and ALL policies after capturing their predicates.
  for v_policy in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and cmd in ('SELECT', 'ALL')
      and roles = array['authenticated']::name[]
      and permissive = 'PERMISSIVE'
  loop
    execute format('drop policy %I on public.%I', v_policy.policyname, v_policy.tablename);
  end loop;

  -- Recreate one SELECT policy per table with the exact OR of the former
  -- SELECT and ALL USING expressions.
  for v_row in select tablename, using_expression from _rls_select_access_to_merge
  loop
    execute format(
      'create policy authenticated_select_access on public.%I for select to authenticated using (%s)',
      v_row.tablename,
      v_row.using_expression
    );
  end loop;

  -- Recreate each former ALL policy as equivalent write-only policies.
  for v_row in select * from _rls_all_policies_to_split
  loop
    if v_row.with_check is not null then
      execute format(
        'create policy %I on public.%I for insert to authenticated with check (%s)',
        left(v_row.policyname || '_insert', 63),
        v_row.tablename,
        v_row.with_check
      );
    end if;

    v_sql := format('create policy %I on public.%I for update to authenticated',
      left(v_row.policyname || '_update', 63), v_row.tablename);
    if v_row.qual is not null then
      v_sql := v_sql || format(' using (%s)', v_row.qual);
    end if;
    if v_row.with_check is not null then
      v_sql := v_sql || format(' with check (%s)', v_row.with_check);
    end if;
    execute v_sql;

    if v_row.qual is not null then
      execute format(
        'create policy %I on public.%I for delete to authenticated using (%s)',
        left(v_row.policyname || '_delete', 63),
        v_row.tablename,
        v_row.qual
      );
    end if;
  end loop;
end
$$;
