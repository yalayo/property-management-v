// Stub for the native `cloudflare:workers` module, which only exists inside
// the real Workers runtime. The :test build (plain Node) resolves imports of
// "cloudflare:workers" to this file instead (see shadow-cljs.edn's :test
// :js-options :resolve) purely so namespaces that `extends DurableObject`
// (app.worker.fints, app.worker.email) can load for unit testing — nothing
// here needs real Durable Object behavior. Must be ES module syntax —
// shadow-cljs's :target :file resolution expects named `export`s, not
// CommonJS `module.exports`.
//
// Deliberately does NOT assign `this.ctx`/`this.env` — the real base class
// doesn't either. Subclasses (via app.worker.cf/defclass) must assign their
// own fields after `super()`; an empty constructor here is what caught that
// this assignment was previously missing, which worked locally (against an
// earlier, over-helpful version of this stub) but threw in production.
export class DurableObject {
  constructor(_ctx, _env) {}
}
