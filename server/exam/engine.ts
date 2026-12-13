// Pure exam logic: question-set assembly, sanitising for the browser,
// grading and scoring. No I/O here so it is easy to test.

import { FULL_BANK, type BankQuestion } from './question-bank.js';

export const QUESTION_COUNT = 20;
export const ESSAY_COUNT = 4;
export const EXAM_DURATION_MS = 30 * 60 * 1000;
export const DEADLINE_GRACE_MS = 30 * 1000;
export const PASS_SCORE = 60;
export const FAST_ANSWER_MS = 2500;
export const FAST_ANSWER_PENALTY = 5;
export const REPEAT_WINDOW = 7;
export const REPEAT_MIN_ANSWERS = 10;

export type QuestionType = BankQuestion['type'];

/** Server-side question: includes the answer key. Never sent to the browser as-is. */
export interface StoredQuestion {
  id: number;
  type: QuestionType;
  category: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  essay: boolean;
  essayMinWords: number;
}

/** What the browser receives during the exam. */
export interface PublicQuestion {
  index: number;
  id: number;
  type: QuestionType;
  category: string;
  question: string;
  options: string[];      // empty for essay questions (the key is the reference answer)
  essay: boolean;
  essayMinWords: number;
}

export interface StoredAnswer {
  index: number;
  questionId: number;
  category: string;
  selectedOption: number;          // -1 for essay
  essayText?: string;
  isCorrect: boolean;
  gradedBy: 'key' | 'ai' | 'fallback' | 'admin' | 'timeout';
  timeSpentMs: number;             // measured by the server
  clientTimeSpentMs?: number;
}

export type Rng = () => number;

export function shuffle<T>(arr: T[], rng: Rng = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function wordCount(s: string): number {
  const t = s.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Same rule the browser used: 5..25 words, or 1 when the reference is tiny. */
export function essayMinWordsFor(reference: string): number {
  const ref = wordCount(reference);
  return ref <= 3 ? 1 : Math.max(5, Math.min(25, Math.floor(ref * 0.5)));
}

export const VALID_TYPES: QuestionType[] = ['multiple-choice', 'scenario', 'evm', 'visual', 'management'];

/** Validate a model-generated question; returns null when unusable. */
export function normaliseQuestion(raw: any): BankQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const options = Array.isArray(raw.options) ? raw.options.map((o: unknown) => String(o ?? '').trim()) : [];
  const correct = Number(raw.correctAnswer);
  const question = String(raw.question ?? '').trim();
  if (options.length !== 4 || options.some((o: string) => !o)) return null;
  if (new Set(options).size !== 4) return null;
  if (!Number.isInteger(correct) || correct < 0 || correct > 3) return null;
  if (question.length < 10) return null;
  const type = VALID_TYPES.includes(raw.type) ? raw.type : 'multiple-choice';
  return {
    id: 0,
    type,
    category: String(raw.category ?? 'General').trim().slice(0, 60) || 'General',
    question: question.slice(0, 1200),
    options: options.map((o: string) => o.slice(0, 600)),
    correctAnswer: correct,
    explanation: String(raw.explanation ?? '').trim().slice(0, 1200),
  };
}

/**
 * Build the attempt's question set: take `source` (AI) first, top up from the
 * bank, shuffle every question's options, then mark ESSAY_COUNT random
 * questions as essays.
 */
export function buildQuestionSet(source: BankQuestion[], rng: Rng = Math.random): StoredQuestion[] {
  const picked: BankQuestion[] = source.slice(0, QUESTION_COUNT);
  if (picked.length < QUESTION_COUNT) {
    const usedText = new Set(picked.map((q) => q.question));
    for (const q of shuffle(FULL_BANK, rng)) {
      if (picked.length >= QUESTION_COUNT) break;
      if (!usedText.has(q.question)) picked.push(q);
    }
  }
  const ordered = source.length >= QUESTION_COUNT ? picked : shuffle(picked, rng);
  const essayIdx = new Set(shuffle(ordered.map((_, i) => i), rng).slice(0, ESSAY_COUNT));
  return ordered.map((q, i) => {
    const order = shuffle(q.options.map((_, k) => k), rng);
    const options = order.map((k) => q.options[k]);
    const correctAnswer = order.indexOf(q.correctAnswer);
    return {
      id: i + 1,
      type: q.type,
      category: q.category,
      question: q.question,
      options,
      correctAnswer,
      explanation: q.explanation,
      essay: essayIdx.has(i),
      essayMinWords: essayMinWordsFor(options[correctAnswer]),
    };
  });
}

export function toPublic(qs: StoredQuestion[]): PublicQuestion[] {
  return qs.map((q, index) => ({
    index,
    id: q.id,
    type: q.type,
    category: q.category,
    question: q.question,
    options: q.essay ? [] : q.options,
    essay: q.essay,
    essayMinWords: q.essay ? q.essayMinWords : 0,
  }));
}

/** True when the last REPEAT_WINDOW answers all picked the same option (robotic pattern). */
export function isRepetitivePattern(answers: StoredAnswer[]): boolean {
  if (answers.length < REPEAT_MIN_ANSWERS) return false;
  const last = answers.slice(-REPEAT_WINDOW);
  const first = last[0].selectedOption;
  return first !== -1 && last.every((a) => a.selectedOption === first);
}

export function computeScore(answers: StoredAnswer[], total: number): number {
  if (total <= 0) return 0;
  return Math.round((answers.filter((a) => a.isCorrect).length / total) * 100);
}

/** Penalty per client-reported event type (phase 1 keeps the old weights). */
export const EVENT_PENALTIES: Record<string, number> = {
  tab_hidden: 25,
  copy: 10,
  paste: 10,
  context_menu: 0,
};

export function clampIntegrity(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

export interface ReviewItem {
  index: number;
  category: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  essay: boolean;
  selectedOption: number | null;
  essayText: string | null;
  isCorrect: boolean;
  answered: boolean;
}

export function buildReview(qs: StoredQuestion[], answers: StoredAnswer[]): ReviewItem[] {
  return qs.map((q, index) => {
    const a = answers.find((x) => x.index === index);
    return {
      index,
      category: q.category,
      question: q.question,
      options: q.options,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      essay: q.essay,
      selectedOption: a ? a.selectedOption : null,
      essayText: a?.essayText ?? null,
      isCorrect: !!a?.isCorrect,
      answered: !!a,
    };
  });
}
