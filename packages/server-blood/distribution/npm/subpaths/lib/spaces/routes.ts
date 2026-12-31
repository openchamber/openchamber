import { z } from 'zod';
import { binding } from '../../native.js';
import { transferValue } from './code-transfer.js';
import { SpaceError } from './errors.js';
import { failureProperty as field } from './failure.js';
import { isSpaceId } from './labels.js';
import { DOCKER_SSH_PLACE_ID } from './places/docker.js';
import { DOCKER_SETUP_ACTIONS } from './places/docker-setup.js';
import { sshHostSchema } from './places/ssh-host.js';
import type * as Api from '../../../contracts/lib/spaces/routes.js';

type Switch = ReturnType<typeof Api.createSwitchController>;
type App = Parameters<typeof Api.registerSpaceRoutes>[0];
type Handler = Parameters<App['get']>[1];
type Req = Parameters<Handler>[0];
type Host = NonNullable<ReturnType<Parameters<typeof Api.createSwitchController>[0]['getHost']>>;
type Journey = NonNullable<ReturnType<Parameters<typeof Api.registerSpaceRoutes>[1]['getJourney']>>;
export const SPACES_ROUTE = '/api/openchamber/spaces';
const statusOf = binding<(code: string) => number>('isolated.routeStatus');
const messageOf = <Cause>(error: Cause) => field(error, 'message') ?? String(error);
export const answerFailure: typeof Api.answerFailure = (res, error) => {
  if (error instanceof SpaceError) res.status(statusOf(error.code)).json({ code: error.code, message: error.message, details: error.details ?? null });
  else res.status(500).json({ code: 'space_journey_failed', message: messageOf(error), details: null });
};
const sshPlaceOf = (host: Host) => host.places().find(place => place.id === DOCKER_SSH_PLACE_ID);
async function describeSsh(host: Host) {
  const place = sshPlaceOf(host);
  return place ? { id: place.id, machine: place.machine, ...await place.check() } : null;
}

export const createSwitchController: typeof Api.createSwitchController = ({
  getHost, setHost, buildHost, startHost, persist, persistMachine = async () => {},
}) => {
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>) {
    const next = last.then(work);
    last = next.catch(() => undefined);
    return next;
  }
  return {
    async readSwitch() {
      const host = getHost();
      if (!host) return { enabled: false, spaces: [] };
      try {
        const spaces = await host.journey.listSpaces();
        return { enabled: true, spaces: spaces.map(({ id, name, state }) => ({ id, name, state })) };
      } catch (error) {
        return { enabled: true, spaces: null, failure: { code: error instanceof SpaceError ? error.code : 'space_journey_failed', message: messageOf(error) } };
      }
    },
    setSwitch: enabled => inTurn(async (): Promise<Awaited<ReturnType<Switch['setSwitch']>>> => {
      const host = getHost();
      if (enabled !== Boolean(host)) {
        if (!enabled) {
          const current = transferValue(host, 'journey');
          const outcome = await current.journey.stopAllSpaces();
          try { await persist(false); } catch (error) { current.journey.reopen(); throw error; }
          setHost(null);
          current.close();
          return { enabled: false, ...outcome };
        }
        await persist(true);
        const built = await buildHost();
        startHost(built);
        setHost(built);
      }
      return { enabled, stopped: [], stillRunning: [] };
    }),
    setMachine: machine => inTurn(async () => {
      const wanted = sshHostSchema.safeParse(machine).data;
      if (wanted === undefined) throw new SpaceError('invalid_machine', 'A machine is an SSH destination, [user@]host[:port], or nothing.');
      const host = getHost();
      if (!host) throw new SpaceError('isolated_spaces_off', 'Isolated spaces are turned off.');
      const current = sshPlaceOf(host)?.machine ?? '';
      if (wanted === current) return describeSsh(host);
      const count = (await host.journey.listSpaces()).filter(space => space.placeId === DOCKER_SSH_PLACE_ID).length;
      if (count) throw new SpaceError('place_has_spaces', `Delete the ${count} space(s) on the other machine first.`, { count });
      const requireIdle = () => { if (!host.journey.isIdle()) throw new SpaceError('space_busy', 'A space is being made or an action is still running. Wait for it to finish.'); };
      requireIdle();
      await persistMachine(wanted);
      let built: Host | undefined;
      try {
        built = await buildHost();
        requireIdle();
      } catch (error) {
        built?.close();
        await persistMachine(current).catch(() => undefined);
        throw error;
      }
      setHost(built);
      host.close();
      startHost(built);
      return describeSsh(built);
    }),
  };
};

