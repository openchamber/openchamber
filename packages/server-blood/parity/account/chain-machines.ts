import type { Chain } from './steps.ts';
import { ACCOUNT, client, settle, store } from './steps.ts';

export const machines = {
  'two computers of one person': async (play) => {
    const a = await play.signIn(play.a);
    const b = await play.signIn(play.b);
    await play.setUp(play.a);
    await play.join(play.b, play.a);
    await play.wait(() => Boolean(play.service.beat(a)?.endpoints && play.service.beat(b)), 20);
    await settle(3000);
    await play.ask('machines', play.a, 'GET', `${ACCOUNT}/machines`);
    await play.ask('machines there', play.b, 'GET', `${ACCOUNT}/machines`);
    await play.ask('machines of nobody', play.a, 'GET', '/accounts/acc_other/machines');
    await play.ask('machines of a bad name', play.a, 'GET', '/accounts/a.b/machines');
    play.note('beats', [play.service.beat(a), play.service.beat(b)]);
    play.passed('after', (item) => /instances|devices|push/.test(item.path));
    store(play, 'after', play.a);
    for (const fault of [{ status: 503 }, { status: 500 }, { status: 200, text: 'x' }, { status: 403 }]) {
      play.service.fail(/GET \/v1\/instances/, fault);
      await play.ask(`machines: ${JSON.stringify(fault)}`, play.a, 'GET', `${ACCOUNT}/machines`);
      play.service.heal();
    }
  },
  'a way to the other one': async (play) => {
    const other = (play.read(play.b, 'openchamber-account.json')?.accounts ?? [])[0];
    const body = { instanceId: other?.machine?.instanceId ?? 'inst_0000', machineDeviceId: other?.deviceId ?? 'x' };
    await play.ask('grant', play.a, 'POST', `${ACCOUNT}/connect-grant`, { body });
    const phone = await client(play, play.a, { label: 'Phone' });
    await play.ask('grant for a phone', play.a, 'POST', `${ACCOUNT}/connect-grant`, { body, who: phone });
    const epoch = play.service.keysOf('acc_first').epoch;
    for (const [name, claims] of [['the page of the account', {}], ['a page of another account', { accountId: 'acc_second' }], ['an old page', { accessEpoch: epoch - 1 }], ['a removed browser', { browserDeviceId: 'device-invented-9999' }]] as const) {
      const cookie = play.session(play.a, { accountId: 'acc_first', accessEpoch: epoch, browserDeviceId: other?.deviceId ?? 'x', ...claims });
      const granted = await play.ask(`grant for ${name}`, play.a, 'POST', `${ACCOUNT}/connect-grant`, { body, who: 'none', headers: { cookie } });
      if (!Object.keys(claims).length) play.note('what came with it', Object.keys(granted.body ?? {}).sort());
      if (!Object.keys(claims).length) for (const [what, target] of [['unknown computer', { ...body, instanceId: 'inst_9999' }], ['unknown device', { ...body, machineDeviceId: 'device-invented-9999' }]] as const) await play.ask(`grant to an ${what}`, play.a, 'POST', `${ACCOUNT}/connect-grant`, { body: target, who: 'none', headers: { cookie } });
    }
    for (const wrong of [{}, { instanceId: 'a b', machineDeviceId: 'x' }, { ...body, machineDeviceId: 'device-invented-9999' }, { ...body, instanceId: 'inst_9999' }]) await play.ask(`grant ${JSON.stringify(Object.keys(wrong))} ${'instanceId' in wrong && wrong.instanceId === body.instanceId}`, play.a, 'POST', `${ACCOUNT}/connect-grant`, { body: wrong });
    play.passed('grant', (item) => /grant/.test(item.path));
  },
  'a page while its browser is asked about': async (play) => {
    const other = (play.read(play.b, 'openchamber-account.json')?.accounts ?? [])[0]?.deviceId ?? 'x';
    const epoch = play.service.keysOf('acc_first').epoch;
    const page = async (name: string, device: string, least: number, most: number) => {
      const headers = { cookie: play.session(play.a, { accountId: 'acc_first', accessEpoch: epoch, browserDeviceId: device }) };
      const from = Date.now();
      await Promise.all(([['session', 'GET', '/auth/session', undefined], ['settings', 'PUT', '/api/config/settings', { showReasoningTraces: true }], ['status', 'GET', '/status', undefined], ['key', 'POST', '/auth/url-token', {}]] as const).map(async ([what, method, target, body]) => {
        const reply = await play.send(play.a, method, target, { who: 'none', headers, body: body || undefined });
        const took = Date.now() - from;
        return [`${name}: ${what}`, { status: reply.status, headers: reply.headers, ended: reply.body?.accountLogin?.ended ?? null, waited: took >= least && took <= most ? 'for the answer' : `${took} ms` }] as const;
      })).then((list) => { for (const [step, value] of list) play.note(step, value); });
    };
    play.service.fail(/GET \/v1\/keys/, { status: 0, delay: 1500, times: 1 });
    await page('an unknown browser, a slow service', 'device-invented-1111', 1000, 9000);
    play.service.heal();
    play.service.fail(/GET \/v1\/keys/, { status: 503, times: 99 });
    await page('the service refuses', 'device-invented-2222', 0, 1500);
    play.service.heal();
    await Bun.sleep(500);
    await page('the service is back', 'device-invented-2222', 0, 5000);
    play.service.fail(/GET \/v1\/keys/, { status: 0, delay: 40_000, times: 99 });
    const late = page('the service hangs', 'device-invented-3333', 19_000, 55_000);
    await Bun.sleep(500);
    const from = Date.now();
    await play.ask('the owner meanwhile', play.a, 'GET', '/status');
    play.note('the owner waited', Date.now() - from > 2000);
    await late;
    play.service.heal();
    play.service.fail(/GET \/v1\/keys/, { status: 0, delay: 1500, times: 2 });
    await play.again(play.a);
    const large = play.ask('a large body meanwhile', play.a, 'PUT', '/api/config/settings', { who: 'none', raw: JSON.stringify({ showReasoningTraces: true, notes: 'x'.repeat(700_000) }), headers: { cookie: play.session(play.a, { accountId: 'acc_first', accessEpoch: epoch, browserDeviceId: other }) } });
    await page('a known browser after a restart', other, 0, 25_000);
    await large;
    play.service.heal();
  },
  'waking': async (play) => {
    const other = (play.read(play.b, 'openchamber-account.json')?.accounts ?? [])[0]?.machine?.instanceId ?? 'inst_0000';
    const wake = (name: string, body: any) => play.ask(name, play.a, 'POST', '/wake', { body });
    await wake('the other one', { instanceId: other });
    await wake('unknown', { instanceId: 'inst_9999' });
    await wake('bad name', { instanceId: 'a b' });
    await wake('nothing', {});
    await play.ask('broken', play.a, 'POST', '/wake', { raw: '{' });
    for (const status of [429, 503, 500, 404, 401]) { play.service.fail(/POST \/v1\/instances\/.*\/wake/, { status }); await wake(`the service says ${status}`, { instanceId: other }); play.service.heal(); }
    await play.ask('status', play.a, 'GET', '/status');
    play.passed('waking', (item) => /wake/.test(item.path));
    await play.told('after', play.a, /account\.changed/);
  },
} satisfies Chain;

