-- 0016 — a person at Linked Ministries can build a verified ministry's website for it, from the same form and the same rules.
-- Founder, 2026-12-08: "They have to be verified first but we should be able to build their website based on this template." Asked who builds
-- it after verification, answered: "Both" (the ministry on My ministry, and the Linked Ministries team on Review).
--
--   * Only a person on the team (lm.is_steward()) may call these. Only a verified ministry (status 'public') gets a page built for it.
--   * The words go through lm.page_clean, so every rule a ministry's own form keeps is kept here.
--   * The team never changes a ministry's name or city here; those are the ministry's, read in Review (0002's rule).
--   * "Save and publish" makes the page public in one step, written as an approval with the team member's name (lm.page_review's way). A
--     draft can be saved first. The ministry's lead can change the page later from My ministry; a change waits for review as before.
--   * A person on the team can see any picture: the team reads every picture before it is public anyway.
--   * Every insert and update writes an lm.events row with the team member's name (the triggers 0007 put on lm.pages and lm.page_photos).
-- New functions get no grant until they need one (CLAUDE.md rule 16): revoked from everyone, then granted to signed-in people only;
-- each refuses anyone who is not on the team.

-- the verified ministries, and where each one's page stands (for the "Build a website" list on Review)
create function lm.steward_ministries() returns jsonb language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
begin
  if not lm.is_steward() then raise exception 'steward_required' using hint = 'Only a person on the Linked Ministries team can do that.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'city', m.city, 'state', m.state, 'country', m.country,
            'page', case when g.id is null then null else jsonb_build_object('slug', g.slug, 'state', g.state, 'has_live', g.live is not null) end) order by m.name), '[]'::jsonb)
          from lm.ministries m left join lm.pages g on g.ministry_id = m.id where m.status = 'public');
end $$;

-- one verified ministry's page, as its own lead would read it (the form's draft, or nothing yet)
create function lm.page_for(p_ministry uuid) returns jsonb language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare m lm.ministries; g lm.pages;
begin
  if not lm.is_steward() then raise exception 'steward_required' using hint = 'Only a person on the Linked Ministries team can do that.'; end if;
  select * into m from lm.ministries where id = p_ministry;
  if m.id is null or m.status <> 'public' then raise exception 'ministry_not_public' using hint = 'Read the ministry first. Its website can be built once it is verified.'; end if;
  select * into g from lm.pages where ministry_id = m.id;
  if g.id is null then
    return jsonb_build_object('exists', false, 'suggested_slug', lm.page_slug_for(m.name), 'ministry', jsonb_build_object('id', m.id, 'name', m.name, 'city', m.city, 'state', m.state, 'country', m.country, 'status', m.status));
  end if;
  return jsonb_build_object('exists', true, 'slug', g.slug, 'slug_edits', g.slug_edits, 'slug_locked', g.live is not null or g.slug_edits >= 1,
    'state', g.state, 'review_note', g.review_note, 'draft', g.draft, 'has_live', g.live is not null, 'live_at', g.live_at, 'public', g.live is not null,
    'ministry', jsonb_build_object('id', m.id, 'name', m.name, 'city', m.city, 'state', m.state, 'country', m.country, 'status', m.status));
end $$;

-- a picture for a verified ministry's page, added by the team
create function lm.photo_add_for(p_ministry uuid, p_type text, p_bytes bytea, p_alt text) returns uuid language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare v_id uuid;
begin
  if not lm.is_steward() then raise exception 'steward_required' using hint = 'Only a person on the Linked Ministries team can do that.'; end if;
  if not lm.ministry_is_public(p_ministry) then raise exception 'ministry_not_public' using hint = 'Read the ministry first. Its website can be built once it is verified.'; end if;
  insert into lm.page_photos (ministry_id, content_type, bytes, alt, created_by) values (p_ministry, p_type, p_bytes, nullif(left(btrim(coalesce(p_alt, '')), 160), ''), auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- save a verified ministry's page for it; with p_publish, make it public now (an approval with the team member's name)
