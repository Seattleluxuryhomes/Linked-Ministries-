-- 0015 — a catalog of outside grants a ministry may apply for, and a queue of applications.
--
-- This is not lm.grants (money the board gives out). These rows are calls a ministry may write for.
-- The public reads the catalog through lm.catalog_public and lm.catalog_one: the name, the day, an amount only when one
-- was given, the focus, and who may apply only when that was given. The queue, the drafts and the grant-queue role are not public.
-- lm.people.grant_admin is its own flag. It is set in SQL (lm.make_grant_admin) or by another person who already has it.
-- It is not the steward flag and not the treasurer flag. The last person who has it cannot be taken off.
-- Every change writes an events row. A draft's words stay on the queue row. The event holds the id and the field names.
-- Eden's record may now name the job grant_draft and the outcome sample (a draft made with no key, from the card only).
-- The eight rows are the list we were given, in soonest-deadline order. Nothing else about those funders is stored.
--
-- Down: drop table lm.queue_items, lm.opportunities; drop the new functions; put 0010's lm.eden_log and 0006's lm.account_erase back;
-- drop trigger grant_admin_guard on lm.people; drop function lm.grant_admin_guard(), lm.is_grant_admin(), lm.make_grant_admin(text), lm.grant_admin_set(text, boolean);
-- alter table lm.people drop column grant_admin.

-- ---- the grant-queue role ----------------------------------------------------------------------------------------------------
alter table lm.people add column grant_admin boolean not null default false;
grant select (grant_admin) on lm.people to authenticated;

create function lm.is_grant_admin() returns boolean
language sql stable security definer set search_path = lm, app, pg_temp
as $$ select coalesce((select grant_admin from lm.people where user_id = auth.uid()), false) $$;

create function lm.grant_admin_guard() returns trigger language plpgsql security definer set search_path = lm, app, pg_temp as $$
begin
  if (tg_op = 'UPDATE' and old.grant_admin) or (tg_op = 'DELETE' and old.grant_admin) then
    perform pg_advisory_xact_lock(hashtextextended('lm.grant_admins', 0));
  end if;
  if (tg_op = 'INSERT' and new.grant_admin) or (tg_op = 'UPDATE' and new.grant_admin is distinct from old.grant_admin) then
    if auth.uid() is not null and not lm.is_grant_admin() then
      raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.';
    end if;
  end if;
  if ((tg_op = 'UPDATE' and old.grant_admin and not new.grant_admin) or (tg_op = 'DELETE' and old.grant_admin))
     and not exists (select 1 from lm.people where grant_admin and user_id <> old.user_id) then
    raise exception 'last_grant_admin' using hint = 'Keep one person who can manage the grant queue. Add someone else first.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger grant_admin_guard before insert or update or delete on lm.people for each row execute function lm.grant_admin_guard();

-- by another person who already manages the queue. The person must have signed in once.
create function lm.grant_admin_set(p_email text, p_on boolean) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare v_user uuid;
begin
  if not lm.is_grant_admin() then raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.'; end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(coalesce(p_email, '')));
  if v_user is null then raise exception 'no_such_person' using hint = 'That person has not signed in yet. Ask them to sign in once, then try again.'; end if;
  insert into lm.people (user_id, full_name, grant_admin) select id, coalesce(nullif(btrim(full_name), ''), email), p_on from auth.users where id = v_user
  on conflict (user_id) do update set grant_admin = excluded.grant_admin;
  perform lm.log(null, case when p_on then 'grant_admin.made' else 'grant_admin.removed' end, jsonb_build_object('id', v_user));
end $$;

-- by the operator, in SQL, with nobody signed in. Usage: select lm.make_grant_admin('someone@example.org');
create function lm.make_grant_admin(p_email text) returns uuid
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare v_user uuid; v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'email_not_readable'; end if;
  insert into auth.users (email) values (v_email) on conflict (lower(email)) do nothing;
  select id into v_user from auth.users where lower(email) = v_email;
  insert into lm.people (user_id, full_name, grant_admin) values (v_user, coalesce((select nullif(btrim(full_name), '') from auth.users where id = v_user), v_email), true)
  on conflict (user_id) do update set grant_admin = true;
  perform lm.log(null, 'grant_admin.made', jsonb_build_object('id', v_user));
  return v_user;
