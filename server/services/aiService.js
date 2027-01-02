import Groq from 'groq-sdk';

const FALLBACK_ANALYSIS = Object.freeze({
  score: 50,
  burnout: 0,
  vibe: 'Unrated',
  briefing: 'AI analysis unavailable.',
  recommendation: 'Retry analysis when the AI provider is available.',
  degraded: true,
});

const FALLBACK_DIRECTIVE = 'Maintain a sustainable engineering pace.';

export function normalizeAiAnalysis(value = {}) {
  const numberInRange = (input, fallback) => {
    if (input === null || input === undefined || input === '') return fallback;
    const number = Number(input);
    return Number.isFinite(number) ? Math.max(0, Math.min(100, Math.round(number))) : fallback;
  };

  return {
    score: numberInRange(value.score, 50),
    burnout: numberInRange(value.burnout, 0),
    vibe: typeof value.vibe === 'string' && value.vibe.trim() ? value.vibe.trim().slice(0, 40) : 'Unrated',
    briefing: typeof value.briefing === 'string' && value.briefing.trim() ? value.briefing.trim().slice(0, 160) : 'Signal analyzed.',
    recommendation: typeof value.recommendation === 'string' && value.recommendation.trim()
      ? value.recommendation.trim().slice(0, 240)
      : 'Maintain a sustainable engineering pace.',
    degraded: false,
  };
}

let cachedGroqClient = null;
let cachedGroqKey = null;

function getGroqClient() {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedGroqClient || cachedGroqKey !== apiKey) {
    cachedGroqKey = apiKey;
    cachedGroqClient = new Groq({ apiKey });
  }
  return cachedGroqClient;
}

export async function analyzeCommitSentiment(commitMessage = '') {
  const groq = getGroqClient();
  if (!groq) return { ...FALLBACK_ANALYSIS };

  const systemPrompt = [
    'Analyze this Git commit message for tone only.',
    'Do not infer a developer medical or mental-health condition from commit text.',
    'Return JSON with score (0-100), burnout (0-100), vibe (one word),',
    'briefing (max 5 words), and recommendation (max 15 words).',
    'If evidence is insufficient, use neutral values.',
  ].join(' ');

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await groq.chat.completions.create({
        model: 'llama-3.1-8b-instant',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: String(commitMessage).slice(0, 5000) || 'EMPTY_SIGNAL' },
        ],
        response_format: { type: 'json_object' },
        max_tokens: 180,
      });
      const content = response.choices?.[0]?.message?.content;
      if (!content) return { ...FALLBACK_ANALYSIS };
      return normalizeAiAnalysis(JSON.parse(content));
    } catch (error) {
      if (error?.status === 429 && attempt === 0) {
        await sleep(2000);
        continue;
      }
      console.error('[AI] Commit analysis unavailable:', error?.message || 'Unknown error');
      return { ...FALLBACK_ANALYSIS };
    }
  }
  return { ...FALLBACK_ANALYSIS };
}

export async function generateExecutiveDirective(statsSummary) {
  const groq = getGroqClient();
  if (!groq) return FALLBACK_DIRECTIVE;

  try {
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [{
        role: 'system',
        content: 'Write one actionable engineering-workflow directive in 20 words or fewer. Do not make health diagnoses. Context: ' + String(statsSummary).slice(0, 2000),
      }],
      max_tokens: 60,
    });
    return response.choices?.[0]?.message?.content?.trim().slice(0, 240) || FALLBACK_DIRECTIVE;
  } catch {
    return FALLBACK_DIRECTIVE;
  }
}

export function chunkCommits(items, size) {
  if (!Array.isArray(items) || !Number.isInteger(size) || size < 1) {
    throw new TypeError('chunkCommits expects an array and a positive integer size.');
  }
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size)
  );
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
