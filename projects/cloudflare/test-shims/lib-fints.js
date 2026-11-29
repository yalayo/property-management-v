// Stub for the `lib-fints` npm package, which ships ESM-only exports (no
// "require" condition), so the :test build's generated CommonJS shim can't
// `require()` it directly. Redirected here (see shadow-cljs.edn's :test
// :js-options :resolve) purely so app.worker.fints can load for unit
// testing; nothing here implements real FinTS protocol behavior. Must be ES
// module syntax — shadow-cljs's :target :file resolution expects named
// `export`s, not CommonJS `module.exports`.
export class FinTSConfig {
  static forFirstTimeUse() { return new FinTSConfig(); }
}
export class FinTSClient {
  constructor() {}
}
