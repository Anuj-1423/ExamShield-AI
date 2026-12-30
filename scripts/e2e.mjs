import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = 'http://localhost:3000';
const supabase = 'https://szclgmkakpndwqwzmlxh.supabase.co';
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const results = [];

async function check(name, work) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const page = await context.newPage();
  try {
    await work(page, context);
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.error(`FAIL ${name}: ${error instanceof Error ? error.message : error}`);
  } finally {
    await context.close();
  }
}

async function mockRoleLogin(page, role, email = `${role.toLowerCase()}@example.test`) {
  const publishedExam = { id: 'sample-exam', owner_id: 'id-Examiner', title: 'Data Structures & Algorithms', description: 'CS-204', duration_minutes: 30, status: 'published', created_at: '2026-12-30T10:00:00.000Z' };
  const secondPublishedExam = { id: 'network-exam', owner_id: 'id-Examiner', title: 'Computer Networks', description: 'CN-205', duration_minutes: 45, status: 'published', created_at: '2026-12-31T10:00:00.000Z' };
  let createdExam = null;
  let submittedExamIds = [];
  const questions = [
    { id:'q-01', position:1, subject:'Data structures', prompt:'Which data structure follows LIFO?', options:['Queue','Stack','Linked list','Binary tree'] },
    { id:'q-02', position:2, subject:'Data structures', prompt:'What is BST search complexity?', options:['O(1)','O(log n)','O(n)','O(n log n)'] },
    { id:'q-03', position:3, subject:'Algorithms', prompt:'Which algorithm finds shortest paths?', options:['Kruskal','Dijkstra','DFS','Binary search'] },
    { id:'q-04', position:4, subject:'Databases', prompt:'Which clause filters groups?', options:['WHERE','ORDER BY','HAVING','LIMIT'] },
    { id:'q-05', position:5, subject:'Operating systems', prompt:'Which is a deadlock condition?', options:['Preemption','Circular wait','Shared access','Time slicing'] },
  ];
  await page.route(`${supabase}/auth/v1/token?grant_type=password`, route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user: { id: `id-${role}`, email } }),
  }));
  await page.route(`${supabase}/auth/v1/user`, route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ id: `id-${role}`, email }),
  }));
  await page.route(`${supabase}/rest/v1/profiles?*`, route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify([{ role: role.toLowerCase() }]),
  }));
  await page.route(`${supabase}/rest/v1/exams?*`, async route => {
    const request=route.request();
    if(request.method()==='POST'){
      const payload=JSON.parse(request.postData()||'{}');createdExam={...payload,id:`draft-${role}`,created_at:'2026-12-30T11:00:00.000Z'};
      await route.fulfill({status:201,contentType:'application/json',body:JSON.stringify([createdExam])});return;
    }
    if(request.method()==='PATCH'){const patch=JSON.parse(request.postData()||'{}');if(createdExam)createdExam={...createdExam,...patch};await route.fulfill({status:204,body:''});return;}
    const url=new URL(request.url());
    const requestedId=url.searchParams.get('id')?.replace(/^eq\./,'');
    const publishedExams=[publishedExam,secondPublishedExam];
    const rows=requestedId?(createdExam&&requestedId===createdExam.id?[createdExam]:[publishedExams.find(exam=>exam.id===requestedId)||publishedExam]):role==='Student'?publishedExams:[createdExam,...publishedExams].filter(Boolean);
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(rows)});
  });
  await page.route(`${supabase}/rest/v1/exam_questions?*`, async route => {
    if(route.request().method()==='POST'){
      const payload=JSON.parse(route.request().postData()||'[]');
      await route.fulfill({status:201,contentType:'application/json',body:JSON.stringify(payload.map((q,index)=>({id:`saved-q-${index+1}`})))});return;
    }
    if(route.request().method()==='DELETE'){await route.fulfill({status:204,body:''});return;}
    const url=new URL(route.request().url());
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(['eq.sample-exam','eq.network-exam'].includes(url.searchParams.get('exam_id')||'')?questions:[])});
  });
  await page.route(`${supabase}/rest/v1/exam_answer_keys*`, async route => {
    if(route.request().method()==='POST'){await route.fulfill({status:201,contentType:'application/json',body:'[]'});return;}
    await route.fulfill({status:200,contentType:'application/json',body:'[]'});
  });
  await page.route(`${supabase}/rest/v1/exam_attempts?*`, route => route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(role==='Student'?submittedExamIds.map(exam_id=>({exam_id})):[])}));
  await page.route(`${supabase}/rest/v1/exam_attempt_answers?*`, route => route.fulfill({status:200,contentType:'application/json',body:'[]'}));
  await page.route(`${supabase}/rest/v1/rpc/submit_exam`, async route => {
    const payload=JSON.parse(route.request().postData()||'{}');
    if(payload.p_exam_id&&!submittedExamIds.includes(payload.p_exam_id))submittedExamIds.push(payload.p_exam_id);
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:'attempt-1',score:3,total_questions:5})});
  });
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Sign in to continue' }).waitFor();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill('Prototype-password-123');
  await page.locator('.auth-form').getByRole('button', { name: 'Sign in', exact: true }).click();
}

