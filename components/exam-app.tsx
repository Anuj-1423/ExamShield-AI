'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import ExamBuilder from './exam-builder';
import ExamList from './exam-list';
import ExamResults from './exam-results';
import UiIcon, { type UiIconName } from './ui-icon';

export type Role = 'Examiner' | 'Student' | 'Admin';
type View = 'Overview' | 'Examinations' | 'Live monitoring' | 'Results';
type Alert = { name: string; message: string; time: string; type: 'warn' | 'ok' };
const viewIcons:Record<View,UiIconName>={Overview:'overview',Examinations:'file','Live monitoring':'monitor',Results:'chart'};
type Choice = { id: string; text: string };
type Question = { id: string; subject: string; text: string; choices: Choice[]; answer: string };
type ExamSummary = { id: string; owner_id: string; title: string; description: string; duration_minutes: number; status: 'draft' | 'published'; created_at: string };

function withTfliteStartupNoiseFiltered<T>(work:()=>T):T {
  const methods=['debug','info','log','warn','error'] as const;
  const target=console as unknown as Record<(typeof methods)[number],(...args:unknown[])=>void>;
  const originals=Object.fromEntries(methods.map(method=>[method,target[method]])) as Record<(typeof methods)[number],(...args:unknown[])=>void>;
  for(const method of methods)target[method]=(...args:unknown[])=>{
    const message=args.map(value=>typeof value==='string'?value:'').join(' ');
    if(message.includes('INFO: Created TensorFlow Lite XNNPACK delegate for CPU.'))return;
    originals[method](...args);
  };
  try{return work();}finally{for(const method of methods)target[method]=originals[method];}
}

async function withTfliteStartupNoiseFilteredAsync<T>(work:()=>Promise<T>):Promise<T> {
  const methods=['debug','info','log','warn','error'] as const;
  const target=console as unknown as Record<(typeof methods)[number],(...args:unknown[])=>void>;
  const originals=Object.fromEntries(methods.map(method=>[method,target[method]])) as Record<(typeof methods)[number],(...args:unknown[])=>void>;
  for(const method of methods)target[method]=(...args:unknown[])=>{
    const message=args.map(value=>typeof value==='string'?value:'').join(' ');
    if(message.includes('INFO: Created TensorFlow Lite XNNPACK delegate for CPU.'))return;
    originals[method](...args);
  };
  try{return await work();}finally{for(const method of methods)target[method]=originals[method];}
}

const questions: Question[] = [
  { id: 'q-01', subject: 'Data structures · 1 mark', text: 'Which data structure follows the Last In, First Out (LIFO) principle?', choices: [{id:'a',text:'Queue'},{id:'b',text:'Stack'},{id:'c',text:'Linked list'},{id:'d',text:'Binary tree'}], answer:'b' },
  { id: 'q-02', subject: 'Data structures · 1 mark', text: 'What is the average time complexity of searching for a key in a balanced binary search tree?', choices: [{id:'a',text:'O(1)'},{id:'b',text:'O(log n)'},{id:'c',text:'O(n)'},{id:'d',text:'O(n log n)'}], answer:'b' },
  { id: 'q-03', subject: 'Algorithms · 1 mark', text: 'Which algorithm is commonly used to find the shortest path in a weighted graph with non-negative edges?', choices: [{id:'a',text:'Kruskal’s algorithm'},{id:'b',text:'Dijkstra’s algorithm'},{id:'c',text:'Depth-first search'},{id:'d',text:'Binary search'}], answer:'b' },
  { id: 'q-04', subject: 'Databases · 1 mark', text: 'Which SQL clause is used to filter groups created by a GROUP BY clause?', choices: [{id:'a',text:'WHERE'},{id:'b',text:'ORDER BY'},{id:'c',text:'HAVING'},{id:'d',text:'LIMIT'}], answer:'c' },
  { id: 'q-05', subject: 'Operating systems · 1 mark', text: 'Which of these is a necessary condition for deadlock?', choices: [{id:'a',text:'Preemption'},{id:'b',text:'Circular wait'},{id:'c',text:'Shared access'},{id:'d',text:'Time slicing'}], answer:'b' },
];

const initialAlerts: Alert[] = [
  {name:'Arjun Mehta',message:'Face not visible · CS-204',time:'2 min ago',type:'warn'},
  {name:'Priya Sharma',message:'Reconnected · CS-204',time:'6 min ago',type:'ok'},
  {name:'Rohan Das',message:'Multiple faces · CS-204',time:'11 min ago',type:'warn'},
];
const fmt = (n:number) => String(n).padStart(2,'0');
function shuffled<T>(items:T[]):T[]{
  const result=[...items];
  for(let i=result.length-1;i>0;i--){
    let j=Math.floor(Math.random()*(i+1));
    if(typeof crypto!=='undefined'&&crypto.getRandomValues){const limit=Math.floor(0x100000000/(i+1))*(i+1);const word=new Uint32Array(1);do{crypto.getRandomValues(word);}while(word[0]>=limit);j=word[0]%(i+1);}
    [result[i],result[j]]=[result[j],result[i]];
  }
  return result;
}
type AttemptRecord={answers?:Record<string,string>;order?:string[];optionOrder?:Record<string,string[]>};
function openAttemptDb():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('examflow-prototype',1);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('attempts'))request.result.createObjectStore('attempts');};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
async function readAttempt(key:string):Promise<AttemptRecord|undefined>{
  const db=await openAttemptDb();return new Promise((resolve,reject)=>{const request=db.transaction('attempts','readonly').objectStore('attempts').get(key);request.onsuccess=()=>{db.close();resolve(request.result);};request.onerror=()=>{db.close();reject(request.error);};});
}
async function writeAttempt(record:AttemptRecord,key:string):Promise<void>{
  const db=await openAttemptDb();return new Promise((resolve,reject)=>{const transaction=db.transaction('attempts','readwrite');transaction.objectStore('attempts').put(record,key);transaction.oncomplete=()=>{db.close();resolve();};transaction.onerror=()=>{db.close();reject(transaction.error);};});
}

