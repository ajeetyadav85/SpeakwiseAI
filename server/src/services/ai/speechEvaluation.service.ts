import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export interface EvaluatedScoreResult {
  overallScore: number;
  rating: 'Excellent' | 'Good' | 'Average' | 'Needs Work';
  grammarScore: number;
  fluencyScore: number;
  vocabularyScore: number;
  confidenceScore: number;
  summary: string;
  strengths: string[];
  areasForImprovement: string[];
  drillTitle: string;
  drillInstructions: string;
  wordCount: number;
  detectedWpm: number;
  fillerCount: number;
  rephrasedSuggestions?: {
    originalText: string;
    improvedText: string;
    reasoning: string;
  }[];
  pronunciationAnalysis?: {
    overallPronunciationScore: number;
    phonemicAccuracyScore: number;
    intonationScore: number;
    rhythmScore: number;
    mispronouncedWords: any[];
    phoneticExercises: any[];
    isEstimated: boolean;
  };
}

export interface SpeechEvaluationInput {
  transcript: string;
  durationSeconds: number;
  topicTitle: string;
  topicCategory?: string;
  wordConfidenceMap?: Record<string, number>;
}

export type ServerEvaluationResult =
  | { status: 'SUCCESS'; evaluation: EvaluatedScoreResult; provider: 'gemini' | 'groq' }
  | { status: 'TOO_SHORT'; wordCount: number; message: string }
  | { status: 'ERROR'; error: string };

const GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
];
const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];

function buildEvaluationPrompt(params: {
  topicTitle: string;
  topicCategory: string;
  transcript: string;
  durationSeconds: number;
  wordCount: number;
  calculatedWpm: number;
  wordConfidenceMap?: Record<string, number>;
}): string {
  const { topicTitle, topicCategory, transcript, durationSeconds, wordCount, calculatedWpm, wordConfidenceMap } = params;

  let confidenceNotice = '';
  if (wordConfidenceMap && Object.keys(wordConfidenceMap).length > 0) {
    const lowConfidenceWords = Object.entries(wordConfidenceMap)
      .filter(([, conf]) => conf < 0.85)
      .map(([w, c]) => `"${w}" (recognition confidence: ${Math.round(c * 100)}%)`);
    if (lowConfidenceWords.length > 0) {
      confidenceNotice = `Speech Recognition flags lower acoustic confidence on: ${lowConfidenceWords.join(', ')}. Pay special attention to these in the pronunciation analysis.`;
    }
  }

  return `You are an expert speech evaluator and public speaking coach for SpeakWise AI.
Analyze the user's spoken transcript against the given speech topic.

Topic: "${topicTitle}" (Category: ${topicCategory})
Speaking Duration: ${durationSeconds} seconds
Total Words Spoken: ${wordCount}
Pacing: ${calculatedWpm} WPM
User Spoken Transcript: "${transcript}"
${confidenceNotice}

Evaluation Guidelines:
1. Evaluate strictly based on the words the user actually spoke. Do not assume content that was not spoken.
2. Grammar: Check sentence completeness, subject-verb agreement, and phrasing (0-100).
3. Fluency: Check pacing cadence, natural phrasing, flow, and disfluency control (0-100).
4. Vocabulary: Check lexical variety, word sophistication, and relevance to the topic (0-100).
5. Confidence: Check assertiveness, conviction, and absence of excessive hesitation (0-100).
6. Overall Score: Weighted average of the metrics (0-100).
7. Rating: "Excellent" (85-100), "Good" (75-84), "Average" (60-74), or "Needs Work" (<60).
8. Rephrased Suggestions: Extract 1-2 actual sentences or phrases from what the user said, and show an improved executive version with reasoning.
9. Pronunciation & Phonetics: Identify 1-3 words from the transcript that may present phonetic or enunciation challenges based on what was said. Provide standard IPA phonetic representations, syllable breakdown with primary stress in caps, phonetic tips, and targeted phonetic exercises based on the sounds in their speech.

Respond strictly with valid JSON only (no markdown code blocks, no backticks):
{
  "overallScore": number,
  "rating": "Excellent" | "Good" | "Average" | "Needs Work",
  "grammarScore": number,
  "fluencyScore": number,
  "vocabularyScore": number,
  "confidenceScore": number,
  "summary": "1-2 sentence executive assessment directly referring to what was said",
  "strengths": ["1-2 specific strengths observed in their speech"],
  "areasForImprovement": ["1-2 actionable improvement points based on actual errors or brevity"],
  "drillTitle": "Name of custom practice drill",
  "drillInstructions": "Step-by-step instruction for this drill",
  "rephrasedSuggestions": [
    {
      "originalText": "exact phrase from user transcript",
      "improvedText": "executive rephrased version",
      "reasoning": "why this improves rhetorical impact"
    }
  ],
  "pronunciationAnalysis": {
    "overallPronunciationScore": number,
    "phonemicAccuracyScore": number,
    "intonationScore": number,
    "rhythmScore": number,
    "mispronouncedWords": [
      {
        "word": "word from the transcript",
        "ipaExpected": "/.../",
        "ipaDetected": "/.../",
        "syllableBreakdown": "syl-LA-ble",
        "stressPattern": "Primary stress on X syllable",
        "issueType": "Vowel clarity / Syllable stress / Consonant articulation",
        "phoneticTip": "Specific mouth and tongue placement guidance",
        "practiceExercise": "Short sentence to practice"
      }
    ],
    "phoneticExercises": [
      {
        "title": "Exercise title",
        "targetSound": "Target sound",
        "phoneticSymbol": "IPA symbol",
        "instructions": "Practice instructions",
        "sampleSentences": ["Sentence 1", "Sentence 2"],
        "difficulty": "Beginner" | "Intermediate" | "Advanced"
      }
    ]
  }
}`;
}

