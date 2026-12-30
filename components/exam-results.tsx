'use client';

import { useEffect, useState } from 'react';

type Attempt = { id: string; exam_id: string; student_email: string; score: number; total_questions: number; submitted_at: string };
type Exam = { id: string; title: string };
type ReviewRow = { id: string; subject: string; prompt: string; options: string[]; selected_option: string | null; correct_option: string; is_correct: boolean; explanation: string };

export default function ExamResults({ accessToken }: { accessToken: string }) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, '');
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [review, setReview] = useState<ReviewRow[]>([]);
  const [selected, setSelected] = useState<Attempt | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const headers = { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${accessToken}` };

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [attemptResponse, examResponse] = await Promise.all([
        fetch(`${base}/rest/v1/exam_attempts?select=id,exam_id,student_email,score,total_questions,submitted_at&order=submitted_at.desc`, { headers, cache: 'no-store' }),
        fetch(`${base}/rest/v1/exams?select=id,title&order=created_at.desc`, { headers, cache: 'no-store' }),
      ]);
      const [attemptRows, examRows] = await Promise.all([attemptResponse.json(), examResponse.json()]);
      if (!attemptResponse.ok || !examResponse.ok) throw new Error(attemptRows.message || examRows.message || 'Could not load results. Run the latest Supabase migration.');
      setAttempts(attemptRows); setExams(examRows);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load results.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [accessToken]);

  const openReview = async (attempt: Attempt) => {
    setSelected(attempt); setReview([]); setError('');
    try {
      const [answerResponse, questionResponse] = await Promise.all([
        fetch(`${base}/rest/v1/exam_attempt_answers?select=question_id,selected_option,is_correct&attempt_id=eq.${attempt.id}`, { headers, cache: 'no-store' }),
        fetch(`${base}/rest/v1/exam_questions?select=id,subject,prompt,options,position&exam_id=eq.${attempt.exam_id}&order=position.asc`, { headers, cache: 'no-store' }),
      ]);
      const [answerRows, questionRows] = await Promise.all([answerResponse.json(), questionResponse.json()]);
      if (!answerResponse.ok || !questionResponse.ok) throw new Error(answerRows.message || questionRows.message || 'Could not open this answer review.');
      const ids = questionRows.map((q: { id: string }) => q.id);
      const keyResponse = ids.length ? await fetch(`${base}/rest/v1/exam_answer_keys?select=question_id,correct_option,explanation&question_id=in.(${ids.join(',')})`, { headers, cache: 'no-store' }) : null;
      const keyRows = keyResponse ? await keyResponse.json() : [];
      if (keyResponse && !keyResponse.ok) throw new Error(keyRows.message || 'Could not load answer keys for review.');
      const answers = new Map(answerRows.map((row: { question_id: string; selected_option: string | null; is_correct: boolean }) => [row.question_id, row]));
      const keys = new Map(keyRows.map((row: { question_id: string; correct_option: string; explanation: string }) => [row.question_id, row]));
      setReview(questionRows.map((q: { id: string; subject: string; prompt: string; options: string[] }) => {
        const answer = answers.get(q.id) as { selected_option: string | null; is_correct: boolean } | undefined;
        const key = keys.get(q.id) as { correct_option: string; explanation: string } | undefined;
        return { ...q, selected_option: answer?.selected_option ?? null, is_correct: answer?.is_correct ?? false, correct_option: key?.correct_option || '', explanation: key?.explanation || '' };
      }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not open this answer review.'); }
  };

  const examName = (id: string) => exams.find(exam => exam.id === id)?.title || 'Examination';
  return <section className="panel"><div className="panel-head"><div><div className="panel-title">Results & answer review</div><div className="panel-subtitle">Scores and question-by-question responses from submitted exams</div></div><button className="button" onClick={()=>void load()}>Refresh</button></div>
    {error&&<div className="auth-error" role="alert">{error}</div>}
    {loading?<div className="panel-subtitle" style={{padding:14}}>Loading submitted attempts…</div>:attempts.length===0?<div className="auth-notice" style={{marginTop:12}}>No student submissions yet. Results appear here after a student submits a published exam.</div>:<table className="monitor-table"><thead><tr><th>STUDENT</th><th>EXAM</th><th>SCORE</th><th>SUBMITTED</th><th>REVIEW</th></tr></thead><tbody>{attempts.map(attempt=><tr key={attempt.id}><td>{attempt.student_email}</td><td>{examName(attempt.exam_id)}</td><td><b>{attempt.score} / {attempt.total_questions}</b> ({Math.round(attempt.score/attempt.total_questions*100)}%)</td><td>{new Date(attempt.submitted_at).toLocaleString()}</td><td><button className="text-action" onClick={()=>void openReview(attempt)}>Review answers →</button></td></tr>)}</tbody></table>}
    {selected&&<div className="review-panel"><div className="panel-head"><div><div className="panel-title">{selected.student_email}</div><div className="panel-subtitle">{examName(selected.exam_id)} · Score {selected.score}/{selected.total_questions}</div></div><button className="button" onClick={()=>{setSelected(null);setReview([]);}}>Close review</button></div>{review.map((question,index)=>{const letters=['a','b','c','d'];const selectedIndex=letters.indexOf(question.selected_option||'');const correctIndex=letters.indexOf(question.correct_option);return <article className="builder-question" key={question.id}><strong>{index+1}. {question.prompt}</strong><div className={`answer-result ${question.is_correct?'correct':'incorrect'}`}>{question.is_correct?'Correct':'Incorrect'}{selectedIndex>=0?` · Student chose ${String.fromCharCode(65+selectedIndex)}: ${question.options[selectedIndex]}`:' · No answer'}</div>{!question.is_correct&&correctIndex>=0&&<div className="answer-result correct">Correct answer: {String.fromCharCode(65+correctIndex)}: {question.options[correctIndex]}</div>}{question.explanation&&<p className="panel-subtitle" style={{marginTop:8}}>Explanation: {question.explanation}</p>}</article>;})}</div>}
  </section>;
}