await check('registration screen layout, student signup, and registration success', async page => {
  let requestBody;
  let sessionUserRequests=0;
  await page.route(`${supabase}/auth/v1/user`, route => { sessionUserRequests++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'new-student', email: 'student@example.test' }) }); });
  await page.route(`${supabase}/auth/v1/signup`, async route => {
    requestBody = JSON.parse(route.request().postData() || '{}');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: 'signup-access', refresh_token: 'signup-refresh', expires_in: 3600, user: { id: 'new-student', email: requestBody.email } }) });
  });
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Sign in to continue' }).waitFor();
  assert.equal(await page.locator('.auth-hero').isVisible(), true);
  assert.equal((await page.request.get(`${origin}/exam-auth-hero.png`)).status(), 200);
  await page.getByRole('button', { name: 'Create account', exact: true }).first().click();
  await page.getByLabel('Full name').fill('Student Example');
  await page.getByLabel('Email address').fill('student@example.test');
  await page.getByLabel('Password').fill('Student-password-123');
  await page.getByRole('button', { name: 'Create account', exact: true }).last().click();
  await page.getByRole('heading', { name: 'Sign in to continue' }).waitFor();
  await page.getByText('Account created. Sign in with your new credentials.', { exact: true }).waitFor();
  assert.equal(await page.locator('.main-area').count(),0,'Signup must not open a role workspace.');
  assert.equal(sessionUserRequests,0,'Signup must not consume its returned session.');
  assert.equal(requestBody.data.role, 'student');
  assert.equal(requestBody.data.full_name, 'Student Example');
});

await check('examiner can register without an invitation and sends the selected role', async page => {
  let requestBody;
  await page.route(`${supabase}/auth/v1/signup`, async route => {
    requestBody = JSON.parse(route.request().postData() || '{}');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'new-examiner', email: requestBody.email }, session: null }) });
  });
  await page.goto(origin);
  await page.getByRole('button', { name: 'Create account', exact: true }).first().click();
  await page.getByLabel('Full name').fill('Examiner Example');
  await page.getByLabel('Choose your role').selectOption('Examiner');
  await page.getByLabel('Email address').fill('examiner@example.test');
  await page.getByLabel('Password').fill('Examiner-password-123');
  await page.getByRole('button', { name: 'Create account', exact: true }).last().click();
  await page.getByText('Account created. Check your email', { exact: false }).waitFor();
  assert.equal(requestBody.data.role, 'examiner');
  assert.equal('invite_code' in requestBody.data, false);
});