function extractJsonObject(rawText: string): any {
  let cleanJson = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = cleanJson.indexOf('{');
  const lastBrace = cleanJson.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleanJson = cleanJson.substring(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleanJson);
}

function clampScore(value: unknown, fallback = 70): number {
  const num = typeof value === 'number' ? value : Number(value);
  const safe = Number.isFinite(num) ? num : fallback;
  return Math.max(10, Math.min(99, Math.round(safe)));
}

function normalizeParsedEvaluation(
  parsed: any,
  transcript: string,
  wordCount: number,
  calculatedWpm: number
): EvaluatedScoreResult {
  const overall = clampScore(parsed.overallScore, 70);
  const grammar = clampScore(parsed.grammarScore, 70);
  const fluency = clampScore(parsed.fluencyScore, 70);
  const vocabulary = clampScore(parsed.vocabularyScore, 70);
  const confidence = clampScore(parsed.confidenceScore, 70);

  const validRatings = ['Excellent', 'Good', 'Average', 'Needs Work'] as const;
  const rating: EvaluatedScoreResult['rating'] = validRatings.includes(parsed.rating)
    ? parsed.rating
    : overall >= 85
    ? 'Excellent'
    : overall >= 75
    ? 'Good'
    : overall >= 60
    ? 'Average'
    : 'Needs Work';

  const fillerMatches = transcript.match(/\b(um|uh|erm|like|you know|basically|actually)\b/gi);
  const fillerCount = fillerMatches ? fillerMatches.length : 0;

  let pronunciationData: EvaluatedScoreResult['pronunciationAnalysis'];
  if (parsed.pronunciationAnalysis && Array.isArray(parsed.pronunciationAnalysis.mispronouncedWords)) {
    pronunciationData = {
      overallPronunciationScore: clampScore(parsed.pronunciationAnalysis.overallPronunciationScore, grammar),
      phonemicAccuracyScore: clampScore(parsed.pronunciationAnalysis.phonemicAccuracyScore, grammar),
      intonationScore: clampScore(parsed.pronunciationAnalysis.intonationScore, fluency),
      rhythmScore: clampScore(parsed.pronunciationAnalysis.rhythmScore, fluency),
      mispronouncedWords: parsed.pronunciationAnalysis.mispronouncedWords,
      phoneticExercises: Array.isArray(parsed.pronunciationAnalysis.phoneticExercises)
        ? parsed.pronunciationAnalysis.phoneticExercises
        : [],
      isEstimated: true,
    };
  }

  return {
    overallScore: overall,
    rating,
    grammarScore: grammar,
    fluencyScore: fluency,
    vocabularyScore: vocabulary,
    confidenceScore: confidence,
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : `Speech delivery evaluated at ${calculatedWpm} WPM across ${wordCount} words.`,
    strengths:
      Array.isArray(parsed.strengths) && parsed.strengths.length > 0
        ? parsed.strengths
        : [`Maintained an active speaking cadence of ${calculatedWpm} WPM.`],
    areasForImprovement:
      Array.isArray(parsed.areasForImprovement) && parsed.areasForImprovement.length > 0
        ? parsed.areasForImprovement
        : ['Expand descriptive vocabulary and reduce conversational pauses.'],
    drillTitle:
      typeof parsed.drillTitle === 'string' && parsed.drillTitle.trim()
        ? parsed.drillTitle.trim()
        : 'Cadence & Articulation Drill',
    drillInstructions:
      typeof parsed.drillInstructions === 'string' && parsed.drillInstructions.trim()
        ? parsed.drillInstructions.trim()
        : 'Practice delivering this topic using deliberate 2-second transitions between key arguments.',
    wordCount,
    detectedWpm: calculatedWpm,
    fillerCount,
    rephrasedSuggestions: Array.isArray(parsed.rephrasedSuggestions) ? parsed.rephrasedSuggestions : undefined,
    pronunciationAnalysis: pronunciationData,
  };
}

