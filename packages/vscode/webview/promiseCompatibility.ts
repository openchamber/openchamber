import * as resolvers from '../src/promiseResolvers';

if (!('withResolvers' in Promise)) {
  Object.defineProperty(Promise, 'withResolvers', {
    value: resolvers['Promise.withResolvers'],
    configurable: true,
    writable: true,
  });
}