await check('admin can register without an invitation and sends the selected role', async page => {
  let requestBody;
  await page.route(`${supabase}/auth/v1/signup`, async route => {
    requestBody = JSON.parse(route.request().postData() || '{}');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'new-admin', email: requestBody.email }, session: null }) });
  });
  await page.goto(origin);
  await page.getByRole('button', { name: 'Create account', exact: true }).first().click();
  await page.getByLabel('Full name').fill('Admin Example');
  await page.getByLabel('Choose your role').selectOption('Admin');
  await page.getByLabel('Email address').fill('admin@example.test');
  await page.getByLabel('Password').fill('Admin-password-123');
  await page.getByRole('button', { name: 'Create account', exact: true }).last().click();
  await page.getByText('Account created. Check your email', { exact: false }).waitFor();
  assert.equal(requestBody.data.role, 'admin');
  assert.equal('invite_code' in requestBody.data, false);
});

await check('a short password is blocked by browser validation', async page => {
  await page.goto(origin);
  await page.getByRole('button', { name: 'Create account', exact: true }).first().click();
  await page.getByLabel('Full name').fill('Short Password');
  await page.getByLabel('Email address').fill('short@example.test');
  await page.getByLabel('Password').fill('short');
  const invalid = await page.getByLabel('Password').evaluate(input => !input.checkValidity());
  assert.equal(invalid, true);
});

await check('sign-in rejects bad credentials and never opens a panel', async page => {
  await page.route(`${supabase}/auth/v1/token?grant_type=password`, route => route.fulfill({
    status: 400, contentType: 'application/json', body: JSON.stringify({ msg: 'Invalid login credentials' }),
  }));
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Sign in to continue' }).waitFor();
  await page.getByLabel('Email address').fill('nobody@example.test');
  await page.getByLabel('Password').fill('wrong-password');
  await page.locator('.auth-form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByText('Invalid login credentials').waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Sign in to continue' }).isVisible(), true);
});

await check('an existing signed-in account without a profile opens as Student', async page => {
  await page.route(`${supabase}/auth/v1/token?grant_type=password`, route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user: { id: 'unassigned', email: 'unassigned@example.test' } }),
  }));
  await page.route(`${supabase}/auth/v1/user`, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'unassigned', email: 'unassigned@example.test' }) }));
  await page.route(`${supabase}/rest/v1/profiles?*`, route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route(`${supabase}/rest/v1/exams?*`, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id:'sample-exam',owner_id:'examiner-id',title:'Data Structures & Algorithms',description:'CS-204',duration_minutes:30,status:'published',created_at:'2026-12-30T10:00:00Z' }]) }));
  await page.route(`${supabase}/rest/v1/exam_questions?*`, route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.goto(origin);
  await page.getByLabel('Email address').fill('unassigned@example.test');
  await page.getByLabel('Password').fill('Prototype-password-123');
  await page.locator('.auth-form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Data Structures & Algorithms' }).waitFor();
});

