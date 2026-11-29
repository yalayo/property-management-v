(ns app.worker.cf
	(:require [shadow.cljs.modern]))

(defn- constructor? [form]
	(when (and (list? form)
						 (= 'constructor (first form)))
		form))

(defmacro defclass [name fields & specs]
	(let [[_ args & body] (some constructor? specs)
				specs (remove constructor? specs)
				specs (when-not (and (= 1 (count specs))
														 (= 'Object (first specs)))
								specs)
				ctor-args (or args ['this])
				this-sym  (first ctor-args)]
		`(shadow.cljs.modern/defclass ~name
			 (~'extends ~(:extends (meta name)))

			 ~@(for [field fields]
					 (if (contains? (meta field) :default)
						 `(~'field ~field ~(:default (meta field)))
						 `(~'field ~field)))

			 ;; `super` (the real Cloudflare DurableObject base class) does NOT
			 ;; assign `this.ctx`/`this.env` itself, so every declared field that
			 ;; shares a name with a constructor arg must be set explicitly here —
			 ;; otherwise methods referencing it by bare name (e.g. `ctx` inside
			 ;; `step`) read `this.<field>` as undefined in production.
			 (~'constructor ~ctor-args
				 ~@body
				 ~@(for [field fields]
						 `(set! (~(symbol (str ".-" field)) ~this-sym) ~field)))

			 ~@specs)))