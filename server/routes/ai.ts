import { Router } from 'express';
import { requireAuth } from '../middleware.js';
import type { AiClient } from '../ai.js';
import { deepDive } from '../exam/ai-tasks.js';

// Course "deep dive" explanations, generated server-side through our AI
// gateway (the browser never holds an AI key).
export function aiRouter(ctx: { ai: AiClient }) {
  const r = Router();
  const recent = new Map<string, number[]>();

  r.post('/api/ai/deep-dive', requireAuth, async (req, res) => {
    if (!ctx.ai.available()) return res.status(503).json({ error: 'ai_unavailable' });
    const key = req.user!.userId;
    const t = Date.now();
    const hits = (recent.get(key) ?? []).filter((x) => t - x < 60 * 60 * 1000);
    if (hits.length >= 30) return res.status(429).json({ error: 'rate_limited' });
    recent.set(key, [...hits, t]);

    const b = req.body ?? {};
    const chapterTitle = String(b.chapterTitle ?? '').slice(0, 300);
    const chapterSummary = String(b.chapterSummary ?? '').slice(0, 2000);
    if (!chapterTitle) return res.status(400).json({ error: 'chapterTitle required' });
    try {
      const text = await deepDive(ctx.ai, { chapterTitle, chapterSummary, lang: b.lang === 'en' ? 'en' : 'ar' });
      res.json({ text });
    } catch (e) {
      console.warn('[ai] deep-dive failed:', (e as Error).message);
      res.status(502).json({ error: 'ai_failed' });
    }
  });

  return r;
}
