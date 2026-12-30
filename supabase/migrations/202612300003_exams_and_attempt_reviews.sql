create table public.exams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text not null default '',
  duration_minutes integer not null default 30 check (duration_minutes between 1 and 300),
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.exam_questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams (id) on delete cascade,
  position integer not null check (position > 0),
  subject text not null default '',
  prompt text not null,
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6),
  unique (exam_id, position)
);

create table public.exam_answer_keys (
  question_id uuid primary key references public.exam_questions (id) on delete cascade,
  correct_option text not null,
  explanation text not null default ''
);

create table public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams (id) on delete cascade,
  student_id uuid not null references auth.users (id) on delete cascade,
  student_email text not null,
  score integer not null default 0,
  total_questions integer not null check (total_questions > 0),
  submitted_at timestamptz not null default now(),
  unique (exam_id, student_id)
);

create table public.exam_attempt_answers (
  attempt_id uuid not null references public.exam_attempts (id) on delete cascade,
  question_id uuid not null references public.exam_questions (id) on delete cascade,
  selected_option text,
  is_correct boolean not null,
  primary key (attempt_id, question_id)
);

create index exam_questions_exam_position_idx on public.exam_questions (exam_id, position);
create index exam_attempts_exam_submitted_idx on public.exam_attempts (exam_id, submitted_at desc);

alter table public.exams enable row level security;
alter table public.exam_questions enable row level security;
alter table public.exam_answer_keys enable row level security;
alter table public.exam_attempts enable row level security;
alter table public.exam_attempt_answers enable row level security;

grant select, insert, update, delete on public.exams to authenticated;
grant select, insert, update, delete on public.exam_questions to authenticated;
grant select, insert, update, delete on public.exam_answer_keys to authenticated;
grant select on public.exam_attempts to authenticated;
grant select on public.exam_attempt_answers to authenticated;

create policy "Users read published exams or their own"
  on public.exams for select to authenticated
  using (status = 'published' or owner_id = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
  ));
create policy "Examiner creates own exams"
  on public.exams for insert to authenticated
  with check (owner_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role in ('admin', 'examiner')
  ));
create policy "Examiner updates own exams"
  on public.exams for update to authenticated
  using (owner_id = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
  ))
  with check (owner_id = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
  ));
create policy "Examiner deletes own exams"
  on public.exams for delete to authenticated
  using (owner_id = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
  ));

create policy "Users read questions for visible exams"
  on public.exam_questions for select to authenticated
  using (exists (
    select 1 from public.exams e where e.id = exam_id and
      (e.status = 'published' or e.owner_id = (select auth.uid()) or exists (
        select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
      ))
  ));
create policy "Examiner edits questions for own exams"
  on public.exam_questions for all to authenticated
  using (exists (
    select 1 from public.exams e where e.id = exam_id and
      (e.owner_id = (select auth.uid()) or exists (
        select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
      ))
  ))
  with check (exists (
    select 1 from public.exams e where e.id = exam_id and
      (e.owner_id = (select auth.uid()) or exists (
        select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
      ))
  ));

create policy "Examiner reads answer keys for own exams"
  on public.exam_answer_keys for select to authenticated
  using (exists (
    select 1 from public.exam_questions q join public.exams e on e.id = q.exam_id
    where q.id = question_id and (e.owner_id = (select auth.uid()) or exists (
      select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
    ))
  ));
create policy "Examiner edits answer keys for own exams"
  on public.exam_answer_keys for all to authenticated
  using (exists (
    select 1 from public.exam_questions q join public.exams e on e.id = q.exam_id
    where q.id = question_id and (e.owner_id = (select auth.uid()) or exists (
      select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
    ))
  ))
  with check (exists (
    select 1 from public.exam_questions q join public.exams e on e.id = q.exam_id
    where q.id = question_id and (e.owner_id = (select auth.uid()) or exists (
      select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
    ))
  ));

create policy "Students and examiners read permitted attempts"
  on public.exam_attempts for select to authenticated
  using (student_id = (select auth.uid()) or exists (
    select 1 from public.exams e where e.id = exam_id and (e.owner_id = (select auth.uid()) or exists (
      select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
    ))
  ));
create policy "Students and examiners read permitted answers"
  on public.exam_attempt_answers for select to authenticated
  using (exists (
    select 1 from public.exam_attempts a join public.exam_questions q on q.id = question_id
    join public.exams e on e.id = a.exam_id
    where a.id = attempt_id and q.exam_id = e.id and
      (a.student_id = (select auth.uid()) or e.owner_id = (select auth.uid()) or exists (
        select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
      ))
  ));

create or replace function public.submit_exam(p_exam_id uuid, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student_id uuid := auth.uid();
  exam_row public.exams%rowtype;
  question_row record;
  attempt_id uuid;
  v_score integer := 0;
  total integer := 0;
  selected text;
  correct boolean;
begin
  if v_student_id is null then raise exception 'Sign in before submitting.'; end if;
  if not exists (select 1 from public.profiles p where p.id = v_student_id and p.role = 'student') then
    raise exception 'Only student accounts can submit an exam.';
  end if;
  select * into exam_row from public.exams where id = p_exam_id and status = 'published';
  if not found then raise exception 'This exam is not available.'; end if;
  if exists (select 1 from public.exam_attempts a where a.exam_id = p_exam_id and a.student_id = v_student_id) then
    raise exception 'You have already submitted this exam.';
  end if;
  select count(*) into total from public.exam_questions q where q.exam_id = p_exam_id;
  if total = 0 then raise exception 'This exam has no questions.'; end if;
  insert into public.exam_attempts (exam_id, student_id, student_email, total_questions)
  values (p_exam_id, v_student_id, coalesce(auth.jwt() ->> 'email', ''), total)
  returning id into attempt_id;
  for question_row in
    select q.id, k.correct_option from public.exam_questions q
    join public.exam_answer_keys k on k.question_id = q.id where q.exam_id = p_exam_id
  loop
    selected := p_answers ->> question_row.id::text;
    correct := selected is not null and selected = question_row.correct_option;
    if correct then v_score := v_score + 1; end if;
    insert into public.exam_attempt_answers (attempt_id, question_id, selected_option, is_correct)
    values (attempt_id, question_row.id, selected, correct);
  end loop;
  update public.exam_attempts set score = v_score where id = attempt_id;
  return jsonb_build_object('id', attempt_id, 'score', v_score, 'total_questions', total);
end;
$$;

revoke all on function public.submit_exam(uuid, jsonb) from public;
grant execute on function public.submit_exam(uuid, jsonb) to authenticated;
