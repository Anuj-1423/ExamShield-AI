'use client';

import { useEffect, useState } from 'react';

export type DraftQuestion = { id: string; subject: string; prompt: string; options: string[]; correct_option: string; explanation: string };
type ExamRow = { id: string; title: string; description: string; duration_minutes: number; status: 'draft' | 'published' };
const letters = ['a', 'b', 'c', 'd'];

async function request(url: string, token: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) }, cache: 'no-store' });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || body?.details || 'Could not save exam data. Run the latest Supabase migration and retry.');
  return body;
}

export default function ExamBuilder({ examId, userId, accessToken, onClose, onPublished }: { examId: string; userId: string; accessToken: string; onClose: () => void; onPublished: () => void }) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, '');
  const [exam, setExam] = useState<ExamRow | null>(null);
  const [items, setItems] = useState<DraftQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState('medium');
  const [count, setCount] = useState(5);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const rows = await request(`${base}/rest/v1/exams?select=id,title,description,duration_minutes,status&id=eq.${examId}`, accessToken);
        const loadedExam = rows?.[0] as ExamRow | undefined;
        if (!loadedExam) throw new Error('This exam could not be found or you do not have access to it.');
        const questionRows = await request(`${base}/rest/v1/exam_questions?select=id,subject,prompt,options,position&exam_id=eq.${examId}&order=position.asc`, accessToken);
        const ids = (questionRows || []).map((q: { id: string }) => q.id);
        const keyRows = ids.length ? await request(`${base}/rest/v1/exam_answer_keys?select=question_id,correct_option,explanation&question_id=in.(${ids.join(',')})`, accessToken) : [];
        const keys = new Map((keyRows || []).map((key: { question_id: string; correct_option: string; explanation: string }) => [key.question_id, key]));
        if (!active) return;
        setExam(loadedExam); setTopic(loadedExam.title);
        setItems((questionRows || []).map((q: { id: string; subject: string; prompt: string; options: string[] }) => {
          const key = keys.get(q.id) as { correct_option: string; explanation: string } | undefined;
          return { id: q.id, subject: q.subject || '', prompt: q.prompt, options: q.options || ['', '', '', ''], correct_option: key?.correct_option || 'a', explanation: key?.explanation || '' };
        }));
      } catch (e) { if (active) setError(e instanceof Error ? e.message : 'Could not load this draft.'); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [accessToken, base, examId]);

  const setQuestion = (index: number, patch: Partial<DraftQuestion>) => setItems(prev => prev.map((question, i) => i === index ? { ...question, ...patch } : question));
  const addQuestion = () => setItems(prev => [...prev, { id: '', subject: topic.trim() || 'General', prompt: '', options: ['', '', '', ''], correct_option: 'a', explanation: '' }]);
  const removeQuestion = (index: number) => setItems(prev => prev.filter((_, i) => i !== index));

  const save = async (publish = false) => {
    if (!exam) return;
    if (!items.length) { setError('Add at least one question before saving or publishing.'); return; }
    if (items.some(q => !q.prompt.trim() || q.options.length !== 4 || q.options.some(option => !option.trim()))) { setError('Every question needs its prompt and four non-empty options.'); return; }
    setSaving(true); setError('');
    try {
      await request(`${base}/rest/v1/exams?id=eq.${examId}`, accessToken, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ title: exam.title.trim(), description: exam.description, duration_minutes: exam.duration_minutes }) });
      await request(`${base}/rest/v1/exam_questions?exam_id=eq.${examId}`, accessToken, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      const inserted = await request(`${base}/rest/v1/exam_questions?select=id`, accessToken, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(items.map((q, index) => ({ exam_id: examId, position: index + 1, subject: q.subject.trim(), prompt: q.prompt.trim(), options: q.options.map(option => option.trim()) }))) });
      await request(`${base}/rest/v1/exam_answer_keys`, accessToken, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(items.map((q, index) => ({ question_id: inserted[index].id, correct_option: q.correct_option, explanation: q.explanation.trim() }))) });
      if (publish) {
        await request(`${base}/rest/v1/exams?id=eq.${examId}`, accessToken, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'published' }) });
        onPublished(); onClose(); return;
      }
      setItems(items.map((q, i) => ({ ...q, id: inserted[i].id })));
      setExam({ ...exam, status: 'draft' });
      onPublished();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save this exam.'); }
    finally { setSaving(false); }
  };

  const generate = async () => {
    setGenerating(true); setError('');
    try {
      const response = await fetch('/api/generate-questions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ topic: topic.trim() || exam?.title || '', count, difficulty }) });
      const responseText = await response.text();
      let body: { error?: string; questions?: { subject: string; prompt: string; options: string[]; correct_index: number; explanation: string }[] };
      try { body = responseText ? JSON.parse(responseText) : {}; }
      catch { throw new Error(`Question generation returned an unreadable response (HTTP ${response.status}). Try again.`); }
      if (!response.ok) throw new Error(body.error || `Question generation failed (HTTP ${response.status}).`);
      if (!Array.isArray(body.questions) || !body.questions.length) throw new Error('The AI returned no questions. Try again with a smaller question count.');
      setItems(prev => [...prev, ...body.questions!.map(q => ({ id: '', subject: q.subject || topic.trim(), prompt: q.prompt, options: q.options, correct_option: letters[q.correct_index] || 'a', explanation: q.explanation || '' }))]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Question generation failed.'); }
    finally { setGenerating(false); }
  };

  if (loading) return <section className="panel" style={{padding:24}}>Loading exam draft…</section>;
  if (!exam) return <section className="panel" style={{padding:24}}><div className="auth-error">{error || 'Exam draft unavailable.'}</div><button className="button" style={{marginTop:14}} onClick={onClose}>Back to examinations</button></section>;
  const locked = exam.status === 'published';
  return <section className="panel" style={{padding:24,marginTop:18}}>
    <div className="panel-head"><div><div className="eyebrow">{locked ? 'PUBLISHED EXAM' : 'DRAFT EXAM · QUESTION EDITOR'}</div><div className="panel-title" style={{fontSize:19,marginTop:5}}>{exam.title}</div><div className="panel-subtitle">{locked ? 'Published question content is locked for this prototype.' : 'Add questions manually or generate a first set with AI.'}</div></div><button className="button" onClick={onClose}>Back</button></div>
    {!locked && <>
      <div style={{display:'grid',gridTemplateColumns:'2fr 1fr',gap:12,marginTop:18}}><label className="auth-form label">Exam title<input value={exam.title} onChange={e=>setExam({...exam,title:e.target.value})}/></label><label className="auth-form label">Duration (minutes)<input type="number" min={1} max={300} value={exam.duration_minutes} onChange={e=>setExam({...exam,duration_minutes:Number(e.target.value)})}/></label></div>
      <label style={{display:'block',marginTop:12,fontSize:10,fontWeight:700,color:'#5b685f'}}>Subject or AI topic<input className="builder-input" value={topic} onChange={e=>setTopic(e.target.value)} placeholder="e.g. Data structures and algorithms"/></label>
      <section style={{background:'#f5f8f5',border:'1px solid #e5ece6',borderRadius:10,padding:14,marginTop:14}}><strong style={{fontSize:12}}>Generate questions with AI</strong><div style={{display:'grid',gridTemplateColumns:'1fr 110px 130px auto',alignItems:'end',gap:9,marginTop:10}}><label className="builder-label">Topic<input className="builder-input" value={topic} onChange={e=>setTopic(e.target.value)} placeholder="Question topic"/></label><label className="builder-label">Count<input className="builder-input" type="number" min={1} max={10} value={count} onChange={e=>setCount(Math.max(1,Math.min(10,Number(e.target.value))))}/></label><label className="builder-label">Difficulty<select className="builder-input" value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label><button className="button primary" disabled={generating||!topic.trim()} onClick={generate}>{generating?'Generating…':'Generate with AI'}</button></div><div style={{fontSize:9,color:'#89958e',marginTop:8}}>AI questions are drafts. Review the wording and correct answer before publishing.</div></section>
      <div className="panel-head" style={{marginTop:20}}><div><div className="panel-title">Questions ({items.length})</div><div className="panel-subtitle">Four options per question. Select the correct answer.</div></div><button className="button" onClick={addQuestion}>＋ Add question manually</button></div>
      {!items.length&&<div className="auth-notice">This draft has no questions yet. Add one manually or generate questions with AI.</div>}
      {items.map((question,index)=><article key={`${question.id}-${index}`} className="builder-question"><div className="panel-head"><strong>Question {index+1}</strong><button className="text-action" onClick={()=>removeQuestion(index)}>Remove</button></div><label className="builder-label">Question<input className="builder-input" value={question.prompt} onChange={e=>setQuestion(index,{prompt:e.target.value})} placeholder="Write your question"/></label><div className="builder-options">{question.options.map((option,optionIndex)=><label key={optionIndex} className="builder-label"><span>Option {letters[optionIndex].toUpperCase()} {question.correct_option===letters[optionIndex]?'· Correct':''}</span><div style={{display:'flex',gap:8,alignItems:'center'}}><input type="radio" name={`correct-${index}`} checked={question.correct_option===letters[optionIndex]} onChange={()=>setQuestion(index,{correct_option:letters[optionIndex]})}/><input className="builder-input" value={option} onChange={e=>setQuestion(index,{options:question.options.map((old,i)=>i===optionIndex?e.target.value:old)})} placeholder={`Option ${optionIndex+1}`}/></div></label>)}</div><label className="builder-label" style={{display:'block',marginTop:9}}>Answer explanation (optional)<textarea className="builder-input" rows={2} value={question.explanation} onChange={e=>setQuestion(index,{explanation:e.target.value})}/></label></article>)}
      {error&&<div className="auth-error" role="alert">{error}</div>}
      <div style={{display:'flex',justifyContent:'flex-end',gap:9,marginTop:18}}><button className="button" disabled={saving} onClick={()=>void save(false)}>{saving?'Saving…':'Save draft'}</button><button className="button primary" disabled={saving||!items.length} onClick={()=>void save(true)}>{saving?'Saving…':'Publish exam'}</button></div>
    </>}
    {locked&&<div style={{marginTop:18}}><div className="auth-notice">{items.length} questions · {exam.duration_minutes} minutes</div>{items.map((question,index)=><article key={question.id} className="builder-question"><strong>{index+1}. {question.prompt}</strong><ol>{question.options.map((option,i)=><li key={i}>{option}{question.correct_option===letters[i]?' ✓':''}</li>)}</ol>{question.explanation&&<p className="panel-subtitle">{question.explanation}</p>}</article>)}</div>}
  </section>;
}
