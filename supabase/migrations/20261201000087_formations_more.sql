-- Formations, the rest (after 086):
--   1. the team hears when the formations change: one Inbox item per person, however many saves (and an email digest);
--   2. music and a video to watch beside the stage: formation_plans.media, and music files in storage;
--   3. a read-only link to the Formations page (practice_shares.page);
--   4. the sample project gets formations.

-- ---------- 1) "Maya changed the formations" ----------
alter type public.notification_kind add value if not exists 'formations_changed';

-- The version the team was last told about. Saves bump version; telling the team catches this up.
alter table public.formation_plans add column if not exists notified_version integer not null default 1;

-- Called by the app a few minutes after someone's last change (or when they leave the page), not on every save.
-- Everyone else in the project who hasn't turned it off gets one Inbox item; an unread one is moved up instead of
-- adding another.
create or replace function public.notify_formations_changed(p_project uuid)
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  f public.formation_plans;
  told integer := 0;
  u record;
begin
  if me is null or not private.can_edit_formations(p_project) then
    raise exception 'Only people who can change the formations can tell the team.' using errcode = '42501';
  end if;
  select * into f from public.formation_plans where project_id = p_project for update;
  if f.project_id is null or f.version <= f.notified_version then return 0; end if;
  if exists (select 1 from public.projects p where p.id = p_project and (p.is_sample or p.deleted_at is not null)) then
    update public.formation_plans set notified_version = f.version where project_id = p_project;
    return 0;
  end if;
  for u in
    select m.user_id from public.project_members m
    where m.project_id = p_project and m.user_id <> me
      and coalesce((select (pr.notify ->> 'formations')::boolean from public.profiles pr where pr.id = m.user_id), true)
  loop
    update public.notifications n set created_at = now(), actor_id = me
      where n.id = (select x.id from public.notifications x
                    where x.user_id = u.user_id and x.project_id = p_project and x.kind = 'formations_changed'
                      and x.read_at is null and x.emailed_at is null
                    order by x.created_at desc limit 1);
    if not found then
      insert into public.notifications (user_id, kind, actor_id, project_id) values (u.user_id, 'formations_changed', me, p_project);
    end if;
    told := told + 1;
  end loop;
  -- Only catch up to this version: the trigger below doesn't bump version for this update.
  update public.formation_plans set notified_version = f.version where project_id = p_project;
  return told;
end;
$$;
revoke execute on function public.notify_formations_changed(uuid) from public, anon;
grant execute on function public.notify_formations_changed(uuid) to authenticated;

-- ---------- 2) Music and a video beside the stage ----------
-- media: { "clock": "choreo" | "music" | "none",
--          "music": { "path", "name", "duration", "bpm", "start" },            a file in storage: <project>/formations/…
--          "ref":   { "kind": "choreo" | "video" | "youtube" | "none", "video_id", "youtube", "title", "offset" } }
alter table public.formation_plans add column if not exists media jsonb not null default '{}'::jsonb;
alter table public.formation_plans drop constraint if exists formation_plans_media_shape;
alter table public.formation_plans add constraint formation_plans_media_shape check (
  jsonb_typeof(media) = 'object' and octet_length(media::text) <= 4000
  and (media -> 'music' -> 'path' is null or (media -> 'music' ->> 'path') like (project_id::text || '/formations/%'))
);

