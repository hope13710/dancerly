-- The project owner can turn "Members can change formations" on and off.
-- projects has column-level UPDATE grants; 086 added members_edit_formations without one, so the
-- owner's update was refused ("You don't have permission to do that.") even though RLS allowed it.
-- The row policy "projects: owner can edit" still limits this to the owner.
grant update (members_edit_formations) on public.projects to authenticated;

-- An event can move to another project from its Edit box. The row policy "events: creator or owner edits"
-- still decides: its creator or the project owner may move it, and only into a project they're a member of.
grant update (project_id) on public.project_events to authenticated;

-- A project whose goal was that event loses the goal when the event moves away (the same as deleting it).
create or replace function private.event_moved()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.project_id is distinct from old.project_id then
    update public.projects set target_event_id = null where id = old.project_id and target_event_id = old.id;
  end if;
  return new;
end;
$$;
revoke execute on function private.event_moved() from public, anon, authenticated;
drop trigger if exists after_event_moved on public.project_events;
create trigger after_event_moved
  after update of project_id on public.project_events
  for each row execute function private.event_moved();
