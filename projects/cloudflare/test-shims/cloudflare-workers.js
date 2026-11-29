// Stub for the native `cloudflare:workers` module, which only exists inside
// the real Workers runtime. The :test build (plain Node) resolves imports of
// "cloudflare:workers" to this file instead (see shadow-cljs.edn's :test
// :js-options :resolve) purely so namespaces that `extends DurableObject`
// (app.worker.fints, app.worker.email) can load for unit testing — nothing
// here needs real Durable Object behavior. Must be ES module syntax —
// shadow-cljs's :target :file resolution expects named `export`s, not
// CommonJS `module.exports`.
export class DurableObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }
}