for (const role of ['Examiner', 'Admin']) {
  await check(`${role} login opens only its assigned workspace and supports logout`, async page => {
    page.on('response',async response=>{if(response.status()>=400)console.log(`HTTP ${response.status()} ${response.url()} ${(await response.text().catch(()=>'' )).slice(0,160)}`);});
    await mockRoleLogin(page, role);
    await page.locator('.main-area').getByText(`${role} account`, { exact: true }).waitFor();
    if (role === 'Examiner') {
      await page.getByRole('heading', { name: 'Good morning, Dr. Ananya' }).waitFor();
      await page.getByRole('button', { name: /New examination/ }).click();
      await page.getByRole('heading', { name: 'Create an examination' }).waitFor();
      await page.getByPlaceholder('e.g. Introduction to databases').fill('Browser test exam');
      await page.getByRole('button', { name: 'Create draft' }).click();
      await page.getByText('Browser test exam').waitFor();
      await page.route('**/api/generate-questions', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ questions: [{ subject: 'Binary search', prompt: 'Which property makes binary search efficient?', options: ['It checks every value', 'It halves the sorted search range', 'It sorts the data first', 'It uses a hash table'], correct_index: 1, explanation: 'Each comparison removes about half of the remaining sorted range.' }] }) }));
      await page.getByRole('button', { name: 'Generate with AI' }).click();
      await page.getByText('Questions (1)').waitFor();
      const generatedPrompt = page.locator('input[placeholder="Write your question"]');
      await generatedPrompt.waitFor();
      assert.equal(await generatedPrompt.inputValue(), 'Which property makes binary search efficient?');
      await page.getByRole('button', { name: /Add question manually/ }).click();
      const manualQuestion = page.locator('.builder-question').nth(1);
      await manualQuestion.getByPlaceholder('Write your question').fill('Which answer is correct?');
      await manualQuestion.getByPlaceholder('Option 1').fill('Incorrect option');
      await manualQuestion.getByPlaceholder('Option 2').fill('Correct option');
      await manualQuestion.getByPlaceholder('Option 3').fill('Another option');
      await manualQuestion.getByPlaceholder('Option 4').fill('Last option');
      await manualQuestion.locator('input[name="correct-1"]').nth(1).check();
      await page.getByRole('button', { name: 'Save draft', exact: true }).click();
      await page.getByText('Questions (2)').waitFor();
      await page.getByRole('button', { name: 'Publish exam' }).click();
      try { await page.getByRole('row').filter({hasText:'Browser test exam'}).getByText('Published',{exact:true}).waitFor({timeout:20000}); }
      catch { throw new Error(`Publish did not return to the list. Alert: ${(await page.getByRole('alert').allTextContents()).join(' | ')}. Page: ${(await page.locator('.main-area').innerText()).slice(0,1200)}`); }
    } else {
      await page.getByRole('heading', { name: 'Platform overview' }).waitFor();
      await page.getByText('Role access').waitFor();
    }
    await page.reload();
    await page.locator('.main-area').getByText(`${role} account`, { exact: true }).waitFor();
    if (role === 'Examiner') {
      await page.locator('.sidebar').getByRole('button', { name: /Examinations/ }).click();
      await page.getByText('All examinations', { exact: true }).waitFor();
      await page.locator('.sidebar').getByRole('button', { name: /Live monitoring/ }).click();
      await page.getByRole('heading', { name: 'Live exam monitoring' }).waitFor();
      await page.locator('.sidebar').getByRole('button', { name: /Results/ }).click();
      await page.getByRole('heading', { name: 'Results & analytics' }).waitFor();
      await page.getByRole('button', { name: 'Help & support' }).click();
      await page.getByText('Help centre is available in the full product.').waitFor();
    }
    if (role === 'Admin') {
      await page.locator('.sidebar').getByRole('button', { name: 'Administration' }).click();
      await page.getByText('Role access').waitFor();
      await page.locator('.sidebar').getByRole('button', { name: /Examinations/ }).click();
      await page.getByText('All examinations', { exact: true }).waitFor();
      await page.getByRole('button', { name: /View exam/ }).first().click();
      await page.getByText('Published question content is locked for this prototype.').waitFor();
      await page.getByRole('button', { name: 'Back' }).click();
      await page.locator('.sidebar').getByRole('button', { name: /Live monitoring/ }).click();
      await page.getByRole('heading', { name: 'Live exam monitoring' }).waitFor();
      await page.getByRole('button', { name: 'Clear prototype feed' }).click();
      assert.equal(await page.locator('.activity-list .activity').count(), 0);
      await page.locator('.sidebar').getByRole('button', { name: /Results/ }).click();
      await page.getByRole('heading', { name: 'Results & analytics' }).waitFor();
      await page.getByRole('button', { name: 'Help & support' }).click();
      await page.getByText('Help centre is available in the full product.').waitFor();
    }
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('heading', { name: 'Sign in to continue' }).waitFor();
  });
}

await check('timer expiry auto-submits the student attempt', async (page, context) => {
  await page.clock.install();
  await context.grantPermissions(['camera']);
  await context.addInitScript(() => {
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
    const cameraStream=canvas.captureStream(1);
    const screenStream=canvas.captureStream(1);
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => cameraStream });
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: async () => screenStream });
  });
  await page.route('https://storage.googleapis.com/mediapipe-models/**', route => route.abort());
  await mockRoleLogin(page, 'Student', 'timer@example.test');
  await page.locator('.student-exam-card').first().getByRole('button',{name:'Start exam'}).click();
  await page.getByRole('button', { name: 'Enable camera' }).click();
  await page.getByRole('button', { name: 'Share screen' }).click();
  await page.getByRole('button', { name: /Enter fullscreen & start exam/ }).click();
  await page.locator('.question-card h2').waitFor();
  await page.clock.runFor(30 * 60 * 1000);
  await page.getByText('Your attempt is complete').waitFor();
});

