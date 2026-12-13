import { describe, it, expect } from 'vitest';
import {
  buildQuestionSet, toPublic, isRepetitivePattern, computeScore, normaliseQuestion, essayMinWordsFor,
  buildReview, QUESTION_COUNT, ESSAY_COUNT, type StoredAnswer,
} from '../exam/engine';
import { FULL_BANK } from '../exam/question-bank';
import { heuristicEssayGrade } from '../exam/ai-tasks';
import { extractJson } from '../ai';

function seeded(seed = 42) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

const ans = (opt: number, i: number): StoredAnswer => ({
  index: i, questionId: i + 1, category: 'c', selectedOption: opt, isCorrect: false, gradedBy: 'key', timeSpentMs: 5000,
});

describe('exam engine', () => {
  it('builds 20 questions with 4 essays and keeps the right answer after shuffling options', () => {
    const qs = buildQuestionSet([], seeded());
    expect(qs).toHaveLength(QUESTION_COUNT);
    expect(qs.filter((q) => q.essay)).toHaveLength(ESSAY_COUNT);
    for (const q of qs) {
      const original = FULL_BANK.find((b) => b.question === q.question)!;
      expect(original).toBeTruthy();
      expect(q.options[q.correctAnswer]).toBe(original.options[original.correctAnswer]);
      expect([...q.options].sort()).toEqual([...original.options].sort());
    }
  });

  it('prefers AI questions and tops up from the bank', () => {
    const ai = Array.from({ length: 12 }, (_, i) => ({
      id: 0, type: 'scenario' as const, category: 'AI', question: `AI generated question number ${i}?`,
      options: ['a1', 'b1', 'c1', 'd1'], correctAnswer: i % 4, explanation: 'e',
    }));
    const qs = buildQuestionSet(ai, seeded(7));
    expect(qs).toHaveLength(QUESTION_COUNT);
    expect(qs.filter((q) => q.category === 'AI')).toHaveLength(12);
  });

  it('public questions never carry the answer key, and essays carry no options', () => {
    const pub = toPublic(buildQuestionSet([], seeded(3)));
    const json = JSON.stringify(pub);
    expect(json).not.toContain('correctAnswer');
    expect(json).not.toContain('explanation');
    for (const q of pub) {
      if (q.essay) { expect(q.options).toEqual([]); expect(q.essayMinWords).toBeGreaterThan(0); }
      else expect(q.options).toHaveLength(4);
    }
  });

  it('flags 7 identical picks after 10 answers, not before', () => {
    expect(isRepetitivePattern(Array.from({ length: 9 }, (_, i) => ans(2, i)))).toBe(false);
    expect(isRepetitivePattern(Array.from({ length: 10 }, (_, i) => ans(2, i)))).toBe(true);
    const mixed = Array.from({ length: 10 }, (_, i) => ans(i === 6 ? 1 : 2, i));
    expect(isRepetitivePattern(mixed)).toBe(false);
    const essays = Array.from({ length: 10 }, (_, i) => ans(-1, i));
    expect(isRepetitivePattern(essays)).toBe(false);
  });

  it('scores over the full question count (unanswered = wrong)', () => {
    const a = [ans(0, 0), ans(1, 1)].map((x) => ({ ...x, isCorrect: true }));
    expect(computeScore(a, 20)).toBe(10);
    expect(computeScore([], 20)).toBe(0);
  });

  it('rejects malformed model questions', () => {
    expect(normaliseQuestion({ question: 'Valid question text?', options: ['a', 'b', 'c', 'd'], correctAnswer: 2 })).toBeTruthy();
    expect(normaliseQuestion({ question: 'Valid question text?', options: ['a', 'b', 'c'], correctAnswer: 0 })).toBeNull();
    expect(normaliseQuestion({ question: 'Valid question text?', options: ['a', 'b', 'c', 'd'], correctAnswer: 4 })).toBeNull();
    expect(normaliseQuestion({ question: 'Valid question text?', options: ['a', 'a', 'c', 'd'], correctAnswer: 1 })).toBeNull();
    expect(normaliseQuestion(null)).toBeNull();
  });

  it('essay minimum words follows the reference length', () => {
    expect(essayMinWordsFor('PR -> Approvals -> PO')).toBe(5);
    expect(essayMinWordsFor('one two')).toBe(1);
    expect(essayMinWordsFor(Array(80).fill('w').join(' '))).toBe(25);
  });

  it('review exposes the key only as a post-exam artefact', () => {
    const qs = buildQuestionSet([], seeded(5));
    const review = buildReview(qs, [{ ...ans(qs[0].correctAnswer, 0), isCorrect: true }]);
    expect(review[0]).toMatchObject({ answered: true, isCorrect: true, correctAnswer: qs[0].correctAnswer });
    expect(review[1]).toMatchObject({ answered: false, isCorrect: false, selectedOption: null });
  });
});

describe('essay heuristic + JSON extraction', () => {
  it('needs real overlap with the reference', () => {
    const ref = 'عن طريق ربط الوثائق المرفوعة بصور الموقع الموثقة جغرافياً';
    expect(heuristicEssayGrade(ref, 'يتم ربط الوثائق المرفوعة مع صور الموقع الموثقة جغرافيا للتحقق', 5)).toBe(true);
    expect(heuristicEssayGrade(ref, 'لا أعرف الإجابة عن هذا السؤال الصعب جدا', 5)).toBe(false);
    expect(heuristicEssayGrade(ref, 'ربط', 5)).toBe(false);
  });

  it('extracts JSON from fenced or chatty replies', () => {
    expect(extractJson('```json\n{"correct": true}\n```')).toEqual({ correct: true });
    expect(extractJson('Sure! {"questions":[1,2]} hope this helps')).toEqual({ questions: [1, 2] });
    expect(() => extractJson('no json here')).toThrow();
  });
});
