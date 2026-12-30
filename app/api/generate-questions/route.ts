import { NextResponse } from 'next/server';

type GeneratedQuestion = { subject: string; prompt: string; options: string[]; correct_index: number; explanation: string };

export async function POST(request: Request) {
  const apiKey = process.env.NVIDIA_API_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!apiKey) return NextResponse.json({ error: 'AI generation needs NVIDIA_API_KEY in .env.local (and the Vercel environment settings).' }, { status: 503 });
  if (!supabaseUrl || !publishableKey) return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });

  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return NextResponse.json({ error: 'Sign in as an examiner to generate questions.' }, { status: 401 });

  const userResponse = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: publishableKey, Authorization: authorization },
    cache: 'no-store',
  });
  if (!userResponse.ok) return NextResponse.json({ error: 'Your sign-in expired. Sign in again and retry.' }, { status: 401 });
  const user = await userResponse.json();
  const roleResponse = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(user.id)}`, {
    headers: { apikey: publishableKey, Authorization: authorization },
    cache: 'no-store',
  });
  const profiles = roleResponse.ok ? await roleResponse.json() : [];
  if (profiles[0]?.role !== 'examiner' && profiles[0]?.role !== 'admin') return NextResponse.json({ error: 'Only examiner and admin accounts can generate questions.' }, { status: 403 });

  let body: { topic?: unknown; count?: unknown; difficulty?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Send a topic and question count.' }, { status: 400 }); }
  const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 300) : '';
  const count = typeof body.count === 'number' ? Math.max(1, Math.min(10, Math.floor(body.count))) : 5;
  const difficulty = body.difficulty === 'easy' || body.difficulty === 'hard' ? body.difficulty : 'medium';
  if (!topic) return NextResponse.json({ error: 'Enter a topic before generating questions.' }, { status: 400 });

  const schema = {
    type: 'object', additionalProperties: false, required: ['questions'],
    properties: { questions: { type: 'array', minItems: count, maxItems: count, items: {
      type: 'object', additionalProperties: false,
      required: ['subject', 'prompt', 'options', 'correct_index', 'explanation'],
      properties: {
        subject: { type: 'string' }, prompt: { type: 'string' },
        options: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'string' } },
        correct_index: { type: 'integer', minimum: 0, maximum: 3 }, explanation: { type: 'string' },
      },
    } } },
  };
  let response: Response;
  try {
    response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        model: process.env.NVIDIA_QUESTION_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b',
        messages: [
          { role: 'system', content: 'Write original, accurate multiple-choice examination questions. Return only valid JSON matching the requested schema. The correct_index is zero-based. Make distractors plausible and make exactly one option correct.' },
          { role: 'user', content: `Create ${count} ${difficulty}-difficulty multiple-choice questions about: ${topic}. Each question must have exactly four options. Return an object with a questions array; every item must include subject, prompt, options (exactly four strings), correct_index (integer 0-3), and explanation. Schema: ${JSON.stringify(schema)}` },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'exam_questions', strict: true, schema } },
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0.2,
        max_tokens: 6000,
        stream: false,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return NextResponse.json({ error: timedOut
      ? 'NVIDIA did not respond within 45 seconds. Check the NVIDIA API key and model availability, then retry.'
      : 'Could not connect to NVIDIA question generation. Check the server network connection and retry.' }, { status: 502 });
  }
  const responseText = await response.text().catch(() => '');
  let result: { error?: { message?: string }; choices?: { finish_reason?: string; message?: { content?: unknown } }[] } = {};
  try { result = responseText ? JSON.parse(responseText) : {}; } catch {
    return NextResponse.json({ error: `NVIDIA returned an unreadable response (HTTP ${response.status}). Try again or check the model setting.` }, { status: 502 });
  }
  if (!response.ok) return NextResponse.json({ error: result.error?.message || `NVIDIA question generation failed (HTTP ${response.status}). Check the API key and model setting.` }, { status: 502 });
  const output = result.choices?.[0]?.message?.content;
  const outputText = typeof output === 'string' ? output : Array.isArray(output) ? output.map(part => typeof part === 'object' && part && 'text' in part ? String(part.text) : '').join('') : '';
  if (!outputText.trim()) return NextResponse.json({ error: `NVIDIA returned no question text${result.choices?.[0]?.finish_reason ? ` (${result.choices[0].finish_reason})` : ''}. Try again or choose another model.` }, { status: 502 });
  try {
    const cleanText = outputText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const parsed = JSON.parse(cleanText) as { questions?: GeneratedQuestion[] };
    if (!Array.isArray(parsed.questions) || parsed.questions.length !== count || parsed.questions.some(q =>
      !q || typeof q.prompt !== 'string' || !q.prompt.trim() || !Array.isArray(q.options) || q.options.length !== 4 || q.options.some(option => typeof option !== 'string' || !option.trim()) || !Number.isInteger(q.correct_index) || q.correct_index < 0 || q.correct_index > 3
    )) throw new Error('Invalid question set');
    return NextResponse.json({ questions: parsed.questions });
  } catch {
    return NextResponse.json({ error: 'NVIDIA returned incomplete question data. Reduce the question count or choose another model, then retry.' }, { status: 502 });
  }
}