-- Music files go where takes go (the same storage limit counts them).
update storage.buckets
   set allowed_mime_types = array['video/mp4', 'video/quicktime', 'video/webm', 'image/jpeg', 'image/webp',
                                  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg']
 where id = 'takes';

-- Storage used: takes, page photos, and formations music.
create or replace function private.storage_used(p_user uuid)
returns bigint
language sql stable security definer set search_path = ''
as $fn$
  select coalesce((
    select sum((o.metadata->>'size')::bigint)
    from public.project_members m
    join public.projects p on p.id = m.project_id and p.deleted_at is null
    join public.takes t on t.project_id = p.id and t.deleted_at is null
      and exists (select 1 from public.videos v where v.id = t.video_id and v.deleted_at is null)
    join storage.objects o on o.bucket_id = 'takes' and o.name in (t.storage_path, t.thumb_path)
    where m.user_id = p_user and m.role = 'owner'
  ), 0)::bigint + coalesce((
    select sum((o.metadata->>'size')::bigint)
    from public.project_members m
    join public.projects p on p.id = m.project_id and p.deleted_at is null
    join storage.objects o on o.bucket_id = 'takes' and (o.name like p.id::text || '/pages/%' or o.name like p.id::text || '/formations/%')
    where m.user_id = p_user and m.role = 'owner'
  ), 0)::bigint;
$fn$;

-- The hourly cleanup keeps the music the formations use.
create or replace function public.storage_orphans(p_limit int default 500)
returns setof text
language sql stable security definer set search_path = ''
as $fn$
  select o.name from storage.objects o
  where o.bucket_id = 'takes'
    and o.created_at < now() - interval '2 days'
    and not exists (select 1 from public.takes t where t.storage_path = o.name or t.thumb_path = o.name)
    and not (o.name like '%/pages/%' and exists (
      select 1 from public.project_pages pg
      where pg.id::text = split_part(o.name, '/', 3) and position(o.name in pg.body) > 0))
    and not (o.name like '%/formations/%' and exists (
      select 1 from public.formation_plans f
      where f.project_id::text = split_part(o.name, '/', 1) and f.media -> 'music' ->> 'path' = o.name))
  order by o.created_at
  limit p_limit;
$fn$;
revoke execute on function public.storage_orphans(int) from public, anon, authenticated;
grant execute on function public.storage_orphans(int) to service_role;

-- ---------- 3) A read-only link to the Formations page ----------
alter table public.practice_shares add column if not exists page text not null default 'practice';
alter table public.practice_shares drop constraint if exists practice_shares_page;
alter table public.practice_shares add constraint practice_shares_page check (page in ('practice', 'formations'));
-- One live link per project and page.
drop index if exists public.practice_shares_one_live;
create unique index if not exists practice_shares_one_live on public.practice_shares (project_id, page) where not revoked;

-- A Practice link needs a choreo video; a Formations link needs formations.
create or replace function private.share_target(p_token text)
returns table (project_id uuid, video_id uuid, take_id uuid, allow_requests boolean)
language sql stable security definer set search_path = ''
as $$
  select s.project_id, s.video_id,
    (select t.id from public.takes t where t.video_id = s.video_id and t.deleted_at is null order by t.number desc limit 1),
    s.allow_requests
  from public.video_shares s
  join public.videos v on v.id = s.video_id and v.deleted_at is null
  join public.projects p on p.id = s.project_id and p.deleted_at is null and not p.is_sample
  where s.token = p_token and not s.revoked and (s.expires_at is null or s.expires_at > now())
  union all
  select ps.project_id, null::uuid, null::uuid, ps.allow_requests
  from public.practice_shares ps
  join public.projects p on p.id = ps.project_id and p.deleted_at is null and not p.is_sample
  where ps.token = p_token and not ps.revoked and (ps.expires_at is null or ps.expires_at > now())
    and case ps.page
      when 'formations' then exists (select 1 from public.formation_plans f where f.project_id = ps.project_id)
      else p.choreo_video_id is not null or p.choreo_youtube is not null
    end;
$$;

