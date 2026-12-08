-- 0013 — a ministry's page can say it walks with people through Disciples' Authority, and its Bible carries a name.
-- Founder, 2026-12-08: "It needs to be easy to combine it with Disciples' Authority and allow a ministry to rebrand the Bible app." Asked
-- how, answered: "A switch on the page", and on the Bible: "I think it should say Disciples' Authority, but having the option to rebrand
-- the website is up to the ministry that's applying."
--
--   * da: true when the ministry turns on the Disciples' Authority card. Nothing moves between the two apps: the card is a link.
--   * bible_name: the name the ministry gives its Bible (1 to 40 letters, one line). Empty keeps the default, "Disciples' Authority Bible".
-- 0012's lm.page_clean keeps every rule it had: it is renamed lm.page_clean_0012 and the new lm.page_clean calls it, then adds the two
-- fields. lm.page_save calls lm.page_clean by name, so it uses the new one. Neither function is granted to anyone (CLAUDE.md rule 16).

alter function lm.page_clean(uuid, jsonb) rename to page_clean_0012;

create function lm.page_clean(p_ministry uuid, d jsonb) returns jsonb language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare base jsonb; da jsonb; nm text;
begin
  base := lm.page_clean_0012(p_ministry, d);
  da := d -> 'da';
  if da is not null and jsonb_typeof(da) not in ('boolean', 'null') then raise exception 'da_not_readable' using hint = 'Turn the Disciples'' Authority card on or off.'; end if;
  nm := btrim(coalesce(d ->> 'bible_name', ''));
  if nm <> '' and (length(nm) > 40 or nm ~ '[[:cntrl:]]') then raise exception 'bible_name_not_readable' using hint = 'Give your Bible a name of 40 letters or fewer, on one line. Or leave it empty.'; end if;
  return base || jsonb_strip_nulls(jsonb_build_object('da', case when da = 'true'::jsonb then true end, 'bible_name', nullif(nm, '')));
end $$;

revoke all on function lm.page_clean(uuid, jsonb), lm.page_clean_0012(uuid, jsonb) from public, anon, authenticated;

-- Down: drop function lm.page_clean(uuid, jsonb); alter function lm.page_clean_0012(uuid, jsonb) rename to page_clean;
