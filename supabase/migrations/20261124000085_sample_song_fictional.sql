-- The sample's song becomes a made-up one. It used a real release (RED RED by CORTIS), which could read as if
-- dancerly works with the artist, and the landing page now uses the same made-up song: Nova Crew — Overdrive.
-- New samples (the seed is changed in place; the migration stops if a piece isn't found exactly once) and the
-- samples people have now.

do $migration$
declare
  d text := pg_get_functiondef('private.create_sample_project_seed(text,text)'::regprocedure);
  pairs text[][] := array[
    ['''Nova Crew — RED RED'', me, true,', '''Nova Crew — Overdrive'', me, true,'],
    ['with Jin''''s RED RED choreo.', 'with Jin''''s Overdrive choreo.'],
    ['''RED RED — CORTIS'')', '''Overdrive'')']
  ];
  i int;
  found int;
begin
  for i in 1 .. array_length(pairs, 1) loop
    found := (length(d) - length(replace(d, pairs[i][1], ''))) / length(pairs[i][1]);
    if found <> 1 then
      raise exception 'Sample text not found exactly once (% times): %', found, pairs[i][1];
    end if;
    d := replace(d, pairs[i][1], pairs[i][2]);
  end loop;
  execute d;
end
$migration$;

-- The samples people have now.
update public.projects
   set title = replace(title, 'RED RED', 'Overdrive'),
       goal = replace(goal, 'RED RED', 'Overdrive'),
       music_title = case when music_title = 'RED RED — CORTIS' then 'Overdrive' else music_title end
 where is_sample
   and (title like '%RED RED%' or goal like '%RED RED%' or music_title = 'RED RED — CORTIS');
