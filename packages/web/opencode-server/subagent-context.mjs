import { compacted, contextReading, formatContext } from '../server/lib/dispatch-results/context.ts';

const limit = 50;

export const subagentBody = (Effect, Model, { store, instances }, sessionID, body) => {
  const read = (type) => store.messagesWithRefs({ sessionID, order: 'desc', limit, type });
  return Effect.gen(function* () {
    const history = yield* read();
    const reading = contextReading(history);
    if (!reading) return body;
    const { used, model } = reading;
    const compactions = history.length < limit ? history : yield* read('compaction').pipe(Effect.orElseSucceed(() => undefined));
    const count = compactions && compactions.length < limit ? compactions.filter(compacted).length : undefined;
    const info = model && (yield* Effect.gen(function* () {
      const child = yield* store.get(sessionID);
      if (!child || !(yield* instances.live(child))) return;
      return yield* Model.Service.use(models => models.get(model.providerID, model.id)).pipe(instances.provide(child));
    }).pipe(Effect.catchCause(() => Effect.succeed(undefined))));
    const context = formatContext(used, info?.limit?.context, count);
    return body === context || body.startsWith(`${context}\n`) ? body : `${context}\n${body}`;
  }).pipe(Effect.interruptible, Effect.timeout(250), Effect.catchCause(() => Effect.succeed(body)));
};
