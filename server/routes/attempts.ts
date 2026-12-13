// Server-side exam attempts. The server owns the question set and the answer
// key, grades every answer, measures answer time, applies the integrity rules
// and decides score/pass. The browser never sees a correct answer until the
// attempt is finished.

import { Router, type Request, type Response } from 'express';
import type { PoolClient } from 'pg';
import { requireAuth, requireAdmin } from '../middleware.js';
import type { Db } from '../db.js';
import type { AiClient } from '../ai.js';
import {
  buildQuestionSet, toPublic, isRepetitivePattern, computeScore, clampIntegrity, buildReview, wordCount,
  EVENT_PENALTIES, EXAM_DURATION_MS, DEADLINE_GRACE_MS, FAST_ANSWER_MS, FAST_ANSWER_PENALTY, PASS_SCORE,
  QUESTION_COUNT, type StoredQuestion, type StoredAnswer,
} from '../exam/engine.js';
import { generateQuestions, gradeEssay } from '../exam/ai-tasks.js';
import type { BankQuestion } from '../exam/question-bank.js';

export interface AttemptsCtx {
  db: Db;
  ai: AiClient;
  /** 'ai' (default) tries the AI first and tops up from the bank; 'bank' never calls the AI. */
  questionSource?: 'ai' | 'bank';
  now?: () => number;
  maxStartsPerHour?: number;
}

interface AttemptRow {
  id: number;
  user_id: number | null;
  user_email: string;
  user_name: string | null;
  user_photo: string | null;
  lang: 'ar' | 'en';
  status: 'in_progress' | 'completed' | 'terminated' | 'abandoned';
  questions: StoredQuestion[];
  answers: StoredAnswer[];
  current_index: number;
  last_served_at: Date;
  started_at: Date;
  deadline_at: Date;
  finished_at: Date | null;
  score: string | null;
  integrity_score: string;
  termination_reason: string | null;
  admin_override: boolean;
  assessment_id: number | null;
}

const ATTEMPT_COLS = `id::int AS id, user_id::int AS user_id, user_email, user_name, user_photo, lang, status,
  questions, answers, current_index, last_served_at, started_at, deadline_at, finished_at, score,
  integrity_score, termination_reason, admin_override, assessment_id::int AS assessment_id`;

export const TERMINATION_MESSAGES: Record<string, { ar: string; en: string }> = {
  repetitive_pattern: {
    ar: 'تم إنهاء الجلسة لاكتشاف نمط إجابات متكررة بطريقة آلية. يرجى تجنب التخمين العشوائي.',
    en: 'Session terminated due to repetitive robotic answer patterns. Avoid random guessing.',
  },
  client_rule: {
    ar: 'تم إنهاء الجلسة لمخالفة قواعد النزاهة.',
    en: 'Session terminated for breaking the integrity rules.',
  },
};

