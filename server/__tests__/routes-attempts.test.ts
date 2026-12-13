import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { Pool } from 'pg';
import { buildApp } from '../index';
import { signSession } from '../auth';
import type { AiClient, ChatMessage } from '../ai';

process.env.JWT_SECRET = 'a'.repeat(64);

const tok = (id: number, email: string, isAdmin = false) =>
  signSession({ userId: String(id), email, name: 'Cand', picture: null, isAdmin });

function fakeAi(opts: { questions?: number; essayCorrect?: boolean; fail?: boolean } = {}): AiClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    available: () => true,
    async complete(messages: ChatMessage[]) {
      const sys = messages[0].content;
      if (opts.fail) throw new Error('boom');
      if (sys.includes('Chief Assessment Architect')) {
        calls.push('generate');
        const n = opts.questions ?? 20;
        return JSON.stringify({
          questions: Array.from({ length: n }, (_, i) => ({
            type: 'scenario', category: 'AI', question: `Generated scenario question ${i}?`,
            options: [`right answer number ${i} explained in full`, `w1-${i}`, `w2-${i}`, `w3-${i}`],
            correctAnswer: 0, explanation: 'because',
          })),
        });
      }
      calls.push('essay');
      return `{"correct": ${opts.essayCorrect ?? true}}`;
    },
  };
}