-- ---------- 4) The sample project's formations ----------
-- Seven dancers (you and the six in the crew), five formations on the sample choreo video's sections.
create or replace function private.add_sample_formations(p uuid)
returns void
language plpgsql security definer set search_path = ''
as $fn$
declare
  me uuid;
  crew uuid[];
  ids text[] := array['s1', 's2', 's3', 's4', 's5', 's6', 's7'];
  colors text[] := array['#7b6cff', '#3b9eff', '#13b5ad', '#f0609e', '#e8b007', '#f27a2e', '#2fbf5b'];
  spots jsonb := '[]'::jsonb;
  -- x from stage right (−) to stage left (+), y from the front; one row per formation, one point per dancer.
  shapes numeric[][][] := array[
    [[0, 1], [-1, 1.75], [1, 1.75], [-2, 2.5], [2, 2.5], [-3, 3.25], [3, 3.25]],
    [[-0.75, 1.5], [-2.25, 1.5], [0.75, 1.5], [2.25, 1.5], [-1.5, 3], [0, 3], [1.5, 3]],
    [[0, 2.75], [-3, 1], [-2, 1.5], [-1, 2], [1, 3.25], [2, 3.75], [3, 4.25]],
    [[0, 1], [-1, 2], [1, 2], [-2, 3], [0, 3], [2, 3], [0, 4]],
    [[0, 1.75], [-1, 1.9], [1, 1.9], [-2, 2.2], [2, 2.2], [-3, 2.6], [3, 2.6]]
  ];
  times numeric[][] := array[[1.25, 4.9], [7.37, 2.45], [13.49, 1.5], [15.94, 2.45], [28.19, 2.45]];
  labels text[] := array['Hook groove', 'Squats', 'Walk-up', 'Formation change', 'Ending pose'];
  notes text[] := array['', 'Front row low, back row high. Keep the gaps even.', '', 'Front row steps up on 5-6 while the back row splits. Nobody crosses in front of number 1.', 'Hold still for two counts after the last hit.'];
  scenes jsonb := '[]'::jsonb;
  pos jsonb;
  i int;
  k int;
begin
  select created_by into me from public.projects where id = p and is_sample;
  if not found or exists (select 1 from public.formation_plans where project_id = p) then return; end if;
  select array_agg(user_id order by user_id) into crew from public.project_members where project_id = p and user_id::text like '5a3b0000-%';
  if crew is null or array_length(crew, 1) < 6 then return; end if; -- not one of our seeded samples
  for k in 1 .. 7 loop
    spots := spots || jsonb_build_array(jsonb_build_object('id', ids[k], 'number', k, 'color', colors[k],
      'member_id', case when k = 1 then me else crew[k - 1] end, 'name', ''));
  end loop;
  for i in 1 .. 5 loop
    pos := '{}'::jsonb;
    for k in 1 .. 7 loop
      pos := pos || jsonb_build_object(ids[k], jsonb_build_object('x', shapes[i][k][1], 'y', shapes[i][k][2]));
    end loop;
    scenes := scenes || jsonb_build_array(jsonb_build_object('id', 'f' || i, 'at', times[i][1], 'hold', times[i][2], 'label', labels[i], 'note', notes[i], 'pos', pos));
  end loop;
  insert into public.formation_plans (project_id, stage, spots, scenes, version, notified_version, updated_by, media)
  values (p, '{"half": 4, "depth": 5}'::jsonb, spots, scenes, 1, 1, crew[1], '{"clock": "choreo"}'::jsonb)
  on conflict (project_id) do nothing;
end;
$fn$;
revoke execute on function private.add_sample_formations(uuid) from public, anon, authenticated;

create or replace function public.create_sample_project(p_lang text default 'en', p_tz text default 'UTC')
returns uuid
language plpgsql security definer set search_path = ''
as $fn$
declare
  p uuid;
begin
  p := private.create_sample_project_seed(p_lang, p_tz);
  perform private.categorize_sample(p);
  perform private.add_sample_choreo(p);
  perform private.add_sample_parts(p);
  perform private.add_sample_formations(p);
  return p;
end;
$fn$;

-- A sample whose formations someone changed counts as changed (so "Reset the sample" asks first).
do $migration$
declare
  d text := pg_get_functiondef('public.reset_sample(text,text,boolean)'::regprocedure);
  anchor text := '    or exists (select 1 from public.project_groups where project_id = old_p and created_by = me)';
  found int;
begin
  found := (length(d) - length(replace(d, anchor, ''))) / length(anchor);
  if found <> 1 then
    raise exception 'reset_sample text not found exactly once (% times)', found;
  end if;
  d := replace(d, anchor, anchor || E'\n    or exists (select 1 from public.formation_plans where project_id = old_p and version > 1)');
  execute d;
end
$migration$;

-- Samples people have now.
select private.add_sample_formations(id) from public.projects where is_sample and deleted_at is null;

notify pgrst, 'reload schema';