function parseId(v: unknown): number | null {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function attemptsRouter(ctx: AttemptsCtx) {
  const r = Router();
  const now = ctx.now ?? (() => Date.now());
  const maxStarts = ctx.maxStartsPerHour ?? 10;

  async function loadOwn(req: Request, res: Response, lock?: PoolClient): Promise<AttemptRow | null> {
    const id = parseId(req.params.id);
    if (!id) { res.status(404).json({ error: 'not_found' }); return null; }
    const sql = `SELECT ${ATTEMPT_COLS} FROM exam_attempts WHERE id = $1${lock ? ' FOR UPDATE' : ''}`;
    const { rows } = lock ? await lock.query(sql, [id]) : await ctx.db.q(sql, [id]);
    const row = rows[0] as AttemptRow | undefined;
    const me = parseInt(req.user!.userId, 10);
    if (!row || (row.user_id !== me && !req.user!.isAdmin)) { res.status(404).json({ error: 'not_found' }); return null; }
    return row;
  }

  async function addServerEvent(c: PoolClient, attemptId: number, type: string, penalty: number, detail: object) {
    await c.query(
      `INSERT INTO attempt_events (attempt_id, type, source, detail, penalty) VALUES ($1, $2, 'server', $3::jsonb, $4)`,
      [attemptId, type, JSON.stringify(detail), penalty],
    );
  }

  async function recomputeIntegrity(c: PoolClient, attemptId: number): Promise<number> {
    const { rows } = await c.query(`SELECT COALESCE(SUM(penalty), 0)::float AS p FROM attempt_events WHERE attempt_id = $1`, [attemptId]);
    const integrity = clampIntegrity(100 - Number(rows[0].p));
    await c.query(`UPDATE exam_attempts SET integrity_score = $2 WHERE id = $1`, [attemptId, integrity]);
    return integrity;
  }

  /** Close an in-progress attempt, write the assessments row and enqueue the certificate. */
  async function finalize(c: PoolClient, a: AttemptRow, status: 'completed' | 'terminated', reason?: string): Promise<void> {
    const integrity = await recomputeIntegrity(c, a.id);
    const score = status === 'terminated' ? 0 : computeScore(a.answers, a.questions.length);
    const serial = `TCP-${now()}-${a.user_id ?? 0}`;
    const condensed = a.answers.map((x) => ({
      questionId: x.questionId, category: x.category, timeSpent: Math.round(x.timeSpentMs / 100) / 10,
      isCorrect: x.isCorrect, selectedOption: x.selectedOption, gradedBy: x.gradedBy,
    }));
    const { rows } = await c.query(
      `INSERT INTO assessments (user_id, user_email, user_name, user_photo, score, integrity_score, serial_number,
                                status, answers, questions_count, attempt_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11) RETURNING id::int AS id`,
      [a.user_id, a.user_email, a.user_name, a.user_photo, score, integrity, serial, status,
       JSON.stringify(condensed), a.questions.length, a.id],
    );
    const assessmentId = rows[0].id as number;
    if (status === 'completed' && score >= PASS_SCORE) {
      await c.query(
        `INSERT INTO cert_jobs (assessment_id) SELECT $1
         WHERE NOT EXISTS (SELECT 1 FROM cert_jobs WHERE assessment_id = $1 AND status IN ('pending','running'))`,
        [assessmentId],
      );
    }
    await c.query(
      `UPDATE exam_attempts SET status = $2, score = $3, integrity_score = $4, finished_at = to_timestamp($5 / 1000.0),
              termination_reason = $6, assessment_id = $7, answers = $8::jsonb, admin_override = $9
       WHERE id = $1`,
      [a.id, status, score, integrity, now(), reason ?? null, assessmentId, JSON.stringify(a.answers), a.admin_override],
    );
    Object.assign(a, { status, score: String(score), integrity_score: String(integrity), termination_reason: reason ?? null, assessment_id: assessmentId });
  }

  async function resultPayload(id: number) {
    const { rows } = await ctx.db.q(
      `SELECT ${ATTEMPT_COLS}, (SELECT serial_number FROM assessments s WHERE s.id = exam_attempts.assessment_id) AS serial_number
       FROM exam_attempts WHERE id = $1`,
      [id],
    );
    const a = rows[0] as AttemptRow & { serial_number: string | null };
    const score = Number(a.score ?? 0);
    const msg = a.termination_reason ? TERMINATION_MESSAGES[a.termination_reason] : undefined;
    return {
      attemptId: a.id,
      status: a.status,
      score,
      integrityScore: Number(a.integrity_score),
      passed: a.status === 'completed' && score >= PASS_SCORE,
      assessmentId: a.assessment_id,
      serialNumber: a.serial_number,
      terminationReason: a.termination_reason,
      terminationMessage: msg ? msg[a.lang] : null,
      total: a.questions.length,
      review: buildReview(a.questions, a.answers),
    };
  }

  const expired = (a: AttemptRow) => now() > new Date(a.deadline_at).getTime() + DEADLINE_GRACE_MS;

  // ---------------------------------------------------------------- start
  r.post('/api/attempts', requireAuth, async (req, res) => {
    const b = req.body ?? {};
    const lang: 'ar' | 'en' = b.lang === 'en' ? 'en' : 'ar';
    const userId = parseInt(req.user!.userId, 10);
    const userName = (typeof b.userName === 'string' && b.userName.trim() ? b.userName.trim() : req.user!.name ?? '').slice(0, 120) || null;
    const userPhoto = typeof b.userPhoto === 'string' && b.userPhoto.startsWith('data:image/') && b.userPhoto.length < 2_000_000
      ? b.userPhoto : (req.user!.picture ?? null);

    const { rows: recent } = await ctx.db.q(
      `SELECT count(*)::int AS n FROM exam_attempts WHERE user_id = $1 AND started_at > to_timestamp($2 / 1000.0) - interval '1 hour'`,
      [userId, now()],
    );
    if (recent[0].n >= maxStarts) return res.status(429).json({ error: 'too_many_attempts' });

    let source: BankQuestion[] = [];
    let questionSource: 'ai' | 'bank' | 'mixed' = 'bank';
    if (ctx.questionSource !== 'bank' && ctx.ai.available()) {
      try {
        source = await generateQuestions(ctx.ai, lang);
      } catch (e) {
        console.warn('[attempts] question generation failed, using bank:', (e as Error).message);
      }
      if (source.length >= QUESTION_COUNT) questionSource = 'ai';
      else if (source.length >= 10) questionSource = 'mixed';
      else source = [];
    }
    const questions = buildQuestionSet(source);
    const t = now();

    const row = await ctx.db.tx(async (c) => {
      await c.query(
        `UPDATE exam_attempts SET status = 'abandoned', finished_at = to_timestamp($2 / 1000.0)
         WHERE user_id = $1 AND status = 'in_progress'`,
        [userId, t],
      );
      const { rows } = await c.query(
        `INSERT INTO exam_attempts (user_id, user_email, user_name, user_photo, lang, question_source, questions,
                                    started_at, last_served_at, deadline_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, to_timestamp($8 / 1000.0), to_timestamp($8 / 1000.0), to_timestamp($9 / 1000.0))
         RETURNING id::int AS id, deadline_at`,
        [userId, req.user!.email, userName, userPhoto, lang, questionSource, JSON.stringify(questions), t, t + EXAM_DURATION_MS],
      );
      return rows[0];
    });

    res.status(201).json({
      attemptId: row.id,
      deadlineAt: new Date(row.deadline_at).toISOString(),
      serverNow: new Date(t).toISOString(),
      durationSec: EXAM_DURATION_MS / 1000,
      questionSource,
      questions: toPublic(questions),
    });
  });

  // --------------------------------------------------------------- answer
  r.post('/api/attempts/:id/answer', requireAuth, async (req, res) => {
    const pre = await loadOwn(req, res);
    if (!pre) return;
    const b = req.body ?? {};
    const index = Number(b.index);
    if (pre.status !== 'in_progress') return res.status(409).json({ error: 'not_in_progress', status: pre.status });
    if (index !== pre.current_index) return res.status(409).json({ error: 'out_of_order', currentIndex: pre.current_index });
    const q = pre.questions[index];
    if (!q) return res.status(409).json({ error: 'no_such_question' });

    let selectedOption = -1;
    let essayText: string | undefined;
    let isCorrect = false;
    let gradedBy: StoredAnswer['gradedBy'] = 'key';
    if (!expired(pre)) {
      if (q.essay) {
        const text: string = typeof b.essayText === 'string' ? b.essayText.trim().slice(0, 4000) : '';
        essayText = text;
        const words = wordCount(text);
        if (words < q.essayMinWords) return res.status(422).json({ error: 'essay_too_short', minWords: q.essayMinWords, words });
        const g = await gradeEssay(ctx.ai, {
          question: q.question, reference: q.options[q.correctAnswer], answer: text,
          minWords: q.essayMinWords, lang: pre.lang,
        });
        isCorrect = g.isCorrect;
        gradedBy = g.gradedBy;
      } else {
        selectedOption = Number(b.selectedOption);
        if (!Number.isInteger(selectedOption) || selectedOption < 0 || selectedOption >= q.options.length) {
          return res.status(400).json({ error: 'selectedOption required' });
        }
        isCorrect = selectedOption === q.correctAnswer;
      }
    }

    const out = await ctx.db.tx(async (c) => {
      const a = await loadOwn(req, res, c);
      if (!a) return null;
      if (a.status !== 'in_progress') return { code: 409, body: { error: 'not_in_progress', status: a.status } };
      if (expired(a)) {
        await finalize(c, a, 'completed');
        return { code: 200, body: { status: a.status, finished: true, expired: true, nextIndex: a.current_index } };
      }
      if (a.current_index !== index) return { code: 409, body: { error: 'out_of_order', currentIndex: a.current_index } };

      const t = now();
      const timeSpentMs = Math.max(0, t - new Date(a.last_served_at).getTime());
      const clientMs = Number(b.clientTimeSpentMs);
      a.answers = [...a.answers, {
        index, questionId: q.id, category: q.category, selectedOption, essayText, isCorrect, gradedBy, timeSpentMs,
        clientTimeSpentMs: Number.isFinite(clientMs) ? Math.round(clientMs) : undefined,
      }];
      a.current_index = index + 1;
      await c.query(
        `UPDATE exam_attempts SET answers = $2::jsonb, current_index = $3, last_served_at = to_timestamp($4 / 1000.0) WHERE id = $1`,
        [a.id, JSON.stringify(a.answers), a.current_index, t],
      );
      if (!q.essay && timeSpentMs < FAST_ANSWER_MS) {
        await addServerEvent(c, a.id, 'fast_answer', FAST_ANSWER_PENALTY, { index, timeSpentMs });
      }
      if (!q.essay && isRepetitivePattern(a.answers)) {
        await addServerEvent(c, a.id, 'repetitive_pattern', 0, { index, option: selectedOption });
        await finalize(c, a, 'terminated', 'repetitive_pattern');
        return {
          code: 200,
          body: { status: 'terminated', finished: true, terminationReason: 'repetitive_pattern',
                  terminationMessage: TERMINATION_MESSAGES.repetitive_pattern[a.lang], nextIndex: a.current_index },
        };
      }
      const integrityScore = await recomputeIntegrity(c, a.id);
      return {
        code: 200,
        body: { status: 'in_progress', nextIndex: a.current_index, finished: a.current_index >= a.questions.length, integrityScore },
      };
    });
    if (out) res.status(out.code).json(out.body);
  });

  // --------------------------------------------------------------- events
  r.post('/api/attempts/:id/events', requireAuth, async (req, res) => {
    const list: any[] = Array.isArray(req.body?.events) ? req.body.events.slice(0, 50) : [];
    const out = await ctx.db.tx(async (c) => {
      const a = await loadOwn(req, res, c);
      if (!a) return null;
      if (a.status !== 'in_progress') return { code: 409, body: { error: 'not_in_progress', status: a.status } };
      for (const e of list) {
        const type = String(e?.type ?? '').replace(/[^a-z0-9_]/gi, '').slice(0, 40);
        if (!type) continue;
        const penalty = EVENT_PENALTIES[type] ?? 0;
        const ts = Number(e?.ts);
        const detail = e?.detail && typeof e.detail === 'object' ? JSON.stringify(e.detail).slice(0, 2000) : '{}';
        await c.query(
          `INSERT INTO attempt_events (attempt_id, type, source, detail, penalty, client_ts)
           VALUES ($1, $2, 'client', $3::jsonb, $4, CASE WHEN $5::float8 > 0 THEN to_timestamp($5::float8 / 1000.0) END)`,
          [a.id, type, detail.startsWith('{') ? detail : '{}', penalty, Number.isFinite(ts) ? ts : 0],
        );
      }
      return { code: 200, body: { integrityScore: await recomputeIntegrity(c, a.id) } };
    });
    if (out) res.status(out.code).json(out.body);
  });

  // --------------------------------------------------------------- finish
  r.post('/api/attempts/:id/finish', requireAuth, async (req, res) => {
    const out = await ctx.db.tx(async (c) => {
      const a = await loadOwn(req, res, c);
      if (!a) return null;
      if (a.status === 'abandoned') return { code: 409, body: { error: 'abandoned' } };
      if (a.status === 'in_progress') await finalize(c, a, 'completed');
      return { code: 200, id: a.id };
    });
    if (!out) return;
    if (out.code !== 200) return res.status(out.code).json((out as any).body);
    res.json(await resultPayload(out.id!));
  });

  // ------------------------------------------------------------ terminate
  r.post('/api/attempts/:id/terminate', requireAuth, async (req, res) => {
    const reason = TERMINATION_MESSAGES[req.body?.reason] ? String(req.body.reason) : 'client_rule';
    const out = await ctx.db.tx(async (c) => {
      const a = await loadOwn(req, res, c);
      if (!a) return null;
      if (a.status === 'in_progress') {
        await addServerEvent(c, a.id, 'terminated_by_client', 0, { reason, detail: String(req.body?.detail ?? '').slice(0, 200) });
        await finalize(c, a, 'terminated', reason);
      }
      return a.id;
    });
    if (out) res.json(await resultPayload(out));
  });

  // --------------------------------------------------------------- result
  r.get('/api/attempts/:id/result', requireAuth, async (req, res) => {
    const a = await loadOwn(req, res);
    if (!a) return;
    if (a.status === 'in_progress' || a.status === 'abandoned') return res.status(409).json({ error: a.status });
    res.json(await resultPayload(a.id));
  });

  // ----------------------------------------------------------- admin pass
  r.post('/api/attempts/:id/admin-pass', requireAuth, requireAdmin, async (req, res) => {
    const out = await ctx.db.tx(async (c) => {
      const a = await loadOwn(req, res, c);
      if (!a) return null;
      if (a.status !== 'in_progress') return { code: 409, body: { error: 'not_in_progress' } };
      a.answers = a.questions.map((q, index) => ({
        index, questionId: q.id, category: q.category, selectedOption: q.essay ? -1 : q.correctAnswer,
        isCorrect: true, gradedBy: 'admin' as const, timeSpentMs: 0,
      }));
      a.current_index = a.questions.length;
      a.admin_override = true;
      await addServerEvent(c, a.id, 'admin_pass', 0, { by: req.user!.email });
      await finalize(c, a, 'completed');
      return { code: 200, id: a.id };
    });
    if (!out) return;
    if (out.code !== 200) return res.status(out.code).json((out as any).body);
    res.json(await resultPayload(out.id!));
  });

  return r;
}
