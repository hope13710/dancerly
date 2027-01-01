-- Formations: who stands where on stage, formation by formation, on the same clock as the project's choreo video.
-- One plan per project:
--   • stage:  { "half": 4, "depth": 5 }  stage units from center to each side, and from the front to the back;
--   • spots:  [{ "id", "number", "color", "member_id" | null, "name" }]  a spot is a member, or a named or open place;
--   • scenes: [{ "id", "at", "hold", "label", "pos": { spotId: { "x", "y" } } }]  times in seconds of the choreo
--             video (or of the plan itself when there's none); y = 0 is the front, toward the audience.
-- Everyone in the project can see it. The owner edits it; everyone else too while projects.members_edit_formations
-- is on (off by default). version guards against two people saving over each other: a save names the version it
-- started from, and the app reloads when it has changed.

alter table public.projects add column if not exists members_edit_formations boolean not null default false;

create table if not exists public.formation_plans (
  project_id uuid primary key references public.projects (id) on delete cascade,
  stage jsonb not null default '{"half": 4, "depth": 5}'::jsonb,
  spots jsonb not null default '[]'::jsonb,
  scenes jsonb not null default '[]'::jsonb,
  version integer not null default 1,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint formation_plans_shapes check (
    jsonb_typeof(stage) = 'object' and jsonb_typeof(spots) = 'array' and jsonb_typeof(scenes) = 'array'
    and jsonb_array_length(spots) <= 40 and jsonb_array_length(scenes) <= 300
    and octet_length(scenes::text) <= 1000000
  )
);

alter table public.formation_plans enable row level security;

create or replace function private.can_edit_formations(p_project uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_project_owner(p_project)
    or (private.is_project_member(p_project) and exists (select 1 from public.projects p where p.id = p_project and p.members_edit_formations));
$$;
revoke execute on function private.can_edit_formations(uuid) from public, anon;
grant execute on function private.can_edit_formations(uuid) to authenticated;

drop policy if exists "formations: members can see" on public.formation_plans;
create policy "formations: members can see" on public.formation_plans
  for select to authenticated using (private.is_project_member(project_id));
drop policy if exists "formations: editors can create" on public.formation_plans;
create policy "formations: editors can create" on public.formation_plans
  for insert to authenticated with check (private.can_edit_formations(project_id));
drop policy if exists "formations: editors can change" on public.formation_plans;
create policy "formations: editors can change" on public.formation_plans
  for update to authenticated using (private.can_edit_formations(project_id)) with check (private.can_edit_formations(project_id));
drop policy if exists "formations: owner can clear" on public.formation_plans;
create policy "formations: owner can clear" on public.formation_plans
  for delete to authenticated using (private.is_project_owner(project_id));

-- Who saved last and when, set by the database (not the client).
create or replace function private.touch_formations()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end;
$$;
revoke execute on function private.touch_formations() from public, anon, authenticated;
drop trigger if exists before_formations_touch on public.formation_plans;
create trigger before_formations_touch before insert or update on public.formation_plans for each row execute function private.touch_formations();

-- People looking at the plan see changes as they're saved.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'formation_plans') then
    alter publication supabase_realtime add table public.formation_plans;
  end if;
end;
$$;
