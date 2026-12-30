'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import ExamApp, { type Role } from './exam-app';
import UiIcon from './ui-icon';

type RoleChoice='Student'|'Examiner'|'Admin';
type Session = { access_token:string; refresh_token:string; expires_at:number; user:{id:string;email?:string} };
const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'');
const publishableKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const storageKey='examflow-auth-session';

async function refreshSession(session:Session):Promise<Session>{
  if(session.expires_at>Date.now()/1000+45)return session;
  const response=await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`,{method:'POST',headers:{'Content-Type':'application/json',apikey:publishableKey!},body:JSON.stringify({refresh_token:session.refresh_token})});
  const data=await response.json();if(!response.ok)throw new Error(data.message??'Your sign-in expired. Please sign in again.');
  return {...data,expires_at:Date.now()/1000+(data.expires_in??3600)} as Session;
}

async function getRole(session:Session):Promise<Role>{
  const response=await fetch(`${supabaseUrl}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(session.user.id)}`,{headers:{apikey:publishableKey!,Authorization:`Bearer ${session.access_token}`}});
  const data=await response.json();
  if(!response.ok){if(response.status===404||data.code==='PGRST205')throw new Error('Role database is not set up yet. Run the supplied Supabase migration in the SQL Editor.');throw new Error(data.message??'Could not load your account role.');}
  // Older Auth accounts can predate the profiles trigger. Let them in with
  // the least-privileged workspace until an administrator assigns a role.
  if(Array.isArray(data)&&data.length===0)return 'Student';
  const role=data?.[0]?.role;
  if(role!=='admin'&&role!=='examiner'&&role!=='student')throw new Error('Your account has no valid role. Ask an administrator to assign one.');
  return role==='admin'?'Admin':role==='examiner'?'Examiner':'Student';
}

export default function AuthGate(){
  const [session,setSession]=useState<Session|null>(null);
  const [role,setRole]=useState<Role|null>(null);
  const [mode,setMode]=useState<'signin'|'register'>('signin');
  const [registerRole,setRegisterRole]=useState<RoleChoice>('Student');
  const [fullName,setFullName]=useState('');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [checking,setChecking]=useState(true);
  const [configured,setConfigured]=useState(true);

  const useSession=useCallback(async(next:Session)=>{
    const current=await refreshSession(next);
    const response=await fetch(`${supabaseUrl}/auth/v1/user`,{headers:{apikey:publishableKey!,Authorization:`Bearer ${current.access_token}`} });
    if(!response.ok)throw new Error('Your sign-in expired. Please sign in again.');
    const user=await response.json();
    const verified={...current,user:{id:user.id,email:user.email}} as Session;
    const nextRole=await getRole(verified);
    sessionStorage.setItem(storageKey,JSON.stringify(verified));setSession(verified);setRole(nextRole);
  },[]);

  useEffect(()=>{
    if(!supabaseUrl||!publishableKey){setConfigured(false);setChecking(false);return;}
    const saved=sessionStorage.getItem(storageKey);
    if(!saved){setChecking(false);return;}
    try{void useSession(JSON.parse(saved) as Session).catch(e=>{sessionStorage.removeItem(storageKey);setError(e instanceof Error?e.message:'Could not restore your session.');}).finally(()=>setChecking(false));}
    catch{sessionStorage.removeItem(storageKey);setChecking(false);}
  },[useSession]);

  const signIn=async(event:FormEvent)=>{
    event.preventDefault();setBusy(true);setError('');setNotice('');
    try{
      const response=await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`,{method:'POST',headers:{'Content-Type':'application/json',apikey:publishableKey!},body:JSON.stringify({email:email.trim(),password})});
      const data=await response.json();if(!response.ok)throw new Error(data.msg??data.message??'Email or password was not accepted.');
      await useSession({...data,expires_at:Date.now()/1000+(data.expires_in??3600)} as Session);
    }catch(e){setError(e instanceof Error?e.message:'Sign in failed. Check your account and try again.');}
    finally{setBusy(false);}
  };

  const register=async(event:FormEvent)=>{
    event.preventDefault();setBusy(true);setError('');setNotice('');
    try{
      const response=await fetch(`${supabaseUrl}/auth/v1/signup`,{method:'POST',headers:{'Content-Type':'application/json',apikey:publishableKey!},body:JSON.stringify({email:email.trim(),password,data:{full_name:fullName.trim(),role:registerRole.toLowerCase()}})});
      const data=await response.json();if(!response.ok){const message=data.msg??data.message??'';if(String(message).toLowerCase().includes('invitation'))throw new Error('This Supabase project still requires invitation codes. Run the open role registration migration from the project’s supabase/migrations folder, then try again.');throw new Error(message||'Registration failed. Check your details and try again.');}
      const hasSession=Boolean(data.access_token&&data.refresh_token);
      sessionStorage.removeItem(storageKey);
      setSession(null);setRole(null);setMode('signin');setPassword('');
      setNotice(hasSession
        ? 'Account created. Sign in with your new credentials.'
        : 'Account created. Check your email to confirm it, then sign in with your credentials.');
    }catch(e){setError(e instanceof Error?e.message:'Registration failed. Check your details and try again.');}
    finally{setBusy(false);}
  };

  const signOut=()=>{sessionStorage.removeItem(storageKey);setSession(null);setRole(null);setPassword('');setError('');setNotice('');};
  if(checking)return <div className="auth-screen"><div className="auth-card auth-loading">Loading your account…</div></div>;
  if(session&&role)return <ExamApp initialRole={role} userEmail={session.user.email??email} userId={session.user.id} accessToken={session.access_token} onLogout={signOut}/>;
  const isRegister=mode==='register';
  return <div className="auth-screen"><section className="auth-hero"><div className="auth-hero-shade"/><div className="auth-hero-top"><div className="brand auth-brand-light"><div className="brand-mark"><UiIcon name="brand" size={19}/></div>examflow</div><span className="auth-hero-label">LEARNING, WITH PURPOSE</span></div><div className="auth-hero-copy"><span className="auth-kicker"><i/> YOUR NEXT CHAPTER STARTS HERE</span><h1>Show what<br/>you know.</h1><p>Focused assessments. Clear progress.<br/>A fair space to do your best work.</p><div className="auth-hero-footer"><span>01</span><i/><span>Built for learning and assessment</span></div></div></section>
    <section className="auth-panel"><div className="auth-panel-inner"><div className="auth-mobile-brand"><div className="brand"><div className="brand-mark"><UiIcon name="brand" size={19}/></div>examflow</div></div><div className="auth-heading"><div className="eyebrow">{isRegister?'CREATE YOUR ACCOUNT':'WELCOME BACK'}</div><h2>{isRegister?'Create your account':'Sign in to continue'}</h2><p>{isRegister?'Choose the workspace you need, then enter your account details.':'Use the credentials provided for your examination account.'}</p></div>
      <div className="auth-mode-tabs"><button className={!isRegister?'active':''} onClick={()=>{setMode('signin');setError('');setNotice('');}}>Sign in</button><button className={isRegister?'active':''} onClick={()=>{setMode('register');setError('');setNotice('');}}>Create account</button></div>
      {!configured?<div className="auth-error">Supabase isn’t configured. Add the project URL and publishable key to `.env.local`, then restart the dev server.</div>:<form onSubmit={isRegister?register:signIn} className="auth-form">
        {isRegister&&<><label>Full name<input type="text" value={fullName} onChange={e=>setFullName(e.target.value)} autoComplete="name" required placeholder="Your name"/></label><label>Choose your role<select value={registerRole} onChange={e=>setRegisterRole(e.target.value as RoleChoice)}><option>Student</option><option>Examiner</option><option>Admin</option></select></label><div className="auth-invite-note">Student: take exams. Examiner: create and monitor exams. Admin: view platform administration.</div></>}
        <label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username" required placeholder="you@example.com"/></label>
        <label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={isRegister?'new-password':'current-password'} required minLength={isRegister?8:1} placeholder={isRegister?'At least 8 characters':'Enter your password'}/></label>
        {error&&<div className="auth-error">{error}</div>}{notice&&<div className="auth-notice">{notice}</div>}
        <button className="button primary auth-submit" disabled={busy}>{busy?(isRegister?'Creating account…':'Signing in…'):(isRegister?'Create account':'Sign in')}</button>
      </form>}
      <div className="auth-foot">{isRegister?'You can sign in with this email and password after creating your account.':'Your role-based workspace opens after your account is verified.'}</div>
    </div></section></div>;
}
