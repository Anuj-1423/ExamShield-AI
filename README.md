# Examflow prototype

Next.js prototype with Supabase email/password authentication, a role-based workspace, and a student assessment demo.

## Supabase setup

The supplied project URL and publishable key are in local `.env.local` (ignored by Git). Add the same variables in Vercel project settings:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

No secret/service-role key is used in browser code.

Run the SQL files in `supabase/migrations` in order in the Supabase SQL Editor. The first creates the profile roles and row-level security. The second allows public registration for any of the three prototype roles and backfills existing Auth users as Students if they do not yet have a profile. The third creates shared exams, questions, private answer keys, scored submissions, and answer-review access.

### Registration and role assignment

- Anyone can register as Student, Examiner, or Admin. Sign-in loads the profile role and opens that workspace.
- This open role selection is intended for the prototype. For a public production deployment, restrict Admin and Examiner registration before launch.
- Profiles are readable by their own authenticated user only.

### Exams, question authoring, and results

- Examiners can open a draft, write questions and four options, choose the correct option, save, and publish.
- AI question generation uses NVIDIA's hosted NIM chat completions API from a server route. Add `NVIDIA_API_KEY` to `.env.local` and to the Vercel project's server environment. Do not prefix it with `NEXT_PUBLIC_`. `NVIDIA_QUESTION_MODEL` is optional and defaults to `nvidia/nemotron-3.5-lightning-30b-a3b`.
- Students can select published exams, submit answers, and receive an automatically calculated score. Examiners can open Results to see candidate scores and review each selected and correct answer.
- Student access does not include answer keys. The submission score is calculated in a Supabase function.

## Run locally

```bash
npm run dev
```

Open `http://localhost:3000`. The left side of the sign-in/registration screen uses `public/exam-auth-hero.png`. After authentication, the profile role opens the matching workspace. Exams and attempts are stored in Supabase.