await check('camera denial explains site permissions and retry can connect', async (page, context) => {
  await context.grantPermissions(['camera']);
  await context.addInitScript(() => {
    let attempts=0;
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async constraints=>{
      if(attempts++===0)throw new DOMException('Camera blocked','NotAllowedError');
      const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;return canvas.captureStream(1);
    }});
  });
  await mockRoleLogin(page,'Student','camera-retry@example.test');
  await page.locator('.student-exam-card').first().getByRole('button',{name:'Start exam'}).click();
  await page.getByRole('button',{name:'Enable camera'}).click();
  await page.getByRole('alert').getByText(/Allow Camera for localhost/).waitFor();
  await page.getByRole('button',{name:'Enable camera'}).click();
  await page.locator('.lobby-check').getByText('Ready',{exact:true}).waitFor();
});

await check('student login, camera/screen precheck, question flow, IndexedDB autosave, and submission', async (page, context) => {
  const consoleErrors=[];
  page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
  await context.grantPermissions(['camera']);
  await context.addInitScript(() => {
    const fakeStream = () => { const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const ctx=canvas.getContext('2d');let frame=0;setInterval(()=>{if(ctx){ctx.fillStyle=frame++%2?'#202820':'#252d26';ctx.fillRect(0,0,640,480);}},100);return canvas.captureStream(5); };
    globalThis.__examCameraStream=fakeStream();
    globalThis.__examScreenStream=fakeStream();
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => globalThis.__examCameraStream });
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: async () => globalThis.__examScreenStream });
  });
  await mockRoleLogin(page, 'Student');
  await page.getByRole('heading', { name: 'Choose an examination' }).waitFor();
  await page.locator('.student-exam-card').nth(1).waitFor();
  assert.equal(await page.locator('.student-exam-card').count(),2,'Each published exam should have its own card.');
  await page.locator('.student-exam-card').nth(1).getByRole('button',{name:'Start exam'}).click();
  await page.getByRole('heading', { name: 'Computer Networks' }).waitFor();
  await page.getByRole('heading', { name: 'Complete your environment check' }).waitFor();
  assert.equal(await page.getByText('Microphone voice activity', { exact: false }).count(), 0);
  await page.getByRole('button', { name: 'Enable camera' }).click();
  try { await page.locator('.lobby-check').getByText('Ready', { exact: true }).waitFor({ timeout: 7000 }); }
  catch { throw new Error(`Camera precheck did not become ready: ${await page.locator('.toast').allTextContents()}`); }
  await page.getByRole('button', { name: 'Share screen' }).click();
  await page.getByText('Screen share connected', { exact: false }).waitFor();
  await page.getByRole('button', { name: /Enter fullscreen & start exam/ }).click();
  await page.locator('.question-card h2').waitFor();
  assert.match(await page.locator('.timer-box strong').innerText(), /^\d{2}:\d{2}$/);
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  await page.waitForFunction(() => /Face \+ object checks active|Face check active/.test(document.body.innerText), null, { timeout: 45000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.monitor-state')].some(row => row.textContent?.includes('Camera / face') && !row.textContent.includes('Checking')));
  assert.notEqual(await page.locator('.timer-box strong').innerText(),'30:00');
  const monitoringStatus=await page.locator('.exam-side').innerText();
  assert.match(monitoringStatus,/Face \+ object checks active/);
  assert.match(monitoringStatus,/Camera \/ face\s+(No face|1 face|\d+ faces)/);
  assert.match(monitoringStatus,/Screen sharing\s+Active/);
  await page.evaluate(() => globalThis.__examScreenStream.getVideoTracks()[0].dispatchEvent(new Event('ended')));
  await page.waitForFunction(() => [...document.querySelectorAll('.monitor-state')].some(row => row.textContent?.includes('Screen sharing') && row.textContent.includes('Stopped')));
  await page.evaluate(() => document.exitFullscreen());
  await page.getByText('Fullscreen was exited', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Return to fullscreen' }).click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForFunction(() => [...document.querySelectorAll('.monitor-state')].some(row => row.textContent?.includes('Focus changes') && row.textContent.includes('2')));
  const firstQuestion = await page.locator('.question-card h2').innerText();
  await page.locator('.option').first().click();
  await page.getByRole('button', { name: /Next question/ }).click();
  await page.waitForFunction(previous => document.querySelector('.question-card h2')?.textContent !== previous, firstQuestion);
  await page.getByRole('button', { name: /Mark for review/ }).click();
  await page.locator('.question-map .q-dot').nth(4).click();
  await page.getByRole('button', { name: 'Finish attempt' }).click();
  await page.getByRole('button', { name: 'Submit assessment' }).click();
  await page.getByText('Your attempt is complete').waitFor();
  await page.getByText('Score: 3 / 5').waitFor();
  await page.getByRole('button',{name:'Return to student panel'}).click();
  await page.locator('.student-exam-card').nth(1).getByRole('status').getByText('Submitted',{exact:true}).waitFor();
  assert.equal(await page.locator('.student-exam-card').nth(1).getByRole('button',{name:'Start exam'}).count(),0);
  await page.reload();
  await page.getByRole('heading',{name:'Choose an examination'}).waitFor();
  await page.locator('.student-exam-card').nth(1).getByRole('status').getByText('Submitted',{exact:true}).waitFor();
  assert.equal(consoleErrors.some(message=>message.includes('Created TensorFlow Lite XNNPACK delegate for CPU.')),false,consoleErrors.join(' | '));
  const record = await page.evaluate(() => new Promise(resolve => {
    const request = indexedDB.open('examflow-prototype', 1);
    request.onsuccess = () => { const db = request.result; const get = db.transaction('attempts').objectStore('attempts').get('id-Student-network-exam'); get.onsuccess = () => { resolve(get.result); db.close(); }; };
    request.onerror = () => resolve(null);
  }));
  assert.equal(Array.isArray(record?.order), true);
  assert.equal(record.order.length, 5);
  assert.equal(Object.keys(record.answers || {}).length, 1);
});

await check('examiner result review shows score and each selected versus correct answer', async page => {
  await mockRoleLogin(page,'Examiner','reviewer@example.test');
  await page.route(`${supabase}/rest/v1/exam_attempts?*`, route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:'attempt-review',exam_id:'sample-exam',student_email:'candidate@example.test',score:3,total_questions:5,submitted_at:'2026-12-30T11:00:00.000Z'}])}));
  await page.route(`${supabase}/rest/v1/exam_attempt_answers?*`, route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{question_id:'q-01',selected_option:'b',is_correct:true},{question_id:'q-02',selected_option:'a',is_correct:false}])}));
  await page.route(`${supabase}/rest/v1/exam_answer_keys*`, route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{question_id:'q-01',correct_option:'b',explanation:'A stack is LIFO.'},{question_id:'q-02',correct_option:'b',explanation:'Balanced BST search is logarithmic.'}])}));
  await page.locator('.sidebar').getByRole('button',{name:/Results/}).click();
  await page.getByText('candidate@example.test').waitFor();
  await page.getByText('3 / 5 (60%)').waitFor();
  await page.getByRole('button',{name:'Review answers'}).click();
  await page.getByText('Incorrect · Student chose A: O(1)').waitFor();
  await page.getByText('Correct answer: B: O(log n)').waitFor();
});

await browser.close();
const failed = results.filter(result => !result.ok).length;
console.log(`\n${results.length - failed}/${results.length} browser checks passed`);
if (failed) process.exitCode = 1;