export class ServerSpeechEvaluationService {
  /**
   * Evaluates a speech transcript using configured LLM providers (Gemini with Groq fallback).
   */
  public static async evaluateSpeech(input: SpeechEvaluationInput): Promise<ServerEvaluationResult> {
    const cleanTranscript = (input.transcript || '').trim();
    const words = cleanTranscript.length > 0 ? cleanTranscript.split(/\s+/).filter(Boolean) : [];
    const wordCount = words.length;

    if (wordCount < 10) {
      return {
        status: 'TOO_SHORT',
        wordCount,
        message: 'Not enough speech detected. Please speak for at least 10 words to generate an accurate speech evaluation.',
      };
    }

    const actualDuration = Math.max(3, Number(input.durationSeconds) || 3);
    const calculatedWpm = Math.round(wordCount / (actualDuration / 60));
    const promptText = buildEvaluationPrompt({
      topicTitle: input.topicTitle || 'General Speaking Practice',
      topicCategory: input.topicCategory || 'General',
      transcript: cleanTranscript,
      durationSeconds: actualDuration,
      wordCount,
      calculatedWpm,
      wordConfidenceMap: input.wordConfidenceMap,
    });

    const errors: string[] = [];

    // 1. Try Google Gemini if configured
    const geminiKey = (env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
    if (geminiKey.length > 10 && !geminiKey.includes('xxxx')) {
      for (const model of GEMINI_MODELS) {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`;
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptText }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.3,
              },
            }),
          });

          const data: any = await response.json().catch(() => ({}));
          if (!response.ok || data?.error) {
            const errMsg = data?.error?.message || `HTTP ${response.status}`;
            errors.push(`Gemini (${model}): ${errMsg}`);
            logger.warn(`[SpeechEvaluation] Gemini ${model} failed (${response.status}): ${errMsg}`);
            // Key-level auth/permission failures won't succeed on other models; move to fallback provider immediately
            if (response.status === 401 || response.status === 403) {
              break;
            }
            continue;
          }

          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!rawText) {
            errors.push(`Gemini (${model}): empty response`);
            continue;
          }

          const parsed = extractJsonObject(rawText);
          const evaluation = normalizeParsedEvaluation(parsed, cleanTranscript, wordCount, calculatedWpm);
          return { status: 'SUCCESS', evaluation, provider: 'gemini' };
        } catch (err: any) {
          const msg = err?.message || 'Unknown Gemini error';
          errors.push(`Gemini (${model}): ${msg}`);
          logger.warn(`[SpeechEvaluation] Gemini ${model} exception: ${msg}`);
        }
      }
    }

    // 2. Try Groq API fallback if configured
    const groqKey = (env.GROQ_API_KEY || process.env.GROQ_API_KEY || '').trim();
    if (groqKey.length > 10 && !groqKey.includes('xxxx')) {
      for (const model of GROQ_MODELS) {
        try {
          const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${groqKey}`,
            },
            body: JSON.stringify({
              model,
              messages: [
                {
                  role: 'system',
                  content: 'You are an expert public speaking coach. Return strictly valid JSON matching the requested schema.',
                },
                { role: 'user', content: promptText },
              ],
              response_format: { type: 'json_object' },
              temperature: 0.3,
              max_tokens: 2048,
            }),
          });

          const data: any = await response.json().catch(() => ({}));
          if (!response.ok || data?.error) {
            const errMsg = data?.error?.message || `HTTP ${response.status}`;
            errors.push(`Groq (${model}): ${errMsg}`);
            logger.warn(`[SpeechEvaluation] Groq ${model} failed (${response.status}): ${errMsg}`);
            if (response.status === 401 || response.status === 403) {
              break;
            }
            continue;
          }

          const rawText = data?.choices?.[0]?.message?.content;
          if (!rawText) {
            errors.push(`Groq (${model}): empty response`);
            continue;
          }

          const parsed = extractJsonObject(rawText);
          const evaluation = normalizeParsedEvaluation(parsed, cleanTranscript, wordCount, calculatedWpm);
          return { status: 'SUCCESS', evaluation, provider: 'groq' };
        } catch (err: any) {
          const msg = err?.message || 'Unknown Groq error';
          errors.push(`Groq (${model}): ${msg}`);
          logger.warn(`[SpeechEvaluation] Groq ${model} exception: ${msg}`);
        }
      }
    }

    const detail = errors.length > 0 ? errors[errors.length - 1] : 'No AI provider API key is configured.';
    logger.error(`[SpeechEvaluation] All providers failed: ${errors.join(' | ')}`);
    return {
      status: 'ERROR',
      error: `Speech evaluation failed (${detail}). Please retry.`,
    };
  }
}

