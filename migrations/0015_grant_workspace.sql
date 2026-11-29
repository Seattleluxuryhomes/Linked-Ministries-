-- 0015 — grant projects: a folder for each application, beside the money grants in 0008 (those rows are gifts the board
-- votes on; these rows are applications a ministry or the team is writing). The public list is what a funder published, copied
-- only as written. Permissions follow 0004: no table grant, new functions revoked until a role needs one, and the record is
-- ids and field names (lm.audit), never the words a person wrote.
--
-- The eight rows seeded below are the team's own list, in the words that were given. Nothing else was added about a funder.

create table lm.catalog (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (length(btrim(title)) between 2 and 200 and title !~ '[[:cntrl:]]'),
  funder         text not null default '' check (length(funder) <= 160 and funder !~ '[[:cntrl:]]'),
  deadline       date,
  deadline_note  text not null default '' check (length(deadline_note) <= 160 and deadline_note !~ '[[:cntrl:]]'),
  award_note     text not null default '' check (length(award_note) <= 80 and award_note !~ '[[:cntrl:]]'),
  focus          text not null default '' check (focus in ('', 'youth', 'tech', 'faith', 'housing')),
  eligibility    text not null default '' check (length(eligibility) <= 300 and eligibility !~ '[[:cntrl:]]'),
  requirements   text not null default '' check (length(requirements) <= 800 and requirements !~ '[[:cntrl:]]'),
  official_url   text check (official_url is null or (official_url ~* '^https://[^[:space:]]+$' and length(official_url) <= 300)),
  urgent         boolean not null default false,
  seeded         boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index catalog_by_deadline on lm.catalog (deadline nulls last, title);

create table lm.catalog_saves (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id),
  catalog_id  uuid not null references lm.catalog (id),
  created_at  timestamptz not null default now(),
  unique (user_id, catalog_id)
);

create table lm.applications (
  id             uuid primary key default gen_random_uuid(),
  scope          text not null check (scope in ('team', 'ministry')),
  ministry_id    uuid references lm.ministries (id),
  catalog_id     uuid references lm.catalog (id),
  title          text not null check (length(btrim(title)) between 2 and 200 and title !~ '[[:cntrl:]]'),
  status         text not null default 'queued' check (status in ('queued', 'drafting', 'needs_review', 'ready', 'submitted')),
  deadline       date,
  deadline_note  text not null default '' check (length(deadline_note) <= 160),
  funder         text not null default '' check (length(funder) <= 160),
  award_note     text not null default '' check (length(award_note) <= 80),
  focus          text not null default '' check (focus in ('', 'youth', 'tech', 'faith', 'housing')),
  eligibility    text not null default '' check (length(eligibility) <= 300),
  requirements   text not null default '' check (length(requirements) <= 800),
  official_url   text check (official_url is null or (official_url ~* '^https://[^[:space:]]+$' and length(official_url) <= 300)),
  urgent         boolean not null default false,
  sections       jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  saved_at       timestamptz,
  created_by     uuid references auth.users (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((scope = 'ministry') = (ministry_id is not null))
);
create index applications_by_deadline on lm.applications (deadline nulls last, title);
create index applications_by_ministry on lm.applications (ministry_id, updated_at desc);

create table lm.application_files (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references lm.applications (id),
  file_name       text not null check (length(btrim(file_name)) between 1 and 180 and file_name !~ '[[:cntrl:]/\\]'),
  content_type    text not null default 'application/octet-stream' check (length(content_type) between 3 and 120),
  byte_size       integer not null check (byte_size > 0 and byte_size <= 8388608),
  storage         text not null check (storage in ('db', 'local', 's3')),
  storage_key     text not null check (storage_key ~ '^[A-Za-z0-9-]{8,80}$'),
  created_by      uuid references auth.users (id),
  created_at      timestamptz not null default now()
);
create index application_files_by_app on lm.application_files (application_id, created_at);

create table lm.application_blobs (
  file_id  uuid primary key references lm.application_files (id) on delete cascade,
  bytes    bytea not null
);

alter table lm.catalog enable row level security;
alter table lm.catalog_saves enable row level security;
alter table lm.applications enable row level security;
alter table lm.application_files enable row level security;
alter table lm.application_blobs enable row level security;

create trigger touch before update on lm.catalog for each row execute function lm.touch();
create trigger touch before update on lm.applications for each row execute function lm.touch();
create trigger audit after insert or update or delete on lm.catalog for each row execute function lm.audit();
create trigger audit after insert or update or delete on lm.catalog_saves for each row execute function lm.audit();
create trigger audit after insert or update or delete on lm.applications for each row execute function lm.audit();
create trigger audit after insert or update or delete on lm.application_files for each row execute function lm.audit();

-- ---- checks the database keeps -----------------------------------------------------------------------------------------------
create function lm.sections_ok(p jsonb) returns void
language plpgsql immutable set search_path = lm, app, pg_temp as $$
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) < 1 or jsonb_array_length(p) > 12 then
    raise exception 'sections_not_readable' using hint = 'The draft needs its sections, and no more than twelve.';
  end if;
  if (select count(*) from jsonb_array_elements(p) e) <> (select count(distinct e->>'key') from jsonb_array_elements(p) e) then
    raise exception 'sections_not_readable' using hint = 'Each section needs its own name.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'key', '') !~ '^[a-z0-9_]{1,40}$'
       or length(btrim(coalesce(e->>'heading', ''))) < 2
       or length(coalesce(e->>'heading', '')) > 80
       or length(coalesce(e->>'body', '')) > 4000
       or regexp_replace(coalesce(e->>'heading', ''), E'[\n\r\t]', '', 'g') ~ '[[:cntrl:]]'
       or regexp_replace(coalesce(e->>'body', ''), E'[\n\r\t]', '', 'g') ~ '[[:cntrl:]]'
  ) then
    raise exception 'sections_not_readable' using hint = 'A section is missing its heading, or it is too long.';
  end if;
