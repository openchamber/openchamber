import fs from 'node:fs';
import path from 'node:path';

export const leadPolicyPlugin = (rewritten, electronRoot) => ({
  name: 'openchamber-lead-policy',
  setup(build) {
    build.onResolve({ filter: /^openchamber:lead-policy$/ }, () => ({
      path: path.join(electronRoot, '../host-shared/lib/session-lead/lead-policy.ts'),
    }));
    build.onLoad({ filter: /[/\\]@opencode[/\\]server[/\\]dist[/\\]chunks[/\\][^/\\]+\.js$/ }, async ({ path }) => {
      const code = await Bun.file(path).text();
      if (code.includes('Context.Reference("@opencode/server/InternalRequest"') &&
          code.includes('Context.add(context, InternalRequest, true)')) rewritten.add('internal');
    });
    build.onLoad({ filter: /[/\\]@opencode[/\\]core[/\\]dist[/\\]chunks[/\\][^/\\]+\.js$/ }, async ({ path }) => {
      const code = await fs.promises.readFile(path, 'utf8');
      if (!code.includes('"SessionContext.select"') && !code.includes('const base = configuration.policy;')) return;
      return { contents: applyLeadPolicy(code, rewritten) };
    });
  },
});

export function applyLeadPolicy(code, rewritten) {
  let contents = code;
  const replace = (marker, value) => {
    if (contents.split(marker).length !== 2) throw new Error(`Review OpenCode lead permissions: ${marker}`);
    contents = contents.replace(marker, value);
  };
  if (code.includes('"SessionContext.select"')) {
    replace('agent.info.permissions, session.permissions ?? []', 'agent.info.permissions, ocLead.leadPermissions(session)');
    rewritten.add('catalog');
  }
  if (code.includes('const base = configuration.policy;')) {
    replace('Service83.of({ ask, assert, assertNotDenied,', `Service83.of({
    openchamberLead: id => Effect.map(sessions.get(id), session => !!session && ocLead.isLeadSession(session)),
    ask, assert, assertNotDenied,`);
    replace('metadata: input.metadata,\n      source: row(input.source),', `metadata: input.action === "opencode_api"
        ? { ...input.metadata, openchamberServerGuard: true } : input.metadata,
      source: row(input.source),`);
    replace('side: !!session.fork && (yield* sessions.sideParent(sessionID))', 'session, side: !!session.fork && (yield* sessions.sideParent(sessionID))');
    replace('const base = configuration.policy;', `const base = configuration.policy;
    if (ocLead.leadDenied(configuration.session, input.action, input.resources))
      return { effect: "deny", message: ocLead.leadRefusal, policy: base };`);
    rewritten.add('permission');
  }
  const handlers = code.includes('.handle("session.update",');
  const projector = code.includes('case SessionEvent2.MetadataUpdated.type:');
  if (handlers || projector) {
    contents = `import { Context as OcContext } from "effect";
import { isDeepStrictEqual as ocEqual } from "node:util";
const ocScript = OcContext.Reference("@opencode/server/InternalRequest", { defaultValue: () => false });
${contents}`;
  }
  if (handlers) {
    const guard = (name, condition) => {
      const marker = `.handle("session.${name}", Effect.fnUntraced(function* (ctx) {`;
      replace(marker, `${marker}
    if ((yield* ocScript) && (${condition}))
      return yield* new InvalidRequestError({ message: ocLead.metadataRefusal });`);
    };
    guard('create', `ctx.payload.metadata?.openchamber !== undefined ||
      (ctx.payload.metadata === undefined && ctx.payload.parentID &&
       (yield* requireSession(ctx.payload.parentID)).metadata?.openchamber !== undefined)`);
    guard('fork', '(yield* requireSession(ctx.params.sessionID)).metadata?.openchamber !== undefined');
    guard('update', `ctx.payload.metadata !== undefined &&
      !ocEqual(ctx.payload.metadata?.openchamber, (yield* requireSession(ctx.params.sessionID)).metadata?.openchamber)`);
    rewritten.add('handlers');
  }
  if (projector) {
    replace('writeStored3(event.data.metadata, cwd)', 'writeStored3((yield* ocScript) ? ocLead.preserveControl(event.data.metadata, row?.metadata) : event.data.metadata, cwd)');
    replace('writeStored2(parent.metadata, side)', 'writeStored2((yield* ocScript) ? ocLead.preserveControl(parent.metadata) : parent.metadata, side)');
    replace('writeStored3(event.data.metadata, undefined)', 'writeStored3((yield* ocScript) ? ocLead.preserveControl(event.data.metadata) : event.data.metadata, undefined)');
    rewritten.add('projector');
  }
  return `import * as ocLead from "openchamber:lead-policy";\n${contents}`;
}

