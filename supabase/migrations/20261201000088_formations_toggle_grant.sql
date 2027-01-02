-- The project owner can turn "Members can change formations" on and off.
-- projects has column-level UPDATE grants; 086 added members_edit_formations without one, so the
-- owner's update was refused ("You don't have permission to do that.") even though RLS allowed it.
-- The row policy "projects: owner can edit" still limits this to the owner.
grant update (members_edit_formations) on public.projects to authenticated;
