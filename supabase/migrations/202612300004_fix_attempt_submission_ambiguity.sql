-- Resolve ambiguous attempt/student columns in policies and the submission RPC.
-- Safe to re-run: policies are replaced and the function is replaced in place.

drop policy if exists "Students and examiners read permitted attempts" on public.exam_attempts;
create policy "Students and examiners read permitted attempts"
  on public.exam_attempts for select to authenticated
  using (
    public.exam_attempts.student_id = (select auth.uid())
    or exists (
      select 1
      from public.exams as visible_exam
      where visible_exam.id = public.exam_attempts.exam_id
        and (
          visible_exam.owner_id = (select auth.uid())
          or exists (
            select 1 from public.profiles as admin_profile
            where admin_profile.id = (select auth.uid()) and admin_profile.role = 'admin'
          )
        )
    )
  );

drop policy if exists "Students and examiners read permitted answers" on public.exam_attempt_answers;
create policy "Students and examiners read permitted answers"
  on public.exam_attempt_answers for select to authenticated
  using (
    exists (
      select 1
      from public.exam_attempts as permitted_attempt
      join public.exam_questions as permitted_question
        on permitted_question.id = public.exam_attempt_answers.question_id
      join public.exams as permitted_exam
        on permitted_exam.id = permitted_attempt.exam_id
       and permitted_exam.id = permitted_question.exam_id
      where permitted_attempt.id = public.exam_attempt_answers.attempt_id
        and (
          permitted_attempt.student_id = (select auth.uid())
          or permitted_exam.owner_id = (select auth.uid())
          or exists (
            select 1 from public.profiles as admin_profile
            where admin_profile.id = (select auth.uid()) and admin_profile.role = 'admin'
          )
        )
    )
  );

create or replace function public.submit_exam(p_exam_id uuid, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_attempt_id uuid;
  v_score integer := 0;
  v_question_count integer := 0;
  v_selected_option text;
  v_is_correct boolean;
  v_item record;
begin
  if v_user_id is null then
    raise exception 'Sign in before submitting.';
  end if;

  if not exists (
    select 1 from public.profiles as student_profile
    where student_profile.id = v_user_id and student_profile.role = 'student'
  ) then
    raise exception 'Only student accounts can submit an exam.';
  end if;

  if not exists (
    select 1 from public.exams as available_exam
    where available_exam.id = p_exam_id and available_exam.status = 'published'
  ) then
    raise exception 'This exam is not available.';
  end if;

  if exists (
    select 1 from public.exam_attempts as prior_attempt
    where prior_attempt.exam_id = p_exam_id and prior_attempt.student_id = v_user_id
  ) then
    raise exception 'You have already submitted this exam.';
  end if;

  select count(*)::integer into v_question_count
  from public.exam_questions as exam_question
  where exam_question.exam_id = p_exam_id;

  if v_question_count = 0 then
    raise exception 'This exam has no questions.';
  end if;

  insert into public.exam_attempts as new_attempt
    (exam_id, student_id, student_email, total_questions)
  values (
    p_exam_id,
    v_user_id,
    coalesce((select auth.jwt() ->> 'email'), ''),
    v_question_count
  )
  returning new_attempt.id into v_attempt_id;

  for v_item in
    select exam_question.id as question_id, answer_key.correct_option
    from public.exam_questions as exam_question
    join public.exam_answer_keys as answer_key
      on answer_key.question_id = exam_question.id
    where exam_question.exam_id = p_exam_id
  loop
    v_selected_option := p_answers ->> v_item.question_id::text;
    v_is_correct := v_selected_option is not null
      and v_selected_option = v_item.correct_option;

    if v_is_correct then
      v_score := v_score + 1;
    end if;

    insert into public.exam_attempt_answers as new_answer
      (attempt_id, question_id, selected_option, is_correct)
    values (v_attempt_id, v_item.question_id, v_selected_option, v_is_correct);
  end loop;

  update public.exam_attempts as submitted_attempt
  set score = v_score
  where submitted_attempt.id = v_attempt_id;

  return jsonb_build_object(
    'id', v_attempt_id,
    'score', v_score,
    'total_questions', v_question_count
  );
end;
$$;

revoke all on function public.submit_exam(uuid, jsonb) from public;
grant execute on function public.submit_exam(uuid, jsonb) to authenticated;