create function lm.page_save_for(p_ministry uuid, p_slug text, p_draft jsonb, p_publish boolean) returns jsonb language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare m lm.ministries; g lm.pages; v_clean jsonb; v_slug text := lower(btrim(coalesce(p_slug, ''))); v_suggest text;
begin
  if not lm.is_steward() then raise exception 'steward_required' using hint = 'Only a person on the Linked Ministries team can do that.'; end if;
  select * into m from lm.ministries where id = p_ministry;
  if m.id is null or m.status <> 'public' then raise exception 'ministry_not_public' using hint = 'Read the ministry first. Its website can be built once it is verified.'; end if;
  v_clean := lm.page_clean(m.id, p_draft);
  select * into g from lm.pages where ministry_id = m.id for update;
  if g.id is null then
    v_suggest := lm.page_slug_for(m.name);
    if v_slug = '' then v_slug := v_suggest; end if;
    if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) not between 3 and 60 then raise exception 'slug_not_readable' using hint = 'The address is 3 to 60 letters, numbers and dashes, with no spaces.'; end if;
    if exists (select 1 from lm.pages where slug = v_slug) then raise exception 'slug_taken' using hint = 'Another ministry already has that address. Choose a different one.'; end if;
    insert into lm.pages (ministry_id, slug, slug_edits, draft, state, created_by)
    values (m.id, v_slug, case when v_slug = v_suggest then 0 else 1 end, v_clean, 'draft', auth.uid()) returning * into g;
  else
    if v_slug <> '' and v_slug <> g.slug then
      if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) not between 3 and 60 then raise exception 'slug_not_readable' using hint = 'The address is 3 to 60 letters, numbers and dashes, with no spaces.'; end if;
      if exists (select 1 from lm.pages where slug = v_slug) then raise exception 'slug_taken' using hint = 'Another ministry already has that address. Choose a different one.'; end if;
    else v_slug := g.slug; end if;
    update lm.pages set slug = v_slug, draft = v_clean, state = case when g.live is not null and v_clean = g.live then 'approved' else 'draft' end, review_note = null
     where id = g.id returning * into g;
  end if;
  if p_publish then
    update lm.pages set live = draft, live_at = now(), live_by = auth.uid(), state = 'approved', submitted_at = coalesce(submitted_at, now()), review_note = null where id = g.id returning * into g;
    perform lm.log(m.id, 'page.approved', jsonb_build_object('id', g.id, 'built_by_team', true));
  end if;
  -- a picture no copy names any more, and a few minutes old, is thrown away (0007's rule)
  delete from lm.page_photos p where p.ministry_id = m.id
    and not (g.draft -> 'photos' @> jsonb_build_array(jsonb_build_object('id', p.id::text)) or coalesce(g.live, '{}'::jsonb) -> 'photos' @> jsonb_build_array(jsonb_build_object('id', p.id::text)))
    and p.created_at < now() - interval '10 minutes';
  return jsonb_build_object('state', g.state, 'slug', g.slug, 'public', g.live is not null);
end $$;

-- a picture, for whoever may see it (0007's lm.photo_get, plus: a person on the team sees any picture, for building and reading pages)
create or replace function lm.photo_get(p_id uuid) returns table (content_type text, bytes bytea, is_public boolean) language sql stable security definer set search_path = lm, app, pg_temp as $$
  select p.content_type, p.bytes,
         exists (select 1 from lm.pages g join lm.ministries m on m.id = g.ministry_id where g.ministry_id = p.ministry_id and m.status = 'public' and g.live -> 'photos' @> jsonb_build_array(jsonb_build_object('id', p.id::text)))
    from lm.page_photos p
   where p.id = p_id and (
         exists (select 1 from lm.pages g join lm.ministries m on m.id = g.ministry_id where g.ministry_id = p.ministry_id and m.status = 'public' and g.live -> 'photos' @> jsonb_build_array(jsonb_build_object('id', p.id::text)))
      or (auth.uid() is not null and p.ministry_id = lm.my_ministry())
      or (auth.uid() is not null and lm.is_steward()))
$$;

revoke all on function lm.steward_ministries(), lm.page_for(uuid), lm.photo_add_for(uuid, text, bytea, text), lm.page_save_for(uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function lm.steward_ministries(), lm.page_for(uuid), lm.photo_add_for(uuid, text, bytea, text), lm.page_save_for(uuid, text, jsonb, boolean) to authenticated;

-- Down: drop function lm.page_save_for(uuid, text, jsonb, boolean), lm.photo_add_for(uuid, text, bytea, text), lm.page_for(uuid), lm.steward_ministries();
-- put 0007's lm.photo_get(uuid) back.
