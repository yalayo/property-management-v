(ns app.core.system
  (:require [app.core.rules.sign-up :as sign-up]
            [app.core.rules.sign-in :as sign-in]))

(def command->fn {})

(defn run [state commands]
  (reduce
   (fn [state {:keys [command args]}]
     (if-let [fn (get command->fn command)]
       (apply fn state args)
       (throw
        (ex-info (str "Unknown command: " command ", args:" args)
                 {:command command :arg args}))))
   state commands))

(defn process
  "Pure command dispatcher. Takes a context map with :command :data :db-user :provided-hash.
  Returns a result map; no side effects."
  [{:keys [command data db-user provided-hash]}]
  (case command
    :user-sign-up
    (sign-up/validate {:email    (get data :email)
                       :name     (get data :name "")
                       :password (get data :password)
                       :db-user  db-user})

    :user-sign-in
    (sign-in/validate {:db-user       db-user
                       :provided-hash provided-hash})

    :create-property
    (let [{:keys [name address]} data]
      (if (or (nil? name) (nil? address))
        {:error :missing-required-fields}
        {:action :create-property
         :entity {:name             name
                  :address          address
                  :city             (get data :city)
                  :postal-code      (get data :postal-code)
                  :country          (or (get data :country) "Germany")
                  :units            (or (get data :units) 1)
                  :acquisition-date (get data :acquisition-date)
                  :purchase-price   (get data :purchase-price)
                  :current-value    (get data :current-value)
                  :land-value       (get data :land-value)
                  :building-value   (get data :building-value)
                  :ownership-share  (get data :ownership-share)
                  :living-area-m2   (get data :living-area-m2)
                  :rental-area-m2   (get data :rental-area-m2)
                  :year-built       (get data :year-built)
                  :usage            (get data :usage)}}))

    :update-property
    {:action  :update-property
     :updates {:name             (get data :name)
               :address          (get data :address)
               :city             (get data :city)
               :postal-code      (get data :postal-code)
               :country          (get data :country)
               :units            (get data :units)
               :purchase-price   (get data :purchase-price)
               :current-value    (get data :current-value)
               :iban                 (get data :iban)
               :bank-name            (get data :bank-name)
               :landlord-name        (get data :landlord-name)
               :landlord-street      (get data :landlord-street)
               :landlord-postal-city (get data :landlord-postal-city)
               :acquisition-date (get data :acquisition-date)
               :land-value       (get data :land-value)
               :building-value   (get data :building-value)
               :ownership-share  (get data :ownership-share)
               :living-area-m2   (get data :living-area-m2)
               :rental-area-m2   (get data :rental-area-m2)
               :year-built       (get data :year-built)
               :usage            (get data :usage)}}

    :create-apartment
    (let [{:keys [property-id code]} data]
      (if (or (nil? property-id) (nil? code))
        {:error :missing-required-fields}
        {:action :create-apartment
         :entity {:property-id       property-id
                  :code              code
                  :wohnflaeche       (get data :wohnflaeche)
                  :market-rent       (get data :market-rent)
                  :strom-zaehler-nr  (get data :strom-zaehler-nr)
                  :wasser-zaehler-nrn (get data :wasser-zaehler-nrn)
                  :special           (get data :special)
                  :special-key       (get data :special-key)
                  :miteigentumsanteile (get data :miteigentumsanteile)}}))

    :update-apartment
    {:action  :update-apartment
     :updates {:code              (get data :code)
               :occupied          (get data :occupied)
               :wohnflaeche       (get data :wohnflaeche)
               :market-rent       (get data :market-rent)
               :strom-zaehler-nr  (get data :strom-zaehler-nr)
               :wasser-zaehler-nrn (get data :wasser-zaehler-nrn)
               :leerstand         (get data :leerstand)
               :special           (get data :special)
               :special-key       (get data :special-key)
               :miteigentumsanteile (get data :miteigentumsanteile)}}

    :create-tenant
    (let [{:keys [first-name last-name]} data]
      (if (or (nil? last-name) (= "" last-name))
        {:error :missing-required-fields}
        {:action :create-tenant
         :entity {:apartment-id       (get data :apartment-id)
                  :first-name         (or first-name "")
                  :last-name          last-name
                  :email              (or (get data :email) "")
                  :phone              (or (get data :phone) "")
                  :start-date         (or (get data :start-date) "")
                  :end-date           (or (get data :end-date) "")
                  :birthday           (get data :birthday)
                  :household-members  (get data :household-members)
                  :street             (get data :street)
                  :postal-city        (get data :postal-city)}}))

    :update-tenant
    {:action  :update-tenant
     :updates {:first-name        (get data :first-name)
               :last-name         (get data :last-name)
               :email             (get data :email)
               :phone             (get data :phone)
               :start-date        (get data :start-date)
               :end-date          (get data :end-date)
               :birthday          (get data :birthday)
               :household-members (get data :household-members)
               :residents-count   (get data :residents-count)
               :kaltmiete         (get data :kaltmiete)
               :nebenkosten-warm  (get data :nebenkosten-warm)
               :deposit           (get data :deposit)
               :street            (get data :street)
               :postal-city       (get data :postal-city)
               :archived          (get data :archived)}}

    :create-owner
    (let [{:keys [apartment-id name]} data]
      (if (or (nil? apartment-id) (nil? name) (= "" name))
        {:error :missing-required-fields}
        {:action :create-owner
         :entity {:apartment-id apartment-id
                  :name         name
                  :email        (get data :email)
                  :phone        (get data :phone)
                  :start-date   (get data :start-date)
                  :end-date     (get data :end-date)}}))

    :update-owner
    {:action  :update-owner
     :updates {:name       (get data :name)
               :email      (get data :email)
               :phone      (get data :phone)
               :start-date (get data :start-date)
               :end-date   (get data :end-date)}}

    :create-wirtschaftsplan
    (let [{:keys [property-id year]} data]
      (if (or (nil? property-id) (nil? year))
        {:error :missing-required-fields}
        {:action :create-wirtschaftsplan
         :entity {:property-id            property-id
                  :year                   year
                  :cost-allocation-method (or (get data :cost-allocation-method) "miteigentumsanteile")
                  :ruecklage-target       (get data :ruecklage-target)
                  :status                 (or (get data :status) "entwurf")}}))

    :update-wirtschaftsplan
    {:action  :update-wirtschaftsplan
     :updates {:cost-allocation-method (get data :cost-allocation-method)
               :ruecklage-target       (get data :ruecklage-target)
               :ruecklage-balance      (get data :ruecklage-balance)
               :status                 (get data :status)}}

    :create-wirtschaftsplan-line
    (let [{:keys [wirtschaftsplan-id line amount]} data]
      (if (or (nil? wirtschaftsplan-id) (nil? line) (nil? amount))
        {:error :missing-required-fields}
        {:action :create-wirtschaftsplan-line
         :entity {:wirtschaftsplan-id wirtschaftsplan-id
                  :line               line
                  :amount             amount}}))

    :update-wirtschaftsplan-line
    {:action  :update-wirtschaftsplan-line
     :updates {:line   (get data :line)
               :amount (get data :amount)}}

    :create-versammlung
    (let [{:keys [property-id date]} data]
      (if (or (nil? property-id) (nil? date))
        {:error :missing-required-fields}
        {:action :create-versammlung
         :entity {:property-id     property-id
                  :date            date
                  :location        (get data :location)
                  :status          (or (get data :status) "geplant")
                  :protocol-notes  (get data :protocol-notes)}}))

    :update-versammlung
    {:action  :update-versammlung
     :updates {:date           (get data :date)
               :location       (get data :location)
               :status         (get data :status)
               :protocol-notes (get data :protocol-notes)}}

    ;; §25 Abs. 1 WEG: simple majority of votes CAST; abstentions excluded
    ;; from the base. §25 Abs. 3 WEG (2020 reform): quorum requirement
    ;; abolished — no quorum field is modeled here, deliberately.
    :create-beschluss
    (let [{:keys [property-id title]} data]
      (if (or (nil? property-id) (nil? title) (= "" title))
        {:error :missing-required-fields}
        {:action :create-beschluss
         :entity {:property-id         property-id
                  :versammlung-id      (get data :versammlung-id)
                  :title               title
                  :description         (get data :description)
                  :voting-method       (or (get data :voting-method) "kopfprinzip")
                  :votes-for           (or (get data :votes-for) 0)
                  :votes-against       (or (get data :votes-against) 0)
                  :votes-abstain       (or (get data :votes-abstain) 0)
                  :wirtschaftsplan-id  (get data :wirtschaftsplan-id)
                  :status              "offen"}}))

    :update-beschluss
    {:action  :update-beschluss
     :updates {:title         (get data :title)
               :description   (get data :description)
               :voting-method (get data :voting-method)
               :votes-for     (get data :votes-for)
               :votes-against (get data :votes-against)
               :votes-abstain (get data :votes-abstain)}}

    ;; §28 WEG — the annual settlement reconciling actual costs against the
    ;; Wirtschaftsplan budget. Per-owner Nachzahlung/Guthaben is computed
    ;; client-side (same approach the rental NebenkostenAbrechnung already
    ;; uses), so this entity only carries the aggregate actual costs.
    :create-jahresabrechnung
    (let [{:keys [property-id year]} data]
      (if (or (nil? property-id) (nil? year))
        {:error :missing-required-fields}
        {:action :create-jahresabrechnung
         :entity {:property-id         property-id
                  :year                year
                  :wirtschaftsplan-id  (get data :wirtschaftsplan-id)
                  :actual-total-costs  (or (get data :actual-total-costs) 0)
                  :status              (or (get data :status) "entwurf")}}))

    :update-jahresabrechnung
    {:action  :update-jahresabrechnung
     :updates {:actual-total-costs (get data :actual-total-costs)
               :status             (get data :status)
               :wirtschaftsplan-id (get data :wirtschaftsplan-id)}}

    :start-onboarding
    (let [{:keys [apartment-id email]} data]
      (if (or (nil? apartment-id) (nil? email) (empty? email))
        {:error :missing-required-fields}
        {:action :start-onboarding
         :entity {:apartment-id apartment-id
                  :email        email}}))

    :create-garage
    (let [{:keys [property-id code]} data]
      (if (or (nil? property-id) (nil? code))
        {:error :missing-required-fields}
        {:action :create-garage
         :entity {:property-id  property-id
                  :code         code
                  :flaeche      (get data :flaeche)
                  :monthly-rent (get data :monthly-rent)}}))

    :update-garage
    {:action  :update-garage
     :updates {:code         (get data :code)
               :occupied     (get data :occupied)
               :flaeche      (get data :flaeche)
               :monthly-rent (get data :monthly-rent)}}

    {:error :unknown-command}))

(defn init []
  (let [state (atom {})]
    {:state    state
     :dispatch (fn [cmd args]
                 (swap! state #(run % [{:command cmd :args args}])))
     :run      (fn [commands]
                 (swap! state run commands))
     :process  process}))

(defn stop [state]
  (reset! state {})
  nil)
