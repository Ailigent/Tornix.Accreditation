import { describe, it, expect, vi, afterEach } from 'vitest';
import { answerAttempt, startAttempt, finishAttempt, type ApiError } from './api';

afterEach(() => { vi.unstubAllGlobals(); });

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('attempt api (server-graded exam)', () => {
  it('sends only the chosen option, never a score or correctness flag', async () => {
    const fn = mockFetch(200, { status: 'in_progress', nextIndex: 1, finished: false });
    await answerAttempt(7, { index: 0, selectedOption: 2, clientTimeSpentMs: 4000 });
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/attempts/7/answer');
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({ index: 0, selectedOption: 2, clientTimeSpentMs: 4000 });
  });

  it('surfaces HTTP status and server error data (e.g. essay too short)', async () => {
    mockFetch(422, { error: 'essay_too_short', minWords: 5, words: 2 });
    const err = (await answerAttempt(7, { index: 3, essayText: 'too short' }).catch((e) => e)) as ApiError;
    expect(err.status).toBe(422);
    expect(err.data).toEqual({ error: 'essay_too_short', minWords: 5, words: 2 });
  });

  it('start and finish hit the attempt endpoints', async () => {
    const fn = mockFetch(201, { attemptId: 1, questions: [] });
    await startAttempt({ lang: 'ar', userName: 'K' });
    expect((fn.mock.calls[0] as unknown as [string])[0]).toBe('/api/attempts');
    const fn2 = mockFetch(200, { attemptId: 1, score: 80 });
    await finishAttempt(1);
    expect((fn2.mock.calls[0] as unknown as [string])[0]).toBe('/api/attempts/1/finish');
  });
});
