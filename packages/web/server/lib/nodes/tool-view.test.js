import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { markHubRequest, markOwnOriginClient } from '../upstreams/own-origin.js';
import { acceptsToolViewEvent, grantViewedPlan, registerToolView, registerViewedPlanRoute } from './tool-view.js';

const pairedClient = () => {
  const client = {};
  markOwnOriginClient(client);
  return client;
};

describe('paired session tool viewers', () => {
  it('delivers session events only to the matching scoped viewer and local windows', () => {
    const broad = pairedClient();
    const scoped = pairedClient();
    const close = registerToolView(scoped, 'ses_a', 'hub-a');
    const event = { type: 'openchamber:render-later.updated', properties: { sessionID: 'ses_a', pages: [] } };
    expect(acceptsToolViewEvent({}, event)).toBe(true);
    expect(acceptsToolViewEvent(broad, event)).toBe(false);
    expect(acceptsToolViewEvent(scoped, event)).toBe(true);
    expect(acceptsToolViewEvent(scoped, { ...event, properties: { sessionID: 'ses_b' } })).toBe(false);
    expect(acceptsToolViewEvent(scoped, { type: 'openchamber:notification', properties: {} })).toBe(false);
    close();
    expect(acceptsToolViewEvent(scoped, event)).toBe(false);
  });

  it('reads only the granted plan for that hub and session, once, while the viewer is connected', async () => {
    const client = pairedClient();
    const close = registerToolView(client, 'ses_a', 'hub-a');
    const event = { type: 'openchamber:plan-open-request', properties: {
      projectId: 'node-project', planId: 'plan', title: 'Plan', directory: '/project', sessionId: 'ses_a',
    } };
    const app = express();
    app.use((req, _res, next) => { markHubRequest(req, req.get('hub')); next(); });
    registerViewedPlanRoute(app, async (project, plan) => ({ raw: `${project}/${plan}` }));
    const redeem = (grant, session = 'ses_a', hub = 'hub-a') => request(app)
      .post(`/api/openchamber/sessions/${session}/tool-plan`).set('hub', hub).send({ grant, projectId: 'ignored' });
    const { grant } = grantViewedPlan(client, event).properties;
    await redeem(grant, 'ses_b').expect(403);
    await redeem(grant, 'ses_a', 'hub-b').expect(403);
    await redeem(grant).expect(200, { raw: 'node-project/plan' });
    await redeem(grant).expect(403);
    const second = grantViewedPlan(client, event).properties.grant;
    close();
    await redeem(second).expect(403);
  });
});