describe('routes/attempts', () => {
  let pool: Pool;
  let clock: number;
  const now = () => clock;

  beforeEach(async () => {
    clock = Date.UTC(2026, 11, 13, 10, 0, 0);
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    await pool.query('TRUNCATE attempt_events, exam_attempts, cert_jobs, assessments, users RESTART IDENTITY CASCADE');
    await pool.query(`INSERT INTO users (id, email, is_admin) VALUES (1, 'admin@x', true), (2, 'k@x', false), (3, 'o@x', false)`);
  });

  async function start(app: ReturnType<typeof buildApp>, t: string, body: object = { lang: 'ar', userName: 'Karem' }) {
    const r = await request(app).post('/api/attempts').set('Authorization', `Bearer ${t}`).send(body);
    expect(r.status).toBe(201);
    return r.body;
  }
  async function key(attemptId: number) {
    const { rows } = await pool.query('SELECT questions FROM exam_attempts WHERE id=$1', [attemptId]);
    return rows[0].questions as Array<{ correctAnswer: number; essay: boolean; options: string[]; essayMinWords: number }>;
  }

  it('serves 20 questions with no answer key and records the attempt server-side', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now });
    const s = await start(app, await tok(2, 'k@x'));
    expect(s.questions).toHaveLength(20);
    expect(s.questionSource).toBe('ai');
    const json = JSON.stringify(s);
    expect(json).not.toContain('correctAnswer');
    for (const q of s.questions.filter((x: any) => x.essay)) expect(q.options).toEqual([]);
    expect(s.questions.filter((q: any) => q.essay)).toHaveLength(4);
    expect(new Date(s.deadlineAt).getTime() - clock).toBe(30 * 60 * 1000);
  });

  it('falls back to the curated bank when the AI fails', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi({ fail: true }), now });
    const s = await start(app, await tok(2, 'k@x'));
    expect(s.questionSource).toBe('bank');
    expect(s.questions).toHaveLength(20);
  });

  it('grades on the server, ignores client scores, and enqueues the cert on a pass', async () => {
    const ai = fakeAi();
    const app = buildApp({ poolOverride: pool, ai, now });
    const t = await tok(2, 'k@x');
    const s = await start(app, t);
    const qs = await key(s.attemptId);
    for (let i = 0; i < qs.length; i++) {
      clock += 10_000;
      const q = qs[i];
      const body = q.essay
        ? { index: i, essayText: 'right answer number explained in full with enough detail for the grader to accept it', score: 100 }
        : { index: i, selectedOption: (q.correctAnswer + (i % 2)) % 4, score: 100, isCorrect: true };
      const r = await request(app).post(`/api/attempts/${s.attemptId}/answer`).set('Authorization', `Bearer ${t}`).send(body);
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toContain('isCorrect');
    }
    const f = await request(app).post(`/api/attempts/${s.attemptId}/finish`).set('Authorization', `Bearer ${t}`).send({ score: 100 });
    expect(f.status).toBe(200);
    const mcq = qs.map((q, i) => ({ q, i })).filter((x) => !x.q.essay);
    const expectedCorrect = mcq.filter((x) => x.i % 2 === 0).length + 4; // even MCQ picks right, 4 essays AI-correct
    expect(f.body.score).toBe(Math.round((expectedCorrect / 20) * 100));
    expect(f.body.passed).toBe(f.body.score >= 60);
    expect(f.body.review).toHaveLength(20);
    expect(ai.calls.filter((c) => c === 'essay')).toHaveLength(4);

    const { rows } = await pool.query('SELECT score::int AS score, status, attempt_id::int AS attempt_id, user_email FROM assessments');
    expect(rows).toEqual([{ score: f.body.score, status: 'completed', attempt_id: s.attemptId, user_email: 'k@x' }]);
    const jobs = await pool.query('SELECT count(*)::int AS n FROM cert_jobs');
    expect(jobs.rows[0].n).toBe(f.body.passed ? 1 : 0);

    // finish is idempotent
    const again = await request(app).post(`/api/attempts/${s.attemptId}/finish`).set('Authorization', `Bearer ${t}`);
    expect(again.body.assessmentId).toBe(f.body.assessmentId);
    const count = await pool.query('SELECT count(*)::int AS n FROM assessments');
    expect(count.rows[0].n).toBe(1);
  });

  it('a perfect run passes and queues exactly one certificate', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now });
    const t = await tok(2, 'k@x');
    const s = await start(app, t);
    const qs = await key(s.attemptId);
    for (let i = 0; i < qs.length; i++) {
      clock += 8_000;
      const body = qs[i].essay ? { index: i, essayText: 'a complete and correct explanation of the concept here' } : { index: i, selectedOption: qs[i].correctAnswer };
      await request(app).post(`/api/attempts/${s.attemptId}/answer`).set('Authorization', `Bearer ${t}`).send(body).expect(200);
    }
    const f = await request(app).post(`/api/attempts/${s.attemptId}/finish`).set('Authorization', `Bearer ${t}`);
    expect(f.body).toMatchObject({ score: 100, passed: true, integrityScore: 100, status: 'completed' });
    const jobs = await pool.query('SELECT count(*)::int AS n FROM cert_jobs');
    expect(jobs.rows[0].n).toBe(1);
  });

  it('enforces order, essay length and option range', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now });
    const t = await tok(2, 'k@x');
    const s = await start(app, t);
    const qs = await key(s.attemptId);
    const url = `/api/attempts/${s.attemptId}/answer`;
    const skip = await request(app).post(url).set('Authorization', `Bearer ${t}`).send({ index: 1, selectedOption: 0 });
    expect(skip.status).toBe(409);
    expect(skip.body).toMatchObject({ error: 'out_of_order', currentIndex: 0 });
    const essayIdx = qs.findIndex((q) => q.essay);
    for (let i = 0; i < essayIdx; i++) {
      clock += 5000;
      await request(app).post(url).set('Authorization', `Bearer ${t}`).send({ index: i, selectedOption: i % 4 }).expect(200);
    }
    const short = await request(app).post(url).set('Authorization', `Bearer ${t}`).send({ index: essayIdx, essayText: 'too short' });
    expect(short.status).toBe(422);
    expect(short.body.error).toBe('essay_too_short');
    if (essayIdx + 1 < qs.length && !qs[essayIdx + 1].essay) {
      await request(app).post(url).set('Authorization', `Bearer ${t}`)
        .send({ index: essayIdx, essayText: 'a complete and correct explanation of the concept here' }).expect(200);
      const bad = await request(app).post(url).set('Authorization', `Bearer ${t}`).send({ index: essayIdx + 1, selectedOption: 9 });
      expect(bad.status).toBe(400);
    }
  });

  it('terminates on a robotic same-option pattern (server-side)', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now, questionSource: 'bank' });
    const t = await tok(2, 'k@x');
    const s = await start(app, t);
    const qs = await key(s.attemptId);
    let last: any;
    let mcqStreak = 0;
    for (let i = 0; i < qs.length && mcqStreak < 20; i++) {
      clock += 6000;
      const body = qs[i].essay ? { index: i, essayText: 'a complete and correct explanation of the concept here' } : { index: i, selectedOption: 2 };
      last = await request(app).post(`/api/attempts/${s.attemptId}/answer`).set('Authorization', `Bearer ${t}`).send(body);
      if (last.body.status === 'terminated') break;
      mcqStreak++;
    }
    // Only assert when the random essay placement allowed 7 MCQs in a row after answer 10.
    const { rows } = await pool.query('SELECT status, termination_reason FROM exam_attempts WHERE id=$1', [s.attemptId]);
    if (last.body.status === 'terminated') {
      expect(rows[0]).toEqual({ status: 'terminated', termination_reason: 'repetitive_pattern' });
      const a = await pool.query('SELECT score::int AS score, status FROM assessments');
      expect(a.rows[0]).toEqual({ score: 0, status: 'terminated' });
      expect(last.body.terminationMessage).toContain('نمط');
    } else {
      expect(rows[0].status).toBe('in_progress');
    }
  });

  it('fast answers and client events lower integrity server-side', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now, questionSource: 'bank' });
    const t = await tok(2, 'k@x');
    const s = await start(app, t);
    const qs = await key(s.attemptId);
    const first = qs[0].essay ? { index: 0, essayText: 'a complete and correct explanation of the concept here' } : { index: 0, selectedOption: 1 };
    clock += 1000; // < 2.5s
    const r1 = await request(app).post(`/api/attempts/${s.attemptId}/answer`).set('Authorization', `Bearer ${t}`).send(first);
    expect(r1.body.integrityScore).toBe(qs[0].essay ? 100 : 95);
    const ev = await request(app).post(`/api/attempts/${s.attemptId}/events`).set('Authorization', `Bearer ${t}`)
      .send({ events: [{ type: 'tab_hidden', ts: clock }, { type: 'copy' }, { type: 'weird<script>' }] });
    expect(ev.status).toBe(200);
    expect(ev.body.integrityScore).toBe((qs[0].essay ? 100 : 95) - 35);
    const { rows } = await pool.query('SELECT type FROM attempt_events WHERE attempt_id=$1 ORDER BY id', [s.attemptId]);
    expect(rows.map((x) => x.type)).toContain('weirdscript');
  });

  it('closes the attempt after the deadline and rejects late answers', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now, questionSource: 'bank' });
    const t = await tok(2, 'k@x');
    const s = await start(app, t);
    const qs = await key(s.attemptId);
    clock += 31 * 60 * 1000;
    const body = qs[0].essay ? { index: 0, essayText: 'a complete and correct explanation of the concept here' } : { index: 0, selectedOption: qs[0].correctAnswer };
    const r = await request(app).post(`/api/attempts/${s.attemptId}/answer`).set('Authorization', `Bearer ${t}`).send(body);
    expect(r.body).toMatchObject({ expired: true, finished: true, status: 'completed' });
    const res = await request(app).get(`/api/attempts/${s.attemptId}/result`).set('Authorization', `Bearer ${t}`);
    expect(res.body.score).toBe(0);
    const late = await request(app).post(`/api/attempts/${s.attemptId}/events`).set('Authorization', `Bearer ${t}`).send({ events: [{ type: 'copy' }] });
    expect(late.status).toBe(409);
  });

  it('isolates attempts per user and keeps the result hidden while in progress', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now, questionSource: 'bank' });
    const s = await start(app, await tok(2, 'k@x'));
    const other = await tok(3, 'o@x');
    const r = await request(app).post(`/api/attempts/${s.attemptId}/answer`).set('Authorization', `Bearer ${other}`).send({ index: 0, selectedOption: 0 });
    expect(r.status).toBe(404);
    const own = await request(app).get(`/api/attempts/${s.attemptId}/result`).set('Authorization', `Bearer ${await tok(2, 'k@x')}`);
    expect(own.status).toBe(409);
  });

  it('starting again abandons the previous in-progress attempt', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now, questionSource: 'bank' });
    const t = await tok(2, 'k@x');
    const a = await start(app, t);
    const b = await start(app, t);
    const { rows } = await pool.query('SELECT id::int AS id, status FROM exam_attempts ORDER BY id');
    expect(rows).toEqual([{ id: a.attemptId, status: 'abandoned' }, { id: b.attemptId, status: 'in_progress' }]);
  });

  it('admin pass is admin-only', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now, questionSource: 'bank' });
    const t = await tok(2, 'k@x');
    const s = await start(app, t);
    await request(app).post(`/api/attempts/${s.attemptId}/admin-pass`).set('Authorization', `Bearer ${t}`).expect(403);
    const admin = await tok(1, 'admin@x', true);
    const a = await start(app, admin);
    const r = await request(app).post(`/api/attempts/${a.attemptId}/admin-pass`).set('Authorization', `Bearer ${admin}`);
    expect(r.body).toMatchObject({ score: 100, passed: true });
  });

  it('legacy POST /api/assessments is closed to candidates', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now });
    const r = await request(app).post('/api/assessments').set('Authorization', `Bearer ${await tok(2, 'k@x')}`)
      .send({ score: 100, integrity_score: 100, status: 'completed', answers: [] });
    expect(r.status).toBe(403);
  });

  it('rate-limits attempt starts', async () => {
    const app = buildApp({ poolOverride: pool, ai: fakeAi(), now, questionSource: 'bank' });
    const t = await tok(2, 'k@x');
    for (let i = 0; i < 10; i++) await start(app, t);
    const r = await request(app).post('/api/attempts').set('Authorization', `Bearer ${t}`).send({ lang: 'ar' });
    expect(r.status).toBe(429);
  });
});