end $$;

-- leaving the site clears the flag, and refuses when this person is the last one who has it
create or replace function lm.account_erase(p_user uuid) returns jsonb
language plpgsql security definer set search_path = lm, app, auth, pg_temp as $$
declare me lm.people; v_ministry uuid; v_left boolean := false;
begin
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'no_such_person'; end if;
  select * into me from lm.people where user_id = p_user;
  v_ministry := me.ministry_id;
  if me.user_id is not null then
    if me.steward and not exists (select 1 from lm.people where steward and user_id <> p_user) then
      raise exception 'last_steward' using hint = 'Linked Ministries always keeps one steward. Make someone else a steward first.';
    end if;
    if me.grant_admin and not exists (select 1 from lm.people where grant_admin and user_id <> p_user) then
      raise exception 'last_grant_admin' using hint = 'Keep one person who can manage the grant queue. Add someone else first.';
    end if;
    if v_ministry is not null then
      if exists (select 1 from lm.people where ministry_id = v_ministry and user_id <> p_user) then
        if me.role = 'lead' and not exists (select 1 from lm.people where ministry_id = v_ministry and role = 'lead' and user_id <> p_user) then
          raise exception 'last_lead' using hint = 'You are the only lead. Make someone else a lead first. Then you can delete your account.';
        end if;
      else
        v_left := true;
        update lm.posts set status = 'closed', closed_reason = 'no_longer_needed', closed_at = now(), closed_by = p_user where ministry_id = v_ministry and status <> 'closed';
        update lm.invites set withdrawn_at = now() where ministry_id = v_ministry and accepted_at is null and withdrawn_at is null;
        perform set_config('lm.erasing', 'on', true);
        update lm.answers set words = '[removed]', phone = null, reply_email = 'removed'
         where from_ministry_id = v_ministry or post_id in (select id from lm.posts where ministry_id = v_ministry);
        perform set_config('lm.erasing', 'off', true);
        update lm.ministries set status = 'left', about = 'This ministry left the network.', website = null, contact_name = 'Removed',
               contact_email = 'removed@removed.invalid', review_note = null where id = v_ministry;
      end if;
      update lm.people set ministry_id = null, role = null where user_id = p_user;
    end if;
    update lm.people set full_name = 'A person who left', steward = false, grant_admin = false where user_id = p_user;
  end if;
  perform set_config('lm.erasing', 'on', true);
  update lm.answers set words = '[removed]', phone = null, reply_email = 'removed' where from_user_id = p_user and words <> '[removed]';
  perform set_config('lm.erasing', 'off', true);
  delete from app.sessions where user_id = p_user;
  delete from app.login_codes where user_id = p_user;
  update auth.users set email = 'deleted-' || replace(p_user::text, '-', '') || '@removed.invalid', full_name = null where id = p_user;
  update lm.events set actor_label = 'A person who left', actor_id = null where actor_id = p_user;
  insert into lm.events (ministry_id, actor_id, actor_label, kind, payload) values (v_ministry, null, 'A person who left', 'account.erased', jsonb_build_object('id', p_user, 'ministry_left', v_left));
  return jsonb_build_object('ministry_left', v_left);
end $$;