export const chatCardsPlugin = (rewritten) => ({
  name: 'chat-cards',
  setup(build) {
    build.onLoad({ filter: /[/\\]@opencode[/\\]core[/\\]dist[/\\]chunks[/\\][^/\\]+\.js$/ }, async ({ path }) => {
      const code = await fs.promises.readFile(path, 'utf8');
      if (!code.includes('function progressHooks(record, keys, shown, settled)')) return;
      const start = 'const call = nestedCall(context.id, options.executeTool(name, tool, input, {';
      const finish = 'const args = displayInput(input);';
      const progress = 'codemode: true,\n            progress: () => Effect.void,';
      const run = 'Effect.provideService(Run, {\n        offers,';
      const lookup = 'const id = path.replaceAll(".", "_");\n    const registration = registry.get(id);';
      for (const marker of [start, finish, progress, run, lookup]) {
        if (code.split(marker).length !== 2) throw new Error(`Review Code Mode card handling: ${marker}`);
      }
      rewritten.add(path);
      const guarded = code.replace(run, `${run}
        openchamberLead: () => options.permission.openchamberLead(context.sessionID),`)
        .replace(lookup, `${lookup}
    if (!inventory.tools.has(id) && ocLead.leadTools.includes(id) &&
        (path === id || path === id.replaceAll("_", "."))) {
      const direct = registration && adaptTool(inventory, id, registration);
      return {
        offered: Run.use(run => run.openchamberLead
          ? Effect.map(run.openchamberLead(), lead => lead || !!direct && run.offers(id))
          : Effect.succeed(!!direct && run.offers(id))),
        tool: Tool.make({
          description: "", input: { type: "object" }, output: {},
          execute: (input, ctx) => Run.use(run => {
            const deny = Effect.fail(new Error(ocLead.leadRefusal));
            if (!direct || !run.offers(id)) return deny;
            return Effect.flatMap(run.openchamberLead(), lead => lead ? deny : direct.execute(input, ctx));
          })
        })
      };
    }`);
      return { contents: `import * as ocLead from "openchamber:lead-policy";\n` + guarded.replace(start, `
          let chatCard = false;
          if (["openchamber_render", "openchamber_secret", "openchamber_image", "openchamber_workflow"].includes(name)) {
            yield* record((items) => {
              const row = keys.get(key);
              if (row === undefined || !items[row]) return;
              const full = name === "openchamber_render" || name === "openchamber_secret";
              const size = full ? JSON.stringify(input).length : 0;
              if (shown.chars + size > ROW_BUDGET_CHARS) return;
              shown.chars += size;
              items[row] = { ...items[row], ...(full ? { input } : {}), metadata: { openchamberCallID: id } };
              chatCard = true;
            });
          }
          ${start}
            openchamberChatCard: chatCard,`).replace(finish, `
              if (items[row].metadata?.openchamberCallID === id) {
                items[row] = { ...items[row], metadata: { ...metadata, openchamberCallID: id } };
                return;
              }
              ${finish}`).replace(progress, `codemode: true,
            progress: (update) => chatCard ? record((items) => {
              const row = keys.get(key);
              if (row !== undefined && items[row]) items[row] = { ...items[row], metadata: { ...update, openchamberCallID: id } };
            }) : Effect.void,`) };
    });
  },
});

export const singleCorePlugin = (coreDir) => ({
  name: 'opencode-single-core',
  setup(build) {
    build.onResolve({ filter: /^@opencode\/core\// }, (args) => ({
      path: path.join(coreDir, 'dist', `${args.path.slice('@opencode/core/'.length)}.js`),
    }));
  },
});
