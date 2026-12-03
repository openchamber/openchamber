import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { holdSessionLocationDuringMove, withSessionLocation } from './session-location-gate.js';

describe('session location gate', () => {
  it('holds the session through a proxied move until OpenCode answers, and lets other sessions pass', async () => {
    const order = [];
    let answerMove = () => {};
    const moveForwarded = new Promise((resolve) => {
      const app = express();
      app.use('/api', holdSessionLocationDuringMove);
      app.post('/api/session/:id/move', (_req, res) => {
        answerMove = () => { order.push('move answered'); res.json(true); };
        resolve();
      });
      void request(app).post('/api/session/ses_a/move').send({ directory: '/elsewhere' }).then(() => order.push('move done'));
    });
    await moveForwarded;

    await withSessionLocation('ses_b', async () => { order.push('other session'); });
    const waiting = withSessionLocation('ses_a', async () => { order.push('link check'); });
    answerMove();
    await waiting;
    expect(order.slice(0, 3)).toEqual(['other session', 'move answered', 'link check']);
  });

  it('runs one turn at a time per session and frees the turn when work fails', async () => {
    const order = [];
    let finishFirst = () => {};
    let firstStarted = () => {};
    const started = new Promise((resolve) => { firstStarted = resolve; });
    const first = withSessionLocation('ses_c', () => new Promise((resolve) => {
      finishFirst = () => { order.push('first'); resolve(); };
      firstStarted();
    }));
    await started;
    const failing = withSessionLocation('ses_c', async () => { order.push('second'); throw new Error('write failed'); });
    const third = withSessionLocation('ses_c', async () => { order.push('third'); });
    finishFirst();
    await first;
    await expect(failing).rejects.toThrow('write failed');
    await third;
    expect(order).toEqual(['first', 'second', 'third']);
  });
});