-- ---- the catalog ----------------------------------------------------------------------------------------------------------------
create table lm.opportunities (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name             text not null check (char_length(btrim(name)) between 3 and 160 and name !~ '[[:cntrl:]]'),
  funder           text not null check (char_length(btrim(funder)) between 3 and 160 and funder !~ '[[:cntrl:]]'),
  deadline         date not null,
  deadline_kind    text not null check (deadline_kind in ('due', 'loi')),
  max_award_cents  bigint check (max_award_cents is null or (max_award_cents > 0 and max_award_cents <= 1000000000)),
  focus            text not null check (focus in ('youth', 'tech', 'faith', 'housing')),
  eligibility      text not null default '' check (char_length(eligibility) <= 300 and eligibility !~ '[[:cntrl:]]'),
  urgent           boolean not null default false,
  position         integer not null check (position > 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index opportunities_by_deadline on lm.opportunities (deadline, position);
create trigger touch before update on lm.opportunities for each row execute function lm.touch();
create trigger audit after insert or update or delete on lm.opportunities for each row execute function lm.audit();

-- ---- the queue ------------------------------------------------------------------------------------------------------------------
create table lm.queue_items (
  id               uuid primary key default gen_random_uuid(),
  opportunity_id   uuid not null references lm.opportunities (id),
  status           text not null default 'queued' check (status in ('queued', 'drafting', 'needs_review', 'ready', 'submitted')),
  position         integer not null check (position > 0),
  sections         jsonb not null default '{}'::jsonb,
  sample           boolean not null default false,
  note             text not null default '' check (char_length(note) <= 1500),
  opened_by        uuid,
  opened_by_name   text not null check (char_length(btrim(opened_by_name)) > 0),
  updated_by       uuid,
  submitted_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index queue_items_by_position on lm.queue_items (position, opportunity_id);
create trigger touch before update on lm.queue_items for each row execute function lm.touch();
create trigger audit after insert or update or delete on lm.queue_items for each row execute function lm.audit();

alter table lm.opportunities enable row level security;   -- no policy and no grant: only the functions below reach them
alter table lm.queue_items enable row level security;

-- the words a person can search, built only from the card we stored (no extra fact about a funder)
create function lm.opportunity_hay(o lm.opportunities) returns text
language sql immutable as $$
  select lower(o.name || ' ' || o.funder || ' ' || o.eligibility || ' ' || o.focus || ' ' ||
    case o.focus
      when 'housing' then 'housing homelessness'
      when 'tech' then 'tech kids lab'
      when 'faith' then 'faith community'
      when 'youth' then 'youth'
      else ''
    end)
$$;

create function lm.catalog_public(p_q text, p_focus text, p_kind text, p_urgent boolean, p_by date) returns jsonb
language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare v_q text := left(btrim(coalesce(p_q, '')), 120);
  v_focus text := case when p_focus in ('youth', 'tech', 'faith', 'housing') then p_focus else '' end;
  v_kind text := case when p_kind in ('due', 'loi') then p_kind else '' end;
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id, 'slug', o.slug, 'name', o.name, 'funder', o.funder,
      'deadline', to_char(o.deadline, 'YYYY-MM-DD'), 'deadline_kind', o.deadline_kind,
      'max_award_cents', o.max_award_cents, 'focus', o.focus, 'eligibility', o.eligibility, 'urgent', o.urgent)
      order by o.deadline, o.position, o.name)
    from lm.opportunities o
    where (v_q = '' or lm.opportunity_hay(o) like '%' || replace(replace(replace(lower(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\')
      and (v_focus = '' or o.focus = v_focus)
      and (v_kind = '' or o.deadline_kind = v_kind)
      and (p_urgent is not true or o.urgent)
      and (p_by is null or o.deadline <= p_by)
  ), '[]'::jsonb);
end $$;

create function lm.catalog_one(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
declare o lm.opportunities;
begin
  select * into o from lm.opportunities where id = p_id;
  if o.id is null then raise exception 'no_such_opportunity' using hint = 'That grant was not found.'; end if;
  return jsonb_build_object(
    'id', o.id, 'slug', o.slug, 'name', o.name, 'funder', o.funder,
    'deadline', to_char(o.deadline, 'YYYY-MM-DD'), 'deadline_kind', o.deadline_kind,
    'max_award_cents', o.max_award_cents, 'focus', o.focus, 'eligibility', o.eligibility, 'urgent', o.urgent);
end $$;

create function lm.slug_for(p_name text) returns text
language plpgsql stable as $$
declare s text := trim(both '-' from regexp_replace(lower(btrim(coalesce(p_name, ''))), '[^a-z0-9]+', '-', 'g'));
begin
  if s = '' then s := 'grant'; end if;
  return left(s, 80);
end $$;

create function lm.opportunity_save(p_id uuid, p_name text, p_funder text, p_deadline date, p_kind text, p_cents bigint, p_focus text, p_eligibility text, p_urgent boolean) returns uuid
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare v_id uuid := p_id; v_name text := btrim(coalesce(p_name, '')); v_funder text := btrim(coalesce(p_funder, ''));
  v_elig text := btrim(coalesce(p_eligibility, '')); v_slug text; n int;
begin
  if not lm.is_grant_admin() then raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.'; end if;
  if p_kind not in ('due', 'loi') then raise exception 'not_valid' using hint = 'Choose a due date or a letter of intent.'; end if;
  if p_focus not in ('youth', 'tech', 'faith', 'housing') then raise exception 'not_valid' using hint = 'Choose a focus.'; end if;
  if p_deadline is null then raise exception 'not_valid' using hint = 'Type the due date.'; end if;
  if v_funder = '' then v_funder := v_name; end if;
  if v_id is null then
    v_slug := lm.slug_for(v_name); n := 2;
    while exists (select 1 from lm.opportunities where slug = v_slug) loop
      v_slug := left(lm.slug_for(v_name), 70) || '-' || n; n := n + 1;
    end loop;
    insert into lm.opportunities (slug, name, funder, deadline, deadline_kind, max_award_cents, focus, eligibility, urgent, position)
    values (v_slug, v_name, v_funder, p_deadline, p_kind, p_cents, p_focus, v_elig, coalesce(p_urgent, false),
            coalesce((select max(position) + 1 from lm.opportunities), 1))
    returning id into v_id;
  else
    update lm.opportunities set name = v_name, funder = v_funder, deadline = p_deadline, deadline_kind = p_kind,
      max_award_cents = p_cents, focus = p_focus, eligibility = v_elig, urgent = coalesce(p_urgent, false)
    where id = v_id;
    if not found then raise exception 'no_such_opportunity' using hint = 'That grant was not found.'; end if;
  end if;
  perform lm.log(null, 'opportunity.saved', jsonb_build_object('id', v_id));
  return v_id;
end $$;

create function lm.queue_row(q lm.queue_items, o lm.opportunities) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', q.id, 'opportunity_id', q.opportunity_id, 'status', q.status, 'position', q.position,
    'sections', q.sections, 'sample', q.sample, 'note', q.note, 'opened_by_name', q.opened_by_name,
    'submitted_at', q.submitted_at,
    'name', o.name, 'funder', o.funder, 'deadline', to_char(o.deadline, 'YYYY-MM-DD'), 'deadline_kind', o.deadline_kind,
    'max_award_cents', o.max_award_cents, 'focus', o.focus, 'eligibility', o.eligibility, 'urgent', o.urgent)
$$;

create function lm.queue_list() returns jsonb
language plpgsql stable security definer set search_path = lm, app, pg_temp as $$
begin
  if not lm.is_grant_admin() then raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.'; end if;
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(lm.queue_row(q, o) order by q.position, o.deadline, o.name)
    from lm.queue_items q join lm.opportunities o on o.id = q.opportunity_id
  ), '[]'::jsonb));
end $$;

create function lm.queue_add(p_opportunity uuid) returns uuid
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare v_id uuid;
begin
  if not lm.is_grant_admin() then raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.'; end if;
  if not exists (select 1 from lm.opportunities where id = p_opportunity) then raise exception 'no_such_opportunity' using hint = 'That grant was not found.'; end if;
  if exists (select 1 from lm.queue_items where opportunity_id = p_opportunity and status <> 'submitted') then
    raise exception 'already_queued' using hint = 'That grant is already in the queue.';
  end if;
  insert into lm.queue_items (opportunity_id, status, position, opened_by, opened_by_name)
  values (p_opportunity, 'queued', coalesce((select max(position) + 1 from lm.queue_items), 1), auth.uid(), lm.actor_label())
  returning id into v_id;
  perform lm.log(null, 'queue.added', jsonb_build_object('id', v_id, 'opportunity', p_opportunity));
  return v_id;
end $$;

create function lm.queue_move(p_id uuid, p_dir integer) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare cur lm.queue_items; nxt lm.queue_items;
begin
  if not lm.is_grant_admin() then raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.'; end if;
  if p_dir not in (-1, 1) then raise exception 'not_valid' using hint = 'Move it up or down.'; end if;
  select * into cur from lm.queue_items where id = p_id;
  if cur.id is null then raise exception 'no_such_application' using hint = 'That application was not found.'; end if;
  select * into nxt from lm.queue_items
   where case when p_dir < 0 then position < cur.position else position > cur.position end
   order by case when p_dir < 0 then position end desc, case when p_dir > 0 then position end asc
   limit 1;
  if nxt.id is null then return; end if;
  update lm.queue_items set position = case id when cur.id then nxt.position else cur.position end, updated_by = auth.uid()
   where id in (cur.id, nxt.id);
  perform lm.log(null, 'queue.moved', jsonb_build_object('id', p_id));
end $$;

create function lm.queue_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare cur lm.queue_items;
begin
  if not lm.is_grant_admin() then raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.'; end if;
  select * into cur from lm.queue_items where id = p_id;
  if cur.id is null then raise exception 'no_such_application' using hint = 'That application was not found.'; end if;
  if cur.status = p_status then return; end if;
  if not (
    (cur.status = 'queued' and p_status = 'drafting') or
    (cur.status = 'drafting' and p_status in ('needs_review', 'queued', 'ready')) or
    (cur.status = 'needs_review' and p_status in ('drafting', 'ready', 'queued')) or
    (cur.status = 'ready' and p_status in ('drafting', 'submitted', 'needs_review')) or
    (cur.status = 'submitted' and p_status = 'ready')
  ) then
    raise exception 'status_change_not_allowed' using hint = 'That change is not allowed for this application.';
  end if;
  update lm.queue_items set status = p_status, updated_by = auth.uid(),
    submitted_at = case
      when p_status = 'submitted' then now()
      when cur.status = 'submitted' and p_status = 'ready' then null
      else submitted_at end
   where id = p_id;
  perform lm.log(null, 'queue.status', jsonb_build_object('id', p_id, 'status', p_status));
end $$;

create function lm.clean_sections(p_sections jsonb) returns jsonb
language plpgsql stable as $$
declare v jsonb := '{}'::jsonb; k text;
begin
  if p_sections is null or jsonb_typeof(p_sections) <> 'object' then
    raise exception 'not_valid' using hint = 'The draft needs the four parts.';
  end if;
  if exists (select 1 from jsonb_object_keys(p_sections) as t(k) where t.k not in ('summary', 'need', 'plan', 'close')) then
    raise exception 'not_valid' using hint = 'The draft has a part this page does not keep.';
  end if;
  foreach k in array ARRAY['summary', 'need', 'plan', 'close']::text[] loop
    if p_sections ? k then
      v := v || jsonb_build_object(k, left(regexp_replace(regexp_replace(btrim(coalesce(p_sections ->> k, '')), E'[\n\r\t]', ' ', 'g'), '[[:cntrl:]]', '', 'g'), 2000));
    end if;
  end loop;
  return v;
end $$;

create function lm.queue_sections(p_id uuid, p_sections jsonb) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare cur lm.queue_items;
begin
  if not lm.is_grant_admin() then raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.'; end if;
  select * into cur from lm.queue_items where id = p_id;
  if cur.id is null then raise exception 'no_such_application' using hint = 'That application was not found.'; end if;
  if cur.status = 'submitted' then raise exception 'status_change_not_allowed' using hint = 'That one is marked submitted. Move it back to ready if you need to change the words.'; end if;
  update lm.queue_items set sections = lm.clean_sections(p_sections), updated_by = auth.uid() where id = p_id;
  perform lm.log(null, 'queue.edited', jsonb_build_object('id', p_id, 'fields', jsonb_build_array('sections')));
end $$;

-- the draft words land here, and only here. The event names the id and whether it was a sample. Never the words.
create function lm.queue_save_draft(p_id uuid, p_sections jsonb, p_sample boolean, p_note text) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
declare cur lm.queue_items; v jsonb := lm.clean_sections(p_sections);
begin
  if not lm.is_grant_admin() then raise exception 'grant_admin_required' using hint = 'Only a person who manages the grant queue can do that.'; end if;
  select * into cur from lm.queue_items where id = p_id for update;
  if cur.id is null then raise exception 'no_such_application' using hint = 'That application was not found.'; end if;
  if cur.status <> 'drafting' then raise exception 'status_change_not_allowed' using hint = 'That change is not allowed for this application.'; end if;
  if not (v ? 'summary' and length(btrim(v ->> 'summary')) > 0) then raise exception 'not_valid' using hint = 'The draft had nothing in it.'; end if;
  update lm.queue_items set sections = v, sample = coalesce(p_sample, false), status = 'needs_review',
    note = case when btrim(coalesce(p_note, '')) = '' then cur.note else left(btrim(p_note), 1500) end,
    updated_by = auth.uid()
   where id = p_id;
  perform lm.log(null, 'queue.drafted', jsonb_build_object('id', p_id, 'sample', coalesce(p_sample, false)));
end $$;

-- Eden may record this job, and a sample (no key: the draft is built from the card and says so)
create or replace function lm.eden_log(p_job text, p_outcome text, p_in_tokens integer, p_out_tokens integer) returns void
language plpgsql security definer set search_path = lm, app, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if p_job not in ('ask_give', 'page_words', 'grant_letter', 'thank_you', 'freeform', 'grant_draft') then raise exception 'not_valid'; end if;
  if p_outcome not in ('drafted', 'crisis', 'not_set_up', 'refused', 'held_back', 'failed', 'too_many', 'unclear', 'sample') then raise exception 'not_valid'; end if;
  perform lm.log(lm.my_ministry(), 'eden.call', jsonb_build_object('job', p_job, 'outcome', p_outcome,
    'input_tokens', greatest(0, least(coalesce(p_in_tokens, 0), 2000000)), 'output_tokens', greatest(0, least(coalesce(p_out_tokens, 0), 2000000))));
end $$;

-- the eight grants, soonest deadline first. Amounts and who-may-apply only where the list named them.
insert into lm.opportunities (slug, name, funder, deadline, deadline_kind, max_award_cents, focus, eligibility, urgent, position) values
  ('youth-initiatives', $n$Washington Nonprofits' Youth Initiatives$n$, $n$Washington Nonprofits' Youth Initiatives$n$, date '2026-12-01', 'due', null, 'youth', '', true, 1),
  ('community-projects', 'Community Projects Grant', 'Community Projects Grant', date '2026-12-15', 'due', 2500000, 'faith', 'Open to faith-based organizations', false, 2),
  ('charis-fund', 'Charis Fund', 'Charis Fund', date '2027-01-10', 'loi', null, 'housing', '', false, 3),
  ('kids-tech-lab', $n$Washington Technology-Access Grant for Kids' Tech Lab$n$, $n$Washington Technology-Access Grant for Kids' Tech Lab$n$, date '2027-01-15', 'due', 4500000, 'tech', 'Nonprofits', false, 4),
  ('ameriprise', 'Ameriprise', 'Ameriprise', date '2027-01-15', 'due', null, 'housing', '', false, 5),
  ('hitchman', 'Hitchman', 'Hitchman', date '2027-02-28', 'due', null, 'housing', '', false, 6),
  ('first-federal', 'First Federal', 'First Federal', date '2027-03-02', 'due', null, 'housing', '', false, 7),
  ('ninety-nine-girlfriends', 'Ninety Nine Girlfriends', 'Ninety Nine Girlfriends', date '2027-03-21', 'loi', null, 'housing', '', false, 8);

insert into lm.queue_items (opportunity_id, status, position, opened_by_name)
select id, 'queued', position, 'Linked Ministries' from lm.opportunities;

revoke all on function lm.is_grant_admin(), lm.grant_admin_guard(), lm.grant_admin_set(text, boolean), lm.make_grant_admin(text),
  lm.opportunity_hay(lm.opportunities), lm.catalog_public(text, text, text, boolean, date), lm.catalog_one(uuid), lm.slug_for(text),
  lm.opportunity_save(uuid, text, text, date, text, bigint, text, text, boolean), lm.queue_row(lm.queue_items, lm.opportunities),
  lm.queue_list(), lm.queue_add(uuid), lm.queue_move(uuid, integer), lm.queue_status(uuid, text), lm.clean_sections(jsonb),
  lm.queue_sections(uuid, jsonb), lm.queue_save_draft(uuid, jsonb, boolean, text), lm.eden_log(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function lm.is_grant_admin(), lm.grant_admin_set(text, boolean),
  lm.opportunity_save(uuid, text, text, date, text, bigint, text, text, boolean),
  lm.queue_list(), lm.queue_add(uuid), lm.queue_move(uuid, integer), lm.queue_status(uuid, text),
  lm.queue_sections(uuid, jsonb), lm.queue_save_draft(uuid, jsonb, boolean, text),
  lm.eden_log(text, text, integer, integer)
  to authenticated;
grant execute on function lm.catalog_public(text, text, text, boolean, date), lm.catalog_one(uuid) to anon, authenticated;