end $$;

create function lm.application_visible(p_id uuid) returns boolean
language sql stable security definer set search_path = lm, app, pg_temp as $$
  select exists (
    select 1 from lm.applications a
    where a.id = p_id and (
      (a.scope = 'team' and lm.is_steward()) or
      (a.scope = 'ministry' and a.ministry_id is not null and a.ministry_id = lm.my_ministry())
    )
  )
$$;

-- ---- the public list ---------------------------------------------------------------------------------------------------------
create function lm.catalog_list(p_q text, p_focus text, p_when text) returns jsonb
language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare q text := replace(replace(replace(left(btrim(coalesce(p_q, '')), 80), '%', ''), '_', ''), '\', '');
        f text := lower(left(btrim(coalesce(p_focus, '')), 20));
        w text := lower(left(btrim(coalesce(p_when, '')), 20));
begin
  if f not in ('', 'youth', 'tech', 'faith', 'housing') then f := ''; end if;
  if w not in ('', 'soon', 'later', 'urgent') then w := ''; end if;
  return coalesce((
    select jsonb_agg(row_to_json(s)::jsonb order by s.deadline nulls last, s.title)
    from (
      select c.id, c.title, c.funder, to_char(c.deadline, 'YYYY-MM-DD') as deadline, c.deadline_note, c.award_note,
             c.focus, c.eligibility, c.requirements, c.official_url, c.urgent,
             (auth.uid() is not null and exists (select 1 from lm.catalog_saves v where v.catalog_id = c.id and v.user_id = auth.uid())) as saved
      from lm.catalog c
      where (q = '' or c.title ilike '%' || q || '%' or c.funder ilike '%' || q || '%' or c.eligibility ilike '%' || q || '%'
             or c.deadline_note ilike '%' || q || '%' or c.award_note ilike '%' || q || '%' or c.requirements ilike '%' || q || '%')
        and (f = '' or c.focus = f)
        and (w = '' or (w = 'urgent' and c.urgent)
             or (w = 'soon' and c.deadline is not null and c.deadline >= current_date and c.deadline <= current_date + 30)
             or (w = 'later' and c.deadline is not null and c.deadline > current_date + 30))
    ) s
  ), '[]'::jsonb);
end $$;

create function lm.catalog_one(p_id uuid) returns jsonb
language sql stable security definer set search_path = lm, app, pg_temp as $$
  select case when c.id is null then null else jsonb_build_object(
    'id', c.id, 'title', c.title, 'funder', c.funder, 'deadline', to_char(c.deadline, 'YYYY-MM-DD'),
    'deadline_note', c.deadline_note, 'award_note', c.award_note, 'focus', c.focus, 'eligibility', c.eligibility,
    'requirements', c.requirements, 'official_url', c.official_url, 'urgent', c.urgent,
    'saved', auth.uid() is not null and exists (select 1 from lm.catalog_saves v where v.catalog_id = c.id and v.user_id = auth.uid())
  ) end
  from (select 1) x
  left join lm.catalog c on c.id = p_id
$$;

create function lm.catalog_save(p_id uuid) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not exists (select 1 from lm.catalog where id = p_id) then raise exception 'no_such_catalog' using hint = 'That grant was not found.'; end if;
  insert into lm.catalog_saves (user_id, catalog_id) values (auth.uid(), p_id) on conflict (user_id, catalog_id) do nothing;
end $$;

create function lm.catalog_unsave(p_id uuid) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  delete from lm.catalog_saves where user_id = auth.uid() and catalog_id = p_id;
end $$;

create function lm.catalog_write(
  p_id uuid, p_title text, p_funder text, p_deadline date, p_deadline_note text, p_award text,
  p_focus text, p_eligibility text, p_requirements text, p_url text, p_urgent boolean
) returns uuid
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare t text := btrim(coalesce(p_title, ''));
        f text := lower(btrim(coalesce(p_focus, '')));
        u text := nullif(btrim(coalesce(p_url, '')), '');
        i uuid;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not lm.is_steward() then raise exception 'steward_required' using hint = 'Only the Linked Ministries team can change the grant list.'; end if;
  if length(t) < 2 or length(t) > 200 then raise exception 'title_needed' using hint = 'Give the grant a short name.'; end if;
  if f not in ('', 'youth', 'tech', 'faith', 'housing') then raise exception 'focus_not_known' using hint = 'Choose a focus from the list, or leave it blank.'; end if;
  if u is not null and u !~* '^https://[^[:space:]]+$' then raise exception 'url_not_readable' using hint = 'A link to the funder starts with https://. Or leave it empty.'; end if;
  if p_id is null then
    insert into lm.catalog (title, funder, deadline, deadline_note, award_note, focus, eligibility, requirements, official_url, urgent)
    values (t, left(btrim(coalesce(p_funder, '')), 160), p_deadline, left(btrim(coalesce(p_deadline_note, '')), 160),
            left(btrim(coalesce(p_award, '')), 80), f, left(btrim(coalesce(p_eligibility, '')), 300),
            left(btrim(coalesce(p_requirements, '')), 800), u, coalesce(p_urgent, false))
    returning id into i;
  else
    update lm.catalog set title = t, funder = left(btrim(coalesce(p_funder, '')), 160), deadline = p_deadline,
      deadline_note = left(btrim(coalesce(p_deadline_note, '')), 160), award_note = left(btrim(coalesce(p_award, '')), 80),
      focus = f, eligibility = left(btrim(coalesce(p_eligibility, '')), 300), requirements = left(btrim(coalesce(p_requirements, '')), 800),
      official_url = u, urgent = coalesce(p_urgent, false)
    where id = p_id returning id into i;
    if i is null then raise exception 'no_such_catalog' using hint = 'That grant was not found.'; end if;
  end if;
  return i;
end $$;

-- ---- projects ----------------------------------------------------------------------------------------------------------------
create function lm.application_home(p_q text) returns jsonb
language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare q text := replace(replace(replace(left(btrim(coalesce(p_q, '')), 80), '%', ''), '_', ''), '\', '');
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  return jsonb_build_object(
    'projects', coalesce((
      select jsonb_agg(s.obj order by s.deadline nulls last, s.title)
      from (
        select a.deadline, a.title, jsonb_build_object(
          'id', a.id, 'title', a.title, 'status', a.status, 'scope', a.scope,
          'deadline', to_char(a.deadline, 'YYYY-MM-DD'), 'deadline_note', a.deadline_note,
          'funder', a.funder, 'award_note', a.award_note, 'focus', a.focus, 'eligibility', a.eligibility,
          'official_url', a.official_url, 'urgent', a.urgent, 'catalog_id', a.catalog_id,
          'saved_at', to_char(a.saved_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'updated_at', to_char(a.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'files', (select count(*)::int from lm.application_files f where f.application_id = a.id)
        ) as obj
        from lm.applications a
        where lm.application_visible(a.id)
          and (q = '' or a.title ilike '%' || q || '%' or a.funder ilike '%' || q || '%' or a.focus ilike '%' || q || '%'
               or a.status ilike '%' || q || '%' or a.deadline_note ilike '%' || q || '%')
      ) s
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(s.obj order by s.touched desc)
      from (
        select coalesce(a.saved_at, a.updated_at) as touched, jsonb_build_object(
          'id', a.id, 'title', a.title, 'status', a.status,
          'saved_at', to_char(a.saved_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'updated_at', to_char(a.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) as obj
        from lm.applications a
        where lm.application_visible(a.id)
        order by coalesce(a.saved_at, a.updated_at) desc
        limit 8
      ) s
    ), '[]'::jsonb)
  );
end $$;

create function lm.application_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare a lm.applications;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not lm.application_visible(p_id) then raise exception 'no_such_application' using hint = 'That project was not found.'; end if;
  select * into a from lm.applications where id = p_id;
  return jsonb_build_object(
    'id', a.id, 'title', a.title, 'status', a.status, 'scope', a.scope, 'catalog_id', a.catalog_id,
    'deadline', to_char(a.deadline, 'YYYY-MM-DD'), 'deadline_note', a.deadline_note, 'funder', a.funder,
    'award_note', a.award_note, 'focus', a.focus, 'eligibility', a.eligibility, 'requirements', a.requirements,
    'official_url', a.official_url, 'urgent', a.urgent, 'sections', a.sections,
    'saved_at', to_char(a.saved_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'updated_at', to_char(a.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'name', f.file_name, 'byte_size', f.byte_size, 'content_type', f.content_type,
        'created_at', to_char(f.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      ) order by f.created_at)
      from lm.application_files f where f.application_id = a.id
    ), '[]'::jsonb)
  );
end $$;

create function lm.application_create(p_catalog uuid, p_scope text, p_title text, p_sections jsonb) returns uuid
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare c lm.catalog; mid uuid; t text; i uuid;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if p_scope not in ('team', 'ministry') then raise exception 'scope_not_known' using hint = 'Choose the team list or your ministry.'; end if;
  if p_scope = 'team' then
    if not lm.is_steward() then raise exception 'steward_required' using hint = 'Only the Linked Ministries team can start a shared project.'; end if;
  else
    mid := lm.my_ministry();
    if mid is null then raise exception 'ministry_required' using hint = 'Add your ministry first. Then you can start a project.'; end if;
  end if;
  if p_catalog is not null then
    select * into c from lm.catalog where id = p_catalog;
    if c.id is null then raise exception 'no_such_catalog' using hint = 'That grant was not found.'; end if;
  end if;
  t := nullif(btrim(coalesce(p_title, '')), '');
  if t is null then t := c.title; end if;
  if t is null or length(t) < 2 then raise exception 'title_needed' using hint = 'Give the project a short name.'; end if;
  perform lm.sections_ok(p_sections);
  insert into lm.applications (
    scope, ministry_id, catalog_id, title, deadline, deadline_note, funder, award_note, focus, eligibility, requirements, official_url, urgent, sections, created_by
  ) values (
    p_scope, mid, c.id, left(t, 200), c.deadline, coalesce(c.deadline_note, ''), coalesce(c.funder, ''), coalesce(c.award_note, ''),
    coalesce(c.focus, ''), coalesce(c.eligibility, ''), coalesce(c.requirements, ''), c.official_url, coalesce(c.urgent, false), p_sections, auth.uid()
  ) returning id into i;
  return i;
end $$;

create function lm.application_save(p_id uuid, p_title text, p_sections jsonb) returns jsonb
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare a lm.applications; t text := nullif(btrim(coalesce(p_title, '')), '');
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not lm.application_visible(p_id) then raise exception 'no_such_application' using hint = 'That project was not found.'; end if;
  perform lm.sections_ok(p_sections);
  if t is not null and (length(t) < 2 or length(t) > 200) then raise exception 'title_needed' using hint = 'Give the project a short name.'; end if;
  update lm.applications set
    title = coalesce(t, title),
    sections = p_sections,
    saved_at = now(),
    status = case when status = 'queued' then 'drafting' else status end
  where id = p_id
  returning * into a;
  return jsonb_build_object(
    'ok', true, 'status', a.status,
    'saved_at', to_char(a.saved_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  );
end $$;

create function lm.application_status(p_id uuid, p_status text) returns text
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare s text := lower(btrim(coalesce(p_status, '')));
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not lm.application_visible(p_id) then raise exception 'no_such_application' using hint = 'That project was not found.'; end if;
  if s not in ('queued', 'drafting', 'needs_review', 'ready', 'submitted') then
    raise exception 'status_not_known' using hint = 'Choose a status from the list.';
  end if;
  update lm.applications set status = s where id = p_id;
  return s;
end $$;

create function lm.application_file_add(p_app uuid, p_name text, p_type text, p_size integer, p_storage text, p_key text, p_bytes bytea) returns uuid
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare n text := left(btrim(coalesce(p_name, '')), 180);
        ext text := lower(substring(btrim(coalesce(p_name, '')) from '\.([A-Za-z0-9]{1,8})$'));
        i uuid;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not lm.application_visible(p_app) then raise exception 'no_such_application' using hint = 'That project was not found.'; end if;
  if (select count(*) from lm.application_files where application_id = p_app) >= 40 then
    raise exception 'too_many_files' using hint = 'A project holds 40 files. Remove one first.';
  end if;
  n := regexp_replace(n, '[/\\:*?"<>|]', '', 'g');
  if length(n) < 1 then raise exception 'file_kind' using hint = 'Choose a document or a picture. That kind of file is not kept.'; end if;
  if ext is null or ext not in ('pdf','doc','docx','xls','xlsx','ppt','pptx','txt','csv','rtf','odt','ods','odp','png','jpg','jpeg','gif','webp','heic','tif','tiff','zip') then
    raise exception 'file_kind' using hint = 'Choose a document or a picture. That kind of file is not kept.';
  end if;
  if p_size is null or p_size < 1 then raise exception 'file_empty' using hint = 'That file is empty.'; end if;
  if p_size > 8388608 then raise exception 'file_too_big' using hint = 'That file is too big. Keep it under 8 MB.'; end if;
  if p_storage not in ('db', 'local', 's3') then raise exception 'not_valid'; end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,80}$' then raise exception 'not_valid'; end if;
  if p_storage = 'db' then
    if p_bytes is null or octet_length(p_bytes) <> p_size then raise exception 'file_too_big' using hint = 'That file is too big. Keep it under 8 MB.'; end if;
  elsif p_bytes is not null then
    raise exception 'not_valid';
  end if;
  insert into lm.application_files (application_id, file_name, content_type, byte_size, storage, storage_key, created_by)
  values (p_app, n, left(coalesce(nullif(btrim(p_type), ''), 'application/octet-stream'), 120), p_size, p_storage, p_key, auth.uid())
  returning id into i;
  if p_storage = 'db' then insert into lm.application_blobs (file_id, bytes) values (i, p_bytes); end if;
  return i;
end $$;

create function lm.application_file_remove(p_file uuid) returns jsonb
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare k text; st text;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select f.storage_key, f.storage into k, st
  from lm.application_files f
  where f.id = p_file and lm.application_visible(f.application_id);
  if k is null then raise exception 'no_such_application' using hint = 'That file was not found.'; end if;
  delete from lm.application_blobs where file_id = p_file;
  delete from lm.application_files where id = p_file;
  return jsonb_build_object('storage', st, 'key', case when st = 'db' then '' else k end);
end $$;

create function lm.application_file_get(p_file uuid) returns jsonb
language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare f lm.application_files; b bytea;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into f from lm.application_files x where x.id = p_file and lm.application_visible(x.application_id);
  if f.id is null then raise exception 'no_such_application' using hint = 'That file was not found.'; end if;
  if f.storage = 'db' then select bytes into b from lm.application_blobs where file_id = f.id; end if;
  return jsonb_build_object(
    'id', f.id, 'name', f.file_name, 'byte_size', f.byte_size, 'content_type', f.content_type,
    'storage', f.storage, 'storage_key', f.storage_key, 'bytes_b64', case when b is null then null else encode(b, 'base64') end
  );
end $$;

-- the eight grants, exactly as given. A blank funder, award, or rule means it was not given.
insert into lm.catalog (title, deadline, deadline_note, award_note, focus, eligibility, urgent, seeded) values
  ('Washington Nonprofits'' Youth Initiatives', '2026-12-01', 'Due Dec 1, 2026', '', 'youth', '', true, true),
  ('Community Projects Grant', '2026-12-15', 'Due Dec 15, 2026', 'up to $25,000', 'faith', 'open to faith-based organizations', false, true),
  ('Charis Fund', '2027-01-10', 'LOI due Jan 10, 2027', '', 'housing', '', false, true),
  ('Washington Technology-Access Grant for Kids'' Tech Lab', '2027-01-15', 'Due Jan 15, 2027', 'up to $45,000', 'tech', 'nonprofits', false, true),
  ('Ameriprise', '2027-01-15', 'Due Jan 15, 2027', '', 'housing', '', false, true),
  ('Hitchman', '2027-02-28', 'Due Feb 28, 2027', '', 'housing', '', false, true),
  ('First Federal', '2027-03-02', 'Due Mar 2, 2027', '', 'housing', '', false, true),
  ('Ninety Nine Girlfriends', '2027-03-21', 'LOI due Mar 21, 2027', '', 'housing', '', false, true);

-- the team's queue, one project per seeded grant, soonest due date first when it is read. Sections are the master template's seven parts.
insert into lm.applications (scope, catalog_id, title, status, deadline, deadline_note, funder, award_note, focus, eligibility, requirements, official_url, urgent, sections)
select 'team', c.id, c.title, 'queued', c.deadline, c.deadline_note, c.funder, c.award_note, c.focus, c.eligibility, c.requirements, c.official_url, c.urgent,
  jsonb_build_array(
    jsonb_build_object('key', 'summary', 'heading', 'Executive summary', 'body',
      btrim(concat_ws(' ',
        case when c.deadline_note <> '' then c.deadline_note || '.' end,
        case when c.urgent then 'Urgent priority.' end,
        case when c.award_note <> '' then c.award_note || '.' end,
        case when c.eligibility <> '' then c.eligibility || '.' end))),
    jsonb_build_object('key', 'overview', 'heading', 'Who we are and how we are run', 'body', ''),
    jsonb_build_object('key', 'need', 'heading', 'The need', 'body', ''),
    jsonb_build_object('key', 'program', 'heading', 'The work we would do', 'body',
      case c.focus
        when 'youth' then 'Track A, for youth. Mentors, skills, and a safe path for young people in Washington.'
        when 'faith' then 'Track B, for community projects. Local help with churches and neighbors.'
        when 'tech' then 'Track C, for the kids tech lab. Devices and classes so young people can learn online.'
        when 'housing' then 'Track D, for housing. Help with a stable home and recovery support.'
        else '' end),
    jsonb_build_object('key', 'outcomes', 'heading', 'Goals and how we will know', 'body', ''),
    jsonb_build_object('key', 'budget', 'heading', 'Budget and care of the money', 'body', ''),
    jsonb_build_object('key', 'checklist', 'heading', 'Checklist before we send', 'body', '')
  )
from lm.catalog c
where c.seeded;

-- Eden may draft a project's sections. The record stays the job, the outcome and the token counts. "mock" means no writing service was called.
create or replace function lm.eden_log(p_job text, p_outcome text, p_in_tokens integer, p_out_tokens integer) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if p_job not in ('ask_give', 'page_words', 'grant_letter', 'thank_you', 'freeform', 'grant_draft') then raise exception 'not_valid'; end if;
  if p_outcome not in ('drafted', 'crisis', 'not_set_up', 'refused', 'held_back', 'failed', 'too_many', 'unclear', 'mock') then raise exception 'not_valid'; end if;
  perform lm.log(lm.my_ministry(), 'eden.call', jsonb_build_object('job', p_job, 'outcome', p_outcome,
    'input_tokens', greatest(0, least(coalesce(p_in_tokens, 0), 2000000)), 'output_tokens', greatest(0, least(coalesce(p_out_tokens, 0), 2000000))));
end $$;

revoke all on function lm.sections_ok(jsonb) from public, anon, authenticated;
revoke all on function lm.application_visible(uuid) from public, anon, authenticated;
revoke all on function lm.catalog_list(text, text, text) from public, anon, authenticated;
revoke all on function lm.catalog_one(uuid) from public, anon, authenticated;
revoke all on function lm.catalog_save(uuid) from public, anon, authenticated;
revoke all on function lm.catalog_unsave(uuid) from public, anon, authenticated;
revoke all on function lm.catalog_write(uuid, text, text, date, text, text, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function lm.application_home(text) from public, anon, authenticated;
revoke all on function lm.application_get(uuid) from public, anon, authenticated;
revoke all on function lm.application_create(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function lm.application_save(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function lm.application_status(uuid, text) from public, anon, authenticated;
revoke all on function lm.application_file_add(uuid, text, text, integer, text, text, bytea) from public, anon, authenticated;
revoke all on function lm.application_file_remove(uuid) from public, anon, authenticated;
revoke all on function lm.application_file_get(uuid) from public, anon, authenticated;
revoke all on function lm.eden_log(text, text, integer, integer) from public, anon, authenticated;

grant execute on function lm.catalog_list(text, text, text), lm.catalog_one(uuid) to anon, authenticated;
grant execute on function lm.catalog_save(uuid), lm.catalog_unsave(uuid), lm.catalog_write(uuid, text, text, date, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function lm.application_home(text), lm.application_get(uuid), lm.application_create(uuid, text, text, jsonb),
  lm.application_save(uuid, text, jsonb), lm.application_status(uuid, text),
  lm.application_file_add(uuid, text, text, integer, text, text, bytea), lm.application_file_remove(uuid), lm.application_file_get(uuid) to authenticated;
grant execute on function lm.eden_log(text, text, integer, integer) to authenticated;

-- Down: drop table lm.application_blobs, lm.application_files, lm.applications, lm.catalog_saves, lm.catalog cascade;
-- drop the new functions; put lm.eden_log back to 0010's five jobs and eight outcomes.