export const registerSpaceRoutes: typeof Api.registerSpaceRoutes = (app, {
  getJourney, getPlaces = () => [], getDockerSetup = () => null, readSwitch, setSwitch, setMachine = async () => null, getArchive = () => null,
}) => {
  type Method = 'get' | 'put' | 'post' | 'delete';
  function answer<Body>(method: Method, path: string, work: (req: Req) => Body | Promise<Body>, status?: number) {
    app[method](SPACES_ROUTE + path, async (req, res) => {
      try {
        const body = await work(req);
        (status === undefined ? res : res.status(status)).json(body);
      } catch (error) { answerFailure(res, error); }
    });
  }
  const route = <Body>(method: Method, path: string, work: (journey: Journey, req: Req) => Body | Promise<Body>, status?: number) => answer(method, path, req => {
    const journey = getJourney();
    if (!journey) throw new SpaceError('isolated_spaces_off', 'Isolated spaces are turned off.');
    return work(journey, req);
  }, status);
  const space = <Body>(method: Method, path: string, work: (journey: Journey, id: string, req: Req) => Body | Promise<Body>) => route(method, `/:id${path}`, (journey, req) => {
    const id = String(req.params.id ?? '');
    if (!isSpaceId(id)) throw new SpaceError('space_not_found', `There is no space ${id}`);
    return work(journey, id, req);
  });
  function body(req: Req) {
    if (!(req.body instanceof Object) || Array.isArray(req.body)) throw new SpaceError('invalid_request_body', 'The body is a JSON object.');
    return req.body;
  }
  function parse<T>(req: Req, schema: z.ZodType<T>, message: string) {
    const result = schema.safeParse(req.body);
    if (!result.success) throw new SpaceError('invalid_request_body', message);
    return result.data;
  }
  const placeId = (req: Req) => String(req.params.placeId ?? '');
  const directory = (req: Req) => z.string().min(1).safeParse(req.query?.directory).data ?? null;

  answer('get', '/switch', readSwitch);
  answer('put', '/switch', req => setSwitch(parse(req, z.object({ enabled: z.boolean() }), 'The switch takes `enabled`, true or false.').enabled));
  answer('get', '/archives', () => ({ archives: getArchive()?.listArchives() ?? [] }));
  route('get', '/idle-stop', journey => journey.readIdleStopSetting());
  route('put', '/idle-stop', (journey, req) => journey.changeIdleStop(body(req)));
  route('get', '/places', async () => {
    const local = getDockerSetup();
    return { places: await Promise.all(getPlaces().map(async place => {
      const check = await place.check();
      return { id: place.id, machine: place.machine ?? null, ...check, setup: local?.placeId === place.id ? await local.setup.describe(check) : null };
    })) };
  });
  route('get', '/places/local/setup', () => ({ job: getDockerSetup()?.setup.readJob() ?? null }));
  route('post', '/places/local/setup', async (_, req) => {
    const { action } = parse(req, z.object({ action: z.enum(DOCKER_SETUP_ACTIONS) }), `The setup takes \`action\`, one of ${DOCKER_SETUP_ACTIONS.join(', ')}.`);
    const local = getDockerSetup();
    if (!local) throw new SpaceError('place_not_found', 'This computer has no Docker place.');
    return { job: await local.setup.start(action) };
  }, 202);
  route('put', '/machine', async (_, req) => ({ place: await setMachine(parse(req, z.object({ machine: z.string() }), 'The machine takes `machine`, a string.').machine) }));
  route('get', '/places/:placeId/disk', (journey, req) => journey.readDisk(placeId(req)));
  route('post', '/places/:placeId/clean-up', (journey, req) => journey.cleanUpDisk(placeId(req)));
  route('post', '/places/:placeId/image', (journey, req) => journey.pullImage(placeId(req)), 202);
  route('get', '', async journey => ({ spaces: await journey.listSpaces({ access: true }) }));
  route('post', '', (journey, req) => journey.createSpace(body(req)), 202);
  space('post', '/start', (journey, id) => journey.startSpace(id));
  space('put', '/task-title', (journey, id, req) => journey.setTaskTitle(id, parse(req, z.object({ title: z.string() }), 'The task title takes title, a string.').title));
  space('post', '/stop', (journey, id) => journey.stopSpace(id));
  space('post', '/restart-opencode', (journey, id) => journey.restartOpenCode(id));
  space('post', '/restart', (journey, id) => journey.restartSpace(id));
  space('delete', '', (journey, id, req) => journey.removeSpace(id, { allowUnsaved: req.query?.unsavedChats === 'delete' }));
  route('get', '/logins', journey => journey.readHostLogins());
  route('get', '/custom-providers', (journey, req) => journey.readHostCustomProviders(directory(req)));
  route('get', '/catalog-providers', (journey, req) => journey.readHostCatalogProviders(directory(req)));
  space('post', '/grants', (journey, id, req) => journey.grantAccess(id, body(req)));
  space('post', '/network/domains', (journey, id, req) => journey.openDomain(id, body(req)));
  space('post', '/setup', (journey, id, req) => journey.runSetup(id, body(req)));
  space('get', '/setup', (journey, id) => journey.readSetup(id));
  space('get', '/journal', (journey, id) => journey.readJournal(id));
  space('get', '/apply', (journey, id) => journey.previewApply(id));
  space('post', '/apply', (journey, id, req) => journey.applySpace(id, body(req)));
};
