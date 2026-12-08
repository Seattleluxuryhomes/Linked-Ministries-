-- 0015 — a ministry's page wears its own colours, carries a Bible in the language it chooses (and by the name it chooses), holds a gallery,
-- and can say it walks with people through Disciples' Authority.
-- Founder, 2026-11-12: "a template that we can give to different ministries; the only thing that they would have to change are the
-- pictures and colors ... it'll have the Bible app ... including the language that they choose to use for the Bible." Asked "inside
-- linkedm.org or a separate template?" and "how wide should the colour choice be?", answered: inside linkedm.org, curated themes.
-- Founder, 2026-12-08: "easy to combine it with Disciples' Authority and allow a ministry to rebrand the Bible app." Answered: "a switch on
-- the page", and the Bible "should say Disciples' Authority", with the name up to the ministry.
--
--   * theme: one of twelve calm themes (server/themes.mjs). A theme is colour only; 0014's template (church, recovery, mission, mercy) is
--     the order of the page. The two go together. Every theme keeps the pale ground and dark words, and none is red.
--   * bible: at most two translations, in the order the ministry wants them. The database checks the shape; the server checks each against
--     data/bible/translations.json.
--   * bible_name: the Bible's own name (1 to 40 letters, one line); empty keeps "Disciples' Authority Bible".
--   * da: true shows the Disciples' Authority card, a link. Nothing moves between the two apps.
--   * photos: a page holds up to twelve pictures (it held two). A ministry may keep twenty-four, so a draft can hold twelve new ones while
--     the live copy still names its twelve.
-- 0014's lm.page_clean keeps every rule it had (and 0013's and 0007's under it): it is renamed lm.page_clean_0014, and the new lm.page_clean
-- checks the fields above, hands the rest to it, and puts them back together. The pictures are checked here, by 0007's rules, because the
-- older function stops at two. CREATE OR REPLACE keeps lm.photos_guard's grants as 0007 set them.

alter function lm.page_clean(uuid, jsonb) rename to page_clean_0014;

create function lm.page_clean(p_ministry uuid, d jsonb) returns jsonb language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare
  th text; bible jsonb; out_bible jsonb := '[]'::jsonb; tr text; da jsonb; nm text;
  photos jsonb; out_photos jsonb := '[]'::jsonb; r jsonb; pid uuid; al text; base jsonb;
begin
  if d is null or jsonb_typeof(d) <> 'object' then raise exception 'page_not_readable'; end if;
  th := btrim(coalesce(d ->> 'theme', ''));
  if th <> '' and th not in ('gold', 'clay', 'rose', 'plum', 'indigo', 'ocean', 'sky', 'teal', 'forest', 'olive', 'earth', 'slate') then
    raise exception 'theme_not_known' using hint = 'Choose one of the colors on the list.';
  end if;
  bible := coalesce(d -> 'bible', '[]'::jsonb);
  if jsonb_typeof(bible) <> 'array' or jsonb_array_length(bible) > 2 then raise exception 'bible_too_many' using hint = 'Choose one or two Bible languages.'; end if;
  for r in select * from jsonb_array_elements(bible) loop
    tr := case when jsonb_typeof(r) = 'string' then r #>> '{}' else '' end;
    if tr !~ '^[a-z]{2,3}-[a-z0-9]{2,10}$' then raise exception 'bible_not_known' using hint = 'Choose a Bible language from the list.'; end if;
    if out_bible ? tr then raise exception 'bible_twice' using hint = 'Choose two different Bible languages, or just one.'; end if;
    out_bible := out_bible || jsonb_build_array(tr);
  end loop;
  da := d -> 'da';
  if da is not null and jsonb_typeof(da) not in ('boolean', 'null') then raise exception 'da_not_readable' using hint = 'Turn the Disciples'' Authority card on or off.'; end if;
  nm := btrim(coalesce(d ->> 'bible_name', ''));
  if nm <> '' and (length(nm) > 40 or nm ~ '[[:cntrl:]]') then raise exception 'bible_name_not_readable' using hint = 'Give your Bible a name of 40 letters or fewer, on one line. Or leave it empty.'; end if;
  photos := coalesce(d -> 'photos', '[]'::jsonb);
  if jsonb_typeof(photos) <> 'array' or jsonb_array_length(photos) > 12 then raise exception 'too_many_photos' using hint = 'A page holds twelve pictures at most.'; end if;
  for r in select * from jsonb_array_elements(photos) loop
    begin pid := (r ->> 'id')::uuid; exception when others then raise exception 'photo_not_found' using hint = 'That picture was not found. Add it again.'; end;
    if not exists (select 1 from lm.page_photos where id = pid and ministry_id = p_ministry) then raise exception 'photo_not_found' using hint = 'That picture was not found. Add it again.'; end if;
    if out_photos @> jsonb_build_array(jsonb_build_object('id', pid::text)) then raise exception 'photo_twice' using hint = 'That picture is on the page twice. Take one off.'; end if;
    al := left(btrim(coalesce(r ->> 'alt', '')), 160);
    if al ~ '[[:cntrl:]]' then al := ''; end if;
    out_photos := out_photos || jsonb_build_array(jsonb_build_object('id', pid::text, 'alt', al));
  end loop;
  base := lm.page_clean_0014(p_ministry, (d - 'theme' - 'bible' - 'da' - 'bible_name') || jsonb_build_object('photos', '[]'::jsonb));
  return base || jsonb_build_object('photos', out_photos) || jsonb_strip_nulls(jsonb_build_object('theme', nullif(th, ''),
    'bible', case when jsonb_array_length(out_bible) > 0 then out_bible end, 'da', case when da = 'true'::jsonb then true end, 'bible_name', nullif(nm, '')));
end $$;

-- a ministry keeps up to twenty-four pictures: twelve the public reads and twelve in a draft
create or replace function lm.photos_guard() returns trigger language plpgsql security definer set search_path = lm, app, pg_temp as $$
begin
  if (select count(*) from lm.page_photos where ministry_id = new.ministry_id) >= 24 then
    raise exception 'too_many_photos' using hint = 'Take a picture off your page first. A page holds twelve pictures.';
  end if;
  return new;
end $$;

revoke all on function lm.page_clean(uuid, jsonb), lm.page_clean_0014(uuid, jsonb) from public, anon, authenticated;

-- Down: drop function lm.page_clean(uuid, jsonb); alter function lm.page_clean_0014(uuid, jsonb) rename to page_clean; put 0007's lm.photos_guard() back.