export default function ExamApp({initialRole,userEmail,userId,accessToken,onLogout}:{initialRole:Role;userEmail:string;userId:string;accessToken:string;onLogout:()=>void}) {
  const [role]=useState<Role>(initialRole);
  const [view,setView]=useState<View>('Overview');
  const [examState,setExamState]=useState<'lobby'|'active'|'submitted'>('lobby');
  const [current,setCurrent]=useState(0);
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const [marked,setMarked]=useState<string[]>([]);
  const [seconds,setSeconds]=useState(30*60);
  const [full,setFull]=useState(false);
  const [focusLost,setFocusLost]=useState(0);
  const [alerts,setAlerts]=useState(initialAlerts);
  const [toast,setToast]=useState('');
  const [modal,setModal]=useState(false);
  const [draftTitle,setDraftTitle]=useState('');
  const [exams,setExams]=useState<ExamSummary[]>([]);
  const [examsLoading,setExamsLoading]=useState(false);
  const [editingExamId,setEditingExamId]=useState<string|null>(null);
  const [selectedExamId,setSelectedExamId]=useState('');
  const [activeQuestions,setActiveQuestions]=useState<Question[]>([]);
  const [questionsLoading,setQuestionsLoading]=useState(false);
  const [attemptResult,setAttemptResult]=useState<{score:number;total_questions:number}|null>(null);
  const [attemptSubmitting,setAttemptSubmitting]=useState(false);
  const [submittedExamIds,setSubmittedExamIds]=useState<string[]>([]);
  const [attemptsLoading,setAttemptsLoading]=useState(true);
  const [cameraOn,setCameraOn]=useState(false);
  const [cameraError,setCameraError]=useState('');
  const [screenOn,setScreenOn]=useState(false);
  const [detectorStatus,setDetectorStatus]=useState('Not started');
  const [faceCount,setFaceCount]=useState<number|null>(null);
  const [objectCount,setObjectCount]=useState(0);
  const videoRef=useRef<HTMLVideoElement>(null);
  const screenVideoRef=useRef<HTMLVideoElement>(null);
  const camStream=useRef<MediaStream|null>(null);
  const displayStream=useRef<MediaStream|null>(null);
  const lastFaceAlert=useRef(0);
  const toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null);

  const notify=useCallback((message:string)=>{setToast(message); if(toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current=setTimeout(()=>setToast(''),3200);},[]);
  const addAlert=useCallback((name:string,message:string,type:'warn'|'ok'='warn')=>{
    setAlerts(prev=>[{name,message,time:'Just now',type},...prev].slice(0,8));
  },[]);
  const loadExams=useCallback(async()=>{
    setExamsLoading(true);
    try {
      const url=process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/,'');
      const query=role==='Student'?'status=eq.published&':'';
      const response=await fetch(`${url}/rest/v1/exams?select=id,owner_id,title,description,duration_minutes,status,created_at&${query}order=created_at.desc`,{headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,Authorization:`Bearer ${accessToken}`},cache:'no-store'});
      const data=await response.json();
      if(!response.ok)throw new Error(data.message||'Exam database is not set up. Run the latest Supabase migration.');
      setExams(data as ExamSummary[]);
    } catch(error) { notify(error instanceof Error?error.message:'Could not load exams.'); }
    finally { setExamsLoading(false); }
  },[accessToken,notify,role]);
  useEffect(()=>{void loadExams();},[loadExams]);
  useEffect(()=>{
    if(role!=='Student'||!userId){setSubmittedExamIds([]);setAttemptsLoading(false);return;}
    let active=true;
    setAttemptsLoading(true);
    const base=process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/,'');
    void fetch(`${base}/rest/v1/exam_attempts?select=exam_id&student_id=eq.${encodeURIComponent(userId)}`,{headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,Authorization:`Bearer ${accessToken}`},cache:'no-store'}).then(async response=>{
      if(!response.ok)return;
      const rows=await response.json();
      if(active)setSubmittedExamIds(Array.from(new Set<string>(rows.map((row:{exam_id:string})=>row.exam_id))));
    }).catch(()=>{/* exam catalog remains usable if attempt history cannot load */}).finally(()=>{if(active)setAttemptsLoading(false);});
    return()=>{active=false;};
  },[accessToken,role,userId]);
  useEffect(()=>{
    if(role!=='Student')return;
    if(!exams.some(exam=>exam.id===selectedExamId)){setSelectedExamId(exams[0]?.id||'');setAnswers({});setCurrent(0);setAttemptResult(null);}
  },[exams,role,selectedExamId]);
  useEffect(()=>{
    if(role!=='Student'||!selectedExamId){setActiveQuestions([]);return;}
    let active=true;setQuestionsLoading(true);
    const base=process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/,'');
    void fetch(`${base}/rest/v1/exam_questions?select=id,subject,prompt,options,position&exam_id=eq.${selectedExamId}&order=position.asc`,{headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,Authorization:`Bearer ${accessToken}`},cache:'no-store'}).then(async response=>{
      const data=await response.json();if(!response.ok)throw new Error(data.message||'Could not load exam questions.');
      if(active)setActiveQuestions(data.map((row:{id:string;subject:string;prompt:string;options:string[]})=>({id:row.id,subject:row.subject,text:row.prompt,choices:row.options.map((text,index)=>({id:['a','b','c','d'][index]||String(index),text})),answer:''})));
    }).catch(error=>{if(active){setActiveQuestions([]);notify(error instanceof Error?error.message:'Could not load exam questions.');}}).finally(()=>{if(active)setQuestionsLoading(false);});
    return()=>{active=false;};
  },[accessToken,notify,role,selectedExamId]);
  const question=activeQuestions[current]||questions[current];
  const answeredCount=Object.keys(answers).length;
  const stopCamera=useCallback(()=>{camStream.current?.getTracks().forEach(t=>t.stop());camStream.current=null;setCameraOn(false);},[]);
  const stopScreen=useCallback(()=>{displayStream.current?.getTracks().forEach(t=>t.stop());displayStream.current=null;setScreenOn(false);},[]);

  const startCamera=useCallback(async()=>{
    setCameraError('');
    try {
      if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Object.assign(new Error('Camera access needs a secure browser context.'),{name:'SecurityError'});
      let stream:MediaStream;
      try {
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false});
      } catch (error) {
        const name=error instanceof DOMException?error.name:(error as {name?:string})?.name;
        if(name!=='OverconstrainedError'&&name!=='ConstraintNotSatisfiedError')throw error;
        stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
      }
      camStream.current?.getTracks().forEach(track=>track.stop());
      camStream.current=stream;setCameraOn(true);
      if(videoRef.current) videoRef.current.srcObject=stream;
      notify('Camera check passed. Video stays on this device.');
    } catch (error) {
      const name=error instanceof DOMException?error.name:(error as {name?:string})?.name;
      const message=name==='NotAllowedError'||name==='PermissionDeniedError'
        ? 'Camera access is blocked. Allow Camera for localhost in your browser’s site settings, then retry. If it is already allowed, check Windows Settings → Privacy & security → Camera.'
        : name==='NotFoundError'||name==='DevicesNotFoundError'
          ? 'No camera was found. Connect or enable a camera, then retry.'
          : name==='NotReadableError'||name==='TrackStartError'
            ? 'The camera is busy or blocked by another app. Close other apps using it, then retry.'
            : name==='SecurityError'
              ? 'This page cannot access the camera in the current browser context. Open the app at localhost or on HTTPS, then retry.'
              : 'The camera could not start. Check that it is connected and allowed for this site, then retry.';
      setCameraError(message);notify(message);
    }
  },[notify]);

  const startScreen=useCallback(async()=>{
    try {
      const stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:5,max:8}},audio:false});
      displayStream.current=stream;setScreenOn(true);
      if(screenVideoRef.current) screenVideoRef.current.srcObject=stream;
      stream.getVideoTracks()[0]?.addEventListener('ended',()=>{setScreenOn(false);addAlert('You','Screen sharing stopped · candidate screen no longer available','warn');});
      notify('Screen share connected. Screen content is processed in this browser.');
    } catch { notify('Screen share was not started. Choose a tab or window to continue monitoring.'); }
  },[addAlert,notify]);

  useEffect(()=>{if(videoRef.current&&camStream.current)videoRef.current.srcObject=camStream.current;},[role,examState,cameraOn]);
  useEffect(()=>{if(screenVideoRef.current&&displayStream.current)screenVideoRef.current.srcObject=displayStream.current;},[screenOn,role]);
  useEffect(()=>{if(examState==='submitted'){stopCamera();stopScreen();if(document.fullscreenElement)void document.exitFullscreen();}},[examState,stopCamera,stopScreen]);
  useEffect(()=>{
    const onFs=()=>{const isFull=!!document.fullscreenElement;setFull(isFull);if(examState==='active'&&!isFull){setFocusLost(n=>n+1);addAlert('You','Fullscreen was exited during the attempt','warn');notify('Fullscreen exited. The incident was added to the examiner review queue.');}};
    const onBlur=()=>{if(examState==='active'){setFocusLost(n=>n+1);addAlert('You','Exam window lost focus','warn');}};
    document.addEventListener('fullscreenchange',onFs);window.addEventListener('blur',onBlur);
    return()=>{document.removeEventListener('fullscreenchange',onFs);window.removeEventListener('blur',onBlur);};
  },[addAlert,examState,notify]);

  // MediaPipe runs on-device. The CDN-loaded model files and WASM stay in the browser; no frames are uploaded.
  useEffect(()=>{
    if(examState!=='active'||!cameraOn||!videoRef.current)return;
    let alive=true;let detector:any=null;let faceDetector:any=null;let timer:ReturnType<typeof setInterval>|null=null;
    const load=async()=>{
      try {
        setDetectorStatus('Loading local models…');
        const vision=await import('@mediapipe/tasks-vision');
        const fileset=await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm');
        faceDetector=await withTfliteStartupNoiseFilteredAsync(()=>vision.FaceDetector.createFromOptions(fileset,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',delegate:'CPU'},runningMode:'VIDEO',minDetectionConfidence:.55}));
        try { detector=await withTfliteStartupNoiseFilteredAsync(()=>vision.ObjectDetector.createFromOptions(fileset,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float32/1/efficientdet_lite0.tflite',delegate:'CPU'},runningMode:'VIDEO',scoreThreshold:.5,maxResults:12})); } catch { /* face checks remain available if the object model is unavailable */ }
        if(!alive)return;setDetectorStatus(detector?'Face + object checks active':'Face check active · object model unavailable');
        timer=setInterval(()=>{
          const video=videoRef.current;if(!alive||!video||video.readyState<2)return;
          try {
            const now=performance.now();const faces=withTfliteStartupNoiseFiltered(()=>faceDetector!.detectForVideo(video,now)).detections??[];setFaceCount(faces.length);
            const stamp=Date.now();if(faces.length===0&&stamp-lastFaceAlert.current>15000){lastFaceAlert.current=stamp;addAlert('You','No face visible in the camera frame','warn');}else if(faces.length>1&&stamp-lastFaceAlert.current>15000){lastFaceAlert.current=stamp;addAlert('You','Multiple faces visible in the camera frame','warn');}
            if(detector){const result=withTfliteStartupNoiseFiltered(()=>detector!.detectForVideo(video,now));const items=result.detections??[];setObjectCount(items.length);}
          } catch { /* stale or not-yet-ready frames are skipped */ }
        },1000);
      } catch {if(alive)setDetectorStatus('Local model could not load · camera preview still active');}
    };
    load();return()=>{alive=false;if(timer)clearInterval(timer);faceDetector?.close?.();detector?.close?.();};
  },[examState,cameraOn,addAlert]);

  const enterFullscreen=async()=>{try{await document.documentElement.requestFullscreen();}catch{notify('Fullscreen is unavailable in this browser.');}};
  const exitFullscreen=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();}catch{}}
  const submitExam=useCallback(async():Promise<boolean>=>{
    if(!selectedExamId){notify('Choose a published exam before submitting.');return false;}
    setAttemptSubmitting(true);
    try {
      const response=await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/,'')}/rest/v1/rpc/submit_exam`,{method:'POST',headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({p_exam_id:selectedExamId,p_answers:answers})});
      const data=await response.json();if(!response.ok)throw new Error(data.message||'Your attempt could not be saved.');
      setAttemptResult({score:data.score,total_questions:data.total_questions});setSubmittedExamIds(previous=>previous.includes(selectedExamId)?previous:[...previous,selectedExamId]);setExamState('submitted');addAlert('You','Attempt submitted by candidate','ok');void exitFullscreen();notify(`Attempt submitted · ${data.score} of ${data.total_questions} correct.`);return true;
    } catch(error) { notify(error instanceof Error?error.message:'Your attempt could not be saved.');return false; }
    finally { setAttemptSubmitting(false); }
  },[accessToken,addAlert,answers,notify,selectedExamId]);
  useEffect(()=>{if(examState!=='active')return;const id=setInterval(()=>setSeconds(value=>{if(value<=1){void submitExam();return 0;}return value-1;}),1000);return()=>clearInterval(id);},[examState,submitExam]);
  const selectedExam=exams.find(exam=>exam.id===selectedExamId);
  const startExam=async()=>{if(!selectedExam||!activeQuestions.length){notify('This published exam has no questions available.');return;}setAnswers({});setAttemptResult(null);setExamState('active');setSeconds(selectedExam.duration_minutes*60);setCurrent(0);await enterFullscreen();notify('Assessment started. Your timer is running.');};
  const pickAnswer=(id:string)=>setAnswers(prev=>({...prev,[question.id]:id}));
  const toggleMarked=(questionId:string)=>setMarked(prev=>prev.includes(questionId)?prev.filter(x=>x!==questionId):[...prev,questionId]);
  const saveDraft=async()=>{
    const title=draftTitle.trim()||'Untitled assessment';
    try {
      const url=process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/,'');
      const response=await fetch(`${url}/rest/v1/exams?select=id`,{method:'POST',headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({owner_id:userId,title,description:'',duration_minutes:30,status:'draft'})});
      const data=await response.json();if(!response.ok)throw new Error(data.message||'Could not create exam. Run the latest Supabase migration.');
      setModal(false);setDraftTitle('');setEditingExamId(data[0].id);setView('Examinations');await loadExams();
    } catch(error) { notify(error instanceof Error?error.message:'Could not create exam.'); }
  };
  const isExamView=role==='Student';
  const title=view==='Live monitoring'?'Live exam monitoring':view==='Examinations'?'Examination management':view==='Results'?'Results & analytics':role==='Admin'?'Platform overview':'Good morning, Dr. Ananya';
  const subtitle=view==='Live monitoring'?'Review active sessions and browser-local monitoring signals.':view==='Examinations'?'Create, schedule and publish assessments for your students.':view==='Results'?'Review approved outcomes and recent exam performance.':role==='Admin'?'A quick look at platform activity and system health.':'Here’s what’s happening across your examinations today.';
  const [headerDate,setHeaderDate]=useState('Today');
  useEffect(()=>{setHeaderDate(new Date().toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}));},[]);

  return <div className="app-shell min-h-screen">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><UiIcon name="brand" size={19}/></div>examflow<span style={{fontSize:9,color:'#a5b0aa',fontWeight:500,letterSpacing:0,marginLeft:2}}>PRO</span></div>
      {role==='Student'?<div><div className="nav-label">Candidate</div><button className="nav-item active" onClick={()=>setExamState('lobby')}><span className="nav-icon"><UiIcon name="clipboard" size={17}/></span>My assessment</button></div>:<div><div className="nav-label">Workspace</div>
        {(['Overview','Examinations','Live monitoring','Results'] as View[]).map(item=><button key={item} className={`nav-item ${view===item?'active':''}`} onClick={()=>setView(item)}><span className="nav-icon"><UiIcon name={viewIcons[item]} size={17}/></span>{item}{item==='Live monitoring'&&<span className="nav-live-dot"/>}</button>)}
      </div>}
      <div><div className="nav-label">Account</div>{role==='Admin'&&<button className={`nav-item ${view==='Overview'?'active':''}`} onClick={()=>setView('Overview')}><span className="nav-icon"><UiIcon name="settings" size={17}/></span>Administration</button>}<button className="nav-item" onClick={()=>notify('Help centre is available in the full product.')}><span className="nav-icon"><UiIcon name="help" size={17}/></span>Help & support</button></div>
      <div className="sidebar-bottom"><div className="help-card"><strong>Need a hand?</strong><p>Visit the help centre for guides on creating and running assessments.</p><button onClick={()=>notify('Help centre is available in the full product.')}>Explore resources <UiIcon name="arrow-up-right" size={13}/></button></div><div className="user-row"><div className="avatar">{userEmail.slice(0,1).toUpperCase()}</div><div style={{minWidth:0}}><strong style={{maxWidth:145,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{userEmail}</strong><span>{role} account</span></div><button className="signout-button" onClick={onLogout} aria-label="Sign out" title="Sign out"><UiIcon name="logout" size={17}/></button></div></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="breadcrumbs">Workspace <span className="breadcrumb-chevron"><UiIcon name="chevron-right" size={14}/></span> <b>{isExamView?'Student panel':role==='Admin'?'Administration':view}</b></div><div className="top-actions"><span className="top-date">{headerDate}</span><button className="icon-button" aria-label="Notifications" onClick={()=>setView('Live monitoring')}><UiIcon name="bell" size={17}/><i className="notification-dot"/></button><div className="avatar" style={{width:31,height:31}}>{userEmail.split('@')[0].slice(0,2).toUpperCase()}</div></div></header>
      {role!=='Student'? <div className="content">
        <div className="welcome"><div><div className="eyebrow">{role==='Admin'?'Admin workspace':'Examiner workspace'} · {headerDate}</div><h1>{title}</h1><p>{subtitle}</p></div><div className="welcome-actions"><span className="status live">{role} account</span>{role==='Examiner'&&<button className="button primary icon-label" onClick={()=>setModal(true)}><UiIcon name="plus" size={15}/>New examination</button>}</div></div>
        {view==='Overview'&&role==='Examiner'&&<>
          <div className="stats-grid">{[{label:'Total candidates',value:'1,284',note:<><b className="up"><UiIcon name="arrow-up-right" size={12}/> 12.8%</b> vs. last month</>,icon:<UiIcon name="users" size={15}/>},{label:'Active examinations',value:'04',note:<>Across <b>3 subjects</b></>,icon:<UiIcon name="file" size={15}/>},{label:'Submissions today',value:'186',note:<><b className="up">78%</b> completion rate</>,icon:<UiIcon name="check-circle" size={15}/>},{label:'Review flags',value:String(alerts.filter(a=>a.type==='warn').length+9),note:<>Across <b>2 live exams</b></>,icon:<UiIcon name="alert" size={15}/>}].map(s=><div className="stat-card" key={s.label}><div className="stat-heading">{s.label}<span className="stat-icon">{s.icon}</span></div><div className="stat-value">{s.value}</div><div className="stat-note">{s.note}</div></div>)}</div>
          <div className="dashboard-grid"><section className="panel"><div className="panel-head"><div><div className="panel-title">Recent examinations</div><div className="panel-subtitle">An overview of your latest assessments</div></div><button className="text-action" onClick={()=>setView('Examinations')}>View all examinations →</button></div><table className="exam-list"><thead><tr><th>EXAMINATION</th><th>STATUS</th><th>DURATION</th><th>CREATED</th></tr></thead><tbody>{exams.slice(0,5).map(e=><tr key={e.id}><td><div className="exam-name">{e.title}</div><div className="exam-meta">{e.description||'Assessment'}</div></td><td><span className={`status ${e.status=== 'published'?'live':'draft'}`}>{e.status=== 'published'?'Published':'Draft'}</span></td><td>{e.duration_minutes} min</td><td>{new Date(e.created_at).toLocaleDateString()}</td></tr>)}</tbody></table></section>
          <section className="panel"><div className="panel-head"><div><div className="panel-title">Recent activity</div><div className="panel-subtitle">Live updates from your workspace</div></div><button className="text-action" onClick={()=>setView('Live monitoring')}>See all</button></div><div className="activity-list">{alerts.slice(0,3).map((a,i)=><div className="activity" key={`${a.name}-${i}`}><div className={`activity-icon ${a.type==='warn'?'warn':''}`}>{a.type==='warn'?'!':'✓'}</div><div><strong>{a.message}</strong><p>{a.name}</p></div><time>{a.time}</time></div>)}</div><div className="progress-area"><div className="progress-head"><span>Today’s completion</span><b>186 / 245</b></div><div className="progress-track"><i/></div><div className="progress-foot">75.9% of assigned candidates have submitted</div></div></section></div>
          <div className="lower-grid"><section className="panel"><div className="panel-head"><div><div className="panel-title">Candidate activity</div><div className="panel-subtitle">Submissions throughout the day</div></div><select className="select"><option>This week</option><option>This month</option></select></div><div className="chart"><div className="chart-grid"><i/><i/><i/><i/></div><svg viewBox="0 0 600 125" preserveAspectRatio="none"><path d="M0 102 C40 95 52 98 82 78 S125 74 155 86 S195 54 226 65 S270 88 302 57 S345 72 374 39 S418 52 450 26 S492 46 521 19 S564 30 600 6" fill="none" stroke="#29936b" strokeWidth="2.5"/><path d="M0 112 C42 105 60 108 85 99 S128 104 158 94 S190 101 226 89 S267 98 304 81 S350 90 378 72 S422 84 451 66 S490 76 522 58 S568 66 600 52" fill="none" stroke="#bedcc8" strokeWidth="2"/><circle cx="450" cy="26" r="4" fill="#29936b" stroke="#fff" strokeWidth="2"/></svg><div className="chart-labels"><span>9 AM</span><span>10 AM</span><span>11 AM</span><span>12 PM</span><span>1 PM</span><span>2 PM</span><span>3 PM</span></div></div></section><section className="panel"><div className="panel-head"><div><div className="panel-title">Monitoring overview</div><div className="panel-subtitle">Browser-local checks during active attempts</div></div><span className="status live">Operational</span></div><div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8,marginTop:23}}>{[['Face check','On device'],['Voice activity','Local only'],['Screen share','Candidate led']].map(x=><div key={x[0]} style={{padding:'12px 10px',background:'#f7f9f7',borderRadius:9}}><div style={{fontSize:10,fontWeight:700}}>{x[0]}</div><div style={{fontSize:9,color:'#9aa39d',marginTop:5}}><span className="live-dot"/>{x[1]}</div></div>)}</div><div style={{fontSize:9,color:'#9aa39d',lineHeight:1.6,marginTop:14}}>Signals are review prompts. Examiners make the final decision; the prototype does not automatically score or disqualify candidates.</div></section></div>
        </>}
        {view==='Examinations'&&(editingExamId?<ExamBuilder examId={editingExamId} userId={userId} accessToken={accessToken} onClose={()=>{setEditingExamId(null);void loadExams();}} onPublished={()=>void loadExams()}/>:<ExamList exams={exams} loading={examsLoading} onNew={()=>setModal(true)} onManage={setEditingExamId} allowCreate/>)}
        {view==='Live monitoring'&&<><div className="stats-grid">{[['Active attempts','128'],['Needs review',String(alerts.filter(a=>a.type==='warn').length)],['Connected','124'],['Submitted','4']].map(x=><div className="stat-card" key={x[0]}><div className="stat-heading">{x[0]}<span className="stat-icon"><UiIcon name="monitor" size={15}/></span></div><div className="stat-value">{x[1]}</div><div className="stat-note">Data refreshes while this page is open</div></div>)}</div><section className="panel" style={{marginBottom:16}}><div className="panel-head"><div><div className="panel-title">Active candidates · Data Structures & Algorithms</div><div className="panel-subtitle">CS-204 · Session opened at 10:00 AM</div></div><div style={{display:'flex',gap:8}}><select className="select"><option>All signals</option><option>Needs review</option></select><span className="status live">LIVE</span></div></div><table className="monitor-table"><thead><tr><th>CANDIDATE</th><th>CONNECTION</th><th>CAMERA</th><th>SCREEN</th><th>TIME LEFT</th><th>REVIEW</th></tr></thead><tbody>{[['Priya Sharma','PS','Connected','1 face','Sharing','18:42','Clear'],['Arjun Mehta','AM','Connected','No face','Sharing','16:08','Review'],['Rohan Das','RD','Connected','2 faces','Sharing','14:31','Review'],['Meera Iyer','MI','Reconnecting','1 face','Not sharing','12:54','Review'],['Kabir Rao','KR','Connected','1 face','Sharing','09:17','Clear']].map(r=><tr key={r[0]}><td><div className="student-row"><div className="student-mini">{r[1]}</div><b style={{color:'#3e4a42'}}>{r[0]}</b></div></td><td>{r[2]}</td><td>{r[3]}</td><td>{r[4]}</td><td>{r[5]}</td><td><span className={r[6]==='Review'?'alert-pill':'ok-pill'}>{r[6]}</span></td></tr>)}</tbody></table><div style={{fontSize:9,color:'#99a39d',lineHeight:1.6,marginTop:15}}>Monitoring signals use browser-local models and user-granted device permissions. They may be wrong and require human review. No audio or video is recorded by this prototype.</div></section><section className="panel"><div className="panel-head"><div><div className="panel-title">Recent signals</div><div className="panel-subtitle">Candidate events for examiner review</div></div><button className="text-action" onClick={()=>setAlerts([])}>Clear prototype feed</button></div><div className="activity-list">{alerts.map((a,i)=><div className="activity" key={`${a.name}-${a.message}-${i}`}><div className={`activity-icon ${a.type==='warn'?'warn':''}`}>{a.type==='warn'?'!':<UiIcon name="check" size={14}/>}</div><div><strong>{a.message}</strong><p>{a.name} · Manual review recommended</p></div><time>{a.time}</time></div>)}</div></section></>}
        {view==='Results'&&<ExamResults accessToken={accessToken}/>}
        {role==='Admin'&&<div className="dashboard-grid"><section className="panel"><div className="panel-head"><div><div className="panel-title">Prototype status</div><div className="panel-subtitle">Frontend and browser checks</div></div><span className="status live">Ready</span></div>{[['Next.js web app','Online'],['Monitoring checks','Browser local'],['Exam data','Sample data']].map(x=><div className="monitor-state" key={x[0]}><span>{x[0]}</span><b style={{color:'#347d58'}}>{x[1]}</b></div>)}</section><section className="panel"><div className="panel-head"><div><div className="panel-title">Role access</div><div className="panel-subtitle">Three role-based workspaces in this prototype</div></div></div>{[['Examiner','Create and monitor assessments'],['Student','Complete an assigned attempt'],['Admin','Review platform overview']].map(x=><div className="monitor-state" key={x[0]}><span><b style={{color:'#4b584f'}}>{x[0]}</b> · {x[1]}</span><span className="ok-pill">Enabled</span></div>)}</section></div>}
      </div> : <StudentPanel {...{examState,setExamState,current,setCurrent,answers,setAnswers,marked,toggleMarked,seconds,full,startCamera,startScreen,cameraOn,cameraError,screenOn,detectorStatus,faceCount,objectCount,videoRef,screenVideoRef,focusLost,startExam,submitExam,notify,enterFullscreen,exitFullscreen,question,answeredCount,questionSet:activeQuestions,examTitle:selectedExam?.title||'Select an exam',exams,examsLoading,questionsLoading,selectedExamId,onSelectExam:setSelectedExamId,attemptResult,attemptSubmitting,attemptKey:`${userId}-${selectedExamId}`,submittedExamIds,attemptsLoading}}/>}
    </main>
    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(false);}}><div className="modal"><h2>Create an examination</h2><p>Start with a draft, then add questions, assign candidates and schedule a release. This prototype stores the draft in the current browser session.</p><label style={{display:'block',fontSize:10,fontWeight:700,color:'#657168',marginBottom:6}}>EXAMINATION NAME</label><input autoFocus value={draftTitle} onChange={e=>setDraftTitle(e.target.value)} placeholder="e.g. Introduction to databases" onKeyDown={e=>{if(e.key==='Enter')saveDraft();}} style={{width:'100%',border:'1px solid #e4eae6',borderRadius:8,padding:'11px 12px',fontSize:11,outlineColor:'#57a17b'}}/><div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:18}}><button className="button" onClick={()=>setModal(false)}>Cancel</button><button className="button primary" onClick={saveDraft}>Create draft</button></div></div></div>}
    {toast&&<div className="toast">{toast}</div>}
  </div>;
}

type StudentProps = {
  examState:'lobby'|'active'|'submitted';setExamState:(s:'lobby'|'active'|'submitted')=>void;current:number;setCurrent:(n:number)=>void;answers:Record<string,string>;setAnswers:(fn:(prev:Record<string,string>)=>Record<string,string>)=>void;marked:string[];toggleMarked:(questionId:string)=>void;seconds:number;full:boolean;startCamera:()=>void;startScreen:()=>void;cameraOn:boolean;cameraError:string;screenOn:boolean;detectorStatus:string;faceCount:number|null;objectCount:number;videoRef:React.RefObject<HTMLVideoElement>;screenVideoRef:React.RefObject<HTMLVideoElement>;focusLost:number;startExam:()=>void;submitExam:()=>Promise<boolean>;notify:(s:string)=>void;enterFullscreen:()=>void;exitFullscreen:()=>void;question:Question;answeredCount:number;questionSet:Question[];examTitle:string;exams:ExamSummary[];examsLoading:boolean;questionsLoading:boolean;selectedExamId:string;onSelectExam:(id:string)=>void;attemptResult:{score:number;total_questions:number}|null;attemptSubmitting:boolean;attemptKey:string;submittedExamIds:string[];attemptsLoading:boolean;
};

function StudentPanel(p:StudentProps){
  const {examState,setExamState,current,setCurrent,answers,setAnswers,marked,toggleMarked,seconds,full,startCamera,startScreen,cameraOn,cameraError,screenOn,detectorStatus,faceCount,objectCount,videoRef,screenVideoRef,focusLost,startExam,submitExam,notify,enterFullscreen,exitFullscreen,question,answeredCount,questionSet,examTitle,exams,examsLoading,questionsLoading,selectedExamId,onSelectExam,attemptResult,attemptSubmitting,attemptKey,submittedExamIds,attemptsLoading}=p;
  const [showSubmit,setShowSubmit]=useState(false);
  const [precheckExamId,setPrecheckExamId]=useState('');
  const precheckExam=exams.find(exam=>exam.id===precheckExamId);
  const [shuffle,setShuffle]=useState(()=>shuffled(questionSet).map(q=>({...q,choices:shuffled(q.choices)})));
  const [answersLoaded,setAnswersLoaded]=useState(false);
  useEffect(()=>{
    if(!selectedExamId||!questionSet.length){setShuffle([]);setAnswersLoaded(false);return;}
    let alive=true;
    setAnswersLoaded(false);setShuffle(shuffled(questionSet).map(q=>({...q,choices:shuffled(q.choices)})));
    void readAttempt(attemptKey).then(data=>{
      if(!alive||!data)return;
      if(data.answers&&typeof data.answers==='object')setAnswers(()=>data.answers!);
      if(Array.isArray(data.order)){const byId=new Map(questionSet.map(q=>[q.id,q]));const order=data.order.map(id=>byId.get(id)).filter(Boolean) as Question[];if(order.length===questionSet.length){const optionOrders=data.optionOrder??{};setShuffle(order.map(q=>({...q,choices:Array.isArray(optionOrders[q.id])?optionOrders[q.id].map(id=>q.choices.find(c=>c.id===id)).filter(Boolean) as Choice[]:shuffled(q.choices)})));}}
    }).catch(()=>{/* unavailable IndexedDB does not block the assessment */}).finally(()=>{if(alive)setAnswersLoaded(true);});
    return()=>{alive=false;};
  },[attemptKey,questionSet,setAnswers,selectedExamId]);
  useEffect(()=>{if(answersLoaded&&selectedExamId)void writeAttempt({answers,order:shuffle.map(q=>q.id),optionOrder:Object.fromEntries(shuffle.map(q=>[q.id,q.choices.map(c=>c.id)]))},attemptKey).catch(()=>{/* storage may be disabled */});},[answers,shuffle,answersLoaded,attemptKey,selectedExamId]);
  const q=shuffle[current]??question;
  const timer=`${fmt(Math.floor(seconds/60))}:${fmt(seconds%60)}`;
  const done=async()=>{if(await submitExam())setShowSubmit(false);};
  return <div className="exam-shell">
    <div className="exam-top"><div><div className="eyebrow">Student panel · CS-204</div><h1>{examState==='submitted'?'Attempt submitted':examState==='lobby'&&!precheckExam?'Choose an examination':examTitle}</h1><div style={{fontSize:10,color:'#929c96'}}>Spring semester · Dr. Ananya Sharma</div></div>{examState==='active'&&<div className="timer-box"><span>TIME REMAINING</span><strong>{timer}</strong></div>}</div>
    {examState==='lobby'&&!precheckExam&&<section className="student-exam-catalog"><div className="panel-head"><div><div className="eyebrow">Available examinations</div><div className="panel-subtitle" style={{marginTop:6}}>Choose an exam to review its requirements and begin.</div></div></div>{examsLoading?<div className="panel catalog-empty">Loading published exams…</div>:exams.length===0?<div className="panel catalog-empty">No published exams are available right now.</div>:<div className="student-exam-grid">{exams.map(exam=><article className="panel student-exam-card" key={exam.id}><div><div className="eyebrow">Published examination</div><h2>{exam.title}</h2><p>{exam.description||'Read the instructions and complete the environment check before starting.'}</p></div><div className="student-exam-card-footer"><span>{exam.duration_minutes} minutes</span>{submittedExamIds.includes(exam.id)?<span className="student-exam-submitted" role="status">Submitted</span>:<button className="button primary" disabled={attemptsLoading} onClick={()=>{onSelectExam(exam.id);setPrecheckExamId(exam.id);}}>{attemptsLoading?'Checking…':'Start exam'}</button>}</div></article>)}</div>}</section>}
    {examState==='lobby'&&precheckExam&&<section className="panel lobby-card"><div className="panel-head"><div><div className="eyebrow">Before you begin</div><div className="panel-title" style={{fontSize:17,marginTop:6}}>{precheckExam.title}</div></div><button className="button" onClick={()=>setPrecheckExamId('')}>Back to examinations</button></div><h2 style={{font:'700 20px Manrope,sans-serif',margin:'14px 0 7px'}}>Complete your environment check</h2><p style={{fontSize:11,color:'#8a958f',lineHeight:1.6,marginTop:0}}>{questionsLoading?'Loading exam questions…':`This assessment has ${questionSet.length} questions and ${precheckExam.duration_minutes} minutes.`} Camera checks run locally. Screen sharing is required for this prototype’s screen monitoring demo.</p>
      <div className="lobby-check"><div className="check-circle">{cameraOn?'✓':'1'}</div><div style={{flex:1}}><strong>Camera & face check <span className="status" style={{padding:'4px 7px',marginLeft:5,color:cameraOn?'#32825a':'#9ba49e',background:cameraOn?'#edf7f0':'#f4f5f4'}}>{cameraOn?'Ready':'Required'}</span></strong><p>Grant camera access. Face detection runs on this device using MediaPipe. Video is not uploaded or recorded.</p></div><button className="button" onClick={startCamera}>{cameraOn?'Retry check':'Enable camera'}</button></div>
      {cameraError&&<div className="auth-error" role="alert" style={{marginTop:10}}>{cameraError}</div>}
      <div className="lobby-check"><div className="check-circle">{screenOn?'✓':'3'}</div><div style={{flex:1}}><strong>Screen monitoring <span className="status" style={{padding:'4px 7px',marginLeft:5,color:screenOn?'#32825a':'#9ba49e',background:screenOn?'#edf7f0':'#f4f5f4'}}>{screenOn?'Sharing':'Required'}</span></strong><p>Choose the exam tab or window in the browser prompt. The stream is processed in this browser and is not recorded.</p></div><button className="button" onClick={startScreen}>{screenOn?'Change source':'Share screen'}</button></div>
      {(cameraOn||screenOn)&&<div style={{display:'grid',gridTemplateColumns:cameraOn&&screenOn?'1fr 1fr':'1fr',gap:10,marginTop:14}}>{cameraOn&&<div><div style={{fontSize:9,color:'#86928a',marginBottom:5}}>CAMERA PREVIEW</div><video ref={videoRef} autoPlay muted playsInline className="monitor-preview"/></div>}{screenOn&&<div><div style={{fontSize:9,color:'#86928a',marginBottom:5}}>SHARED SCREEN PREVIEW</div><video ref={screenVideoRef} autoPlay muted playsInline className="monitor-preview"/></div>}</div>}
      <div className="security-note" style={{marginTop:14}}>By continuing, you allow this prototype to check face visibility, screen-share status and focus changes. These signals are not identity verification and do not automatically affect your score.</div>
      <div className="lobby-actions"><button className="button primary" disabled={!cameraOn||!screenOn||questionsLoading||questionSet.length===0} onClick={startExam}>Enter fullscreen & start exam →</button>{!full&&<button className="button" onClick={enterFullscreen}>Test fullscreen</button>}{full&&<button className="button" onClick={exitFullscreen}>Exit fullscreen test</button>}</div>
      {!questionsLoading&&questionSet.length===0&&<div className="auth-error" role="status" style={{marginTop:10}}>This exam has no questions available. Go back and choose another exam.</div>}
      {(!cameraOn||!screenOn)&&<div style={{fontSize:9,color:'#b07c38',marginTop:9}}>Enable the camera and screen share to start.</div>}
    </section>}
    {examState==='active'&&<>
      {!full&&<div className="full-screen-banner">Fullscreen was exited. Your attempt is still active; this event has been sent to the examiner review panel. <button className="text-action" onClick={enterFullscreen}>Return to fullscreen</button></div>}
      <video ref={videoRef} autoPlay muted playsInline style={{display:'none'}}/><video ref={screenVideoRef} autoPlay muted playsInline style={{display:'none'}}/>
      <div className="exam-layout"><section className="panel question-card"><div className="q-head"><span>QUESTION {current+1} OF {shuffle.length}</span><span>{q.subject}</span></div><h2>{q.text}</h2><div>{q.choices.map((option,i)=>{const selected=answers[q.id]===option.id;return <button key={option.id} className={`option ${selected?'chosen':''}`} onClick={()=>setAnswers(prev=>({...prev,[q.id]:option.id}))}><span className="option-key">{String.fromCharCode(65+i)}</span>{option.text}</button>;})}</div><div className="question-controls"><button className="button" disabled={current===0} onClick={()=>setCurrent(current-1)}>← Previous</button><div style={{display:'flex',gap:8}}><button className="button" onClick={()=>toggleMarked(q.id)}>{marked.includes(q.id)?'◆ Marked for review':'◇ Mark for review'}</button>{current<shuffle.length-1?<button className="button primary" onClick={()=>setCurrent(current+1)}>Next question →</button>:<button className="button primary" onClick={()=>setShowSubmit(true)}>Finish attempt</button>}</div></div></section>
      <aside className="exam-side"><section className="panel side-card"><h3>Question navigator</h3><div className="question-map">{shuffle.map((qItem,i)=><button key={qItem.id} className={`q-dot ${current===i?'current':''} ${answers[qItem.id]?'answered':''}`} onClick={()=>setCurrent(i)}>{i+1}</button>)}</div><div style={{fontSize:9,color:'#97a19a',marginTop:12}}>{answeredCount} answered · {marked.length} for review</div></section><section className="panel side-card"><h3>Environment checks</h3><div className="monitor-state"><span>Camera / face</span><b style={{color:'#38805b'}}>{faceCount===null?'Checking':faceCount===1?'1 face':faceCount===0?'No face':`${faceCount} faces`}</b></div><div className="monitor-state"><span>Screen sharing</span><b style={{color:screenOn?'#38805b':'#c87935'}}>{screenOn?'Active':'Stopped'}</b></div><div className="monitor-state"><span>Focus changes</span><b>{focusLost}</b></div><div style={{fontSize:8,color:'#9ba49e',marginTop:8,lineHeight:1.5}}>{detectorStatus}{objectCount>0?` · ${objectCount} visible object(s)`:''}</div></section><section className="panel side-card"><h3>Need help?</h3><p style={{fontSize:9,color:'#929d95',lineHeight:1.6,margin:'0 0 10px'}}>Your answers save in this browser during the prototype. Keep this tab open and connected.</p><button className="text-action" onClick={()=>notify('Exam support has been notified in the prototype.')}>Contact support →</button></section></aside></div>
    </>}
    {examState==='submitted'&&<section className="panel lobby-card" style={{textAlign:'center',padding:'42px 28px'}}><div style={{height:50,width:50,borderRadius:50,background:'#eaf5ee',color:'#28815b',display:'grid',placeItems:'center',fontSize:23,margin:'0 auto 17px'}}>✓</div><div className="eyebrow">Submission received</div><h2 style={{font:'700 21px Manrope,sans-serif',margin:'8px 0'}}>Your attempt is complete</h2><p style={{fontSize:11,color:'#8a958f',lineHeight:1.6}}>Your answers have been submitted. Score: {attemptResult?`${attemptResult.score} / ${attemptResult.total_questions}`:'Submitted for examiner review'}.</p><div style={{display:'flex',justifyContent:'center',gap:9,marginTop:20}}><button className="button" onClick={()=>{setExamState('lobby');setCurrent(0);setPrecheckExamId('');}}>Return to student panel</button></div></section>}
    {showSubmit&&<div className="modal-backdrop"><div className="modal"><h2>Submit your assessment?</h2><p>You’ve answered {answeredCount} of {shuffle.length} questions{shuffle.length-answeredCount?`. ${shuffle.length-answeredCount} question${shuffle.length-answeredCount===1?' is':'s are'} unanswered.`:'.'} Once submitted, you can’t change your answers.</p><div style={{display:'flex',justifyContent:'flex-end',gap:8}}><button className="button" onClick={()=>setShowSubmit(false)}>Keep working</button><button className="button primary" disabled={attemptSubmitting} onClick={()=>void done()}>{attemptSubmitting?'Submitting…':'Submit assessment'}</button></div></div></div>}
  </div>;
}




