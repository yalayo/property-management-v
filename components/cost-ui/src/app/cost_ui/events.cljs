(ns app.cost-ui.events
  (:require [re-frame.core :as re-frame]))

;; ── Property costs ────────────────────────────────────────────────────────

(re-frame/reg-event-fx
 ::load-costs
 (fn [{:keys [db]} [_ property-id]]
   {:db       (-> db
                  (assoc-in [:costs :loading?] true)
                  (assoc-in [:costs :property-id] property-id))
    :dispatch [:app.core-ui.events/query
               {:entity :cost :property-id property-id}
               [::costs-loaded]
               [::costs-error]]}))

(re-frame/reg-event-db
 ::costs-loaded
 (fn [db [_ {:keys [costs]}]]
   (-> db
       (assoc-in [:costs :list] costs)
       (assoc-in [:costs :loading?] false))))

(re-frame/reg-event-db
 ::costs-error
 (fn [db _]
   (assoc-in db [:costs :loading?] false)))

(re-frame/reg-event-fx
 ::create-cost
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:costs :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-cost
               data
               [::cost-mutated]
               [::cost-error]]}))

(re-frame/reg-event-fx
 ::update-cost
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:costs :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-cost
               data
               [::cost-mutated]
               [::cost-error]]}))

(re-frame/reg-event-fx
 ::delete-cost
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:costs :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-cost
               {:id id}
               [::cost-mutated]
               [::cost-error]]}))

(re-frame/reg-event-fx
 ::cost-mutated
 (fn [{:keys [db]} _]
   (let [property-id  (get-in db [:costs :property-id])
         apartment-id (get-in db [:apartment-costs :apartment-id])]
     {:db         (assoc-in db [:costs :saving?] false)
      :dispatch-n (cond-> [[::load-costs property-id]
                            [::load-all-costs]
                            [::load-all-apt-costs]]
                    apartment-id (conj [::load-apartment-costs apartment-id]))})))

(re-frame/reg-event-db
 ::cost-error
 (fn [db _]
   (assoc-in db [:costs :saving?] false)))

;; ── Apartment costs ───────────────────────────────────────────────────────

(re-frame/reg-event-fx
 ::load-apartment-costs
 (fn [{:keys [db]} [_ apartment-id]]
   {:db       (-> db
                  (assoc-in [:apartment-costs :loading?] true)
                  (assoc-in [:apartment-costs :apartment-id] apartment-id))
    :dispatch [:app.core-ui.events/query
               {:entity :apartment-cost :apartment-id apartment-id}
               [::apt-costs-loaded]
               [::apt-costs-error]]}))

(re-frame/reg-event-db
 ::apt-costs-loaded
 (fn [db [_ {:keys [costs]}]]
   (-> db
       (assoc-in [:apartment-costs :list] costs)
       (assoc-in [:apartment-costs :loading?] false))))

(re-frame/reg-event-db
 ::apt-costs-error
 (fn [db _]
   (assoc-in db [:apartment-costs :loading?] false)))

(re-frame/reg-event-fx
 ::create-apartment-cost
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:apartment-costs :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-apartment-cost
               data
               [::apt-cost-mutated]
               [::apt-cost-error]]}))

(re-frame/reg-event-fx
 ::update-apartment-cost
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:apartment-costs :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-apartment-cost
               data
               [::apt-cost-mutated]
               [::apt-cost-error]]}))

(re-frame/reg-event-fx
 ::delete-apartment-cost
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:apartment-costs :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-apartment-cost
               {:id id}
               [::apt-cost-mutated]
               [::apt-cost-error]]}))

(re-frame/reg-event-fx
 ::apt-cost-mutated
 (fn [{:keys [db]} _]
   (let [apartment-id (get-in db [:apartment-costs :apartment-id])]
     {:db         (-> db
                      (assoc-in [:apartment-costs :saving?]    false)
                      (assoc-in [:apartment-costs :save-error?] false))
      ;; Without a selected apartment, ::load-apartment-costs would fall back
      ;; to the org-wide query and pollute the per-apartment list.
      :dispatch-n (cond-> [[::load-all-apt-costs]]
                    apartment-id (conj [::load-apartment-costs apartment-id]))})))

(re-frame/reg-event-db
 ::apt-cost-error
 (fn [db [_ error]]
   (js/console.error "Apartment cost save failed:" (clj->js error))
   (-> db
       (assoc-in [:apartment-costs :saving?]    false)
       (assoc-in [:apartment-costs :save-error?] true))))

(re-frame/reg-event-db
 ::clear-apt-cost-error
 (fn [db _]
   (assoc-in db [:apartment-costs :save-error?] false)))

;; ── Org-wide queries (analytics / accounting) ────────────────────────────

(re-frame/reg-event-fx
 ::load-all-costs
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:all-costs :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :cost}
               [::all-costs-loaded]
               [::all-costs-error]]}))

(re-frame/reg-event-db
 ::all-costs-loaded
 (fn [db [_ {:keys [costs]}]]
   (-> db
       (assoc-in [:all-costs :list] costs)
       (assoc-in [:all-costs :loading?] false))))

(re-frame/reg-event-db
 ::all-costs-error
 (fn [db _]
   (assoc-in db [:all-costs :loading?] false)))

(re-frame/reg-event-fx
 ::load-all-apt-costs
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:all-apt-costs :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :apartment-cost}
               [::all-apt-costs-loaded]
               [::all-apt-costs-error]]}))

(re-frame/reg-event-db
 ::all-apt-costs-loaded
 (fn [db [_ {:keys [costs]}]]
   (-> db
       (assoc-in [:all-apt-costs :list] costs)
       (assoc-in [:all-apt-costs :loading?] false))))

(re-frame/reg-event-db
 ::all-apt-costs-error
 (fn [db _]
   (assoc-in db [:all-apt-costs :loading?] false)))

(re-frame/reg-event-fx
 ::load-all-rent-payments
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:all-rent-payments :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :rent-payment}
               [::all-rent-payments-loaded]
               [::all-rent-payments-error]]}))

(re-frame/reg-event-db
 ::all-rent-payments-loaded
 (fn [db [_ {:keys [rent-payments]}]]
   (-> db
       (assoc-in [:all-rent-payments :list] rent-payments)
       (assoc-in [:all-rent-payments :loading?] false))))

(re-frame/reg-event-db
 ::all-rent-payments-error
 (fn [db _]
   (assoc-in db [:all-rent-payments :loading?] false)))

;; ── Mandatory expense config (per property) ──────────────────────────────

(re-frame/reg-event-fx
 ::load-mandatory-expense-configs
 (fn [{:keys [db]} [_ property-id]]
   {:db       (-> db
                  (assoc-in [:mandatory-expense-configs :loading?] true)
                  (assoc-in [:mandatory-expense-configs :property-id] property-id))
    :dispatch [:app.core-ui.events/query
               {:entity :mandatory-expense-config :property-id property-id}
               [::mandatory-expense-configs-loaded]
               [::mandatory-expense-configs-error]]}))

(re-frame/reg-event-db
 ::mandatory-expense-configs-loaded
 (fn [db [_ {:keys [mandatory-expense-configs]}]]
   (-> db
       (assoc-in [:mandatory-expense-configs :list] mandatory-expense-configs)
       (assoc-in [:mandatory-expense-configs :loading?] false))))

(re-frame/reg-event-db
 ::mandatory-expense-configs-error
 (fn [db _]
   (assoc-in db [:mandatory-expense-configs :loading?] false)))

(re-frame/reg-event-fx
 ::load-all-mandatory-expense-configs
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:all-mandatory-expense-configs :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :mandatory-expense-config}
               [::all-mandatory-expense-configs-loaded]
               [::all-mandatory-expense-configs-error]]}))

(re-frame/reg-event-db
 ::all-mandatory-expense-configs-loaded
 (fn [db [_ {:keys [mandatory-expense-configs]}]]
   (-> db
       (assoc-in [:all-mandatory-expense-configs :list] mandatory-expense-configs)
       (assoc-in [:all-mandatory-expense-configs :loading?] false))))

(re-frame/reg-event-db
 ::all-mandatory-expense-configs-error
 (fn [db _]
   (assoc-in db [:all-mandatory-expense-configs :loading?] false)))

(re-frame/reg-event-fx
 ::set-mandatory-expense-configs
 (fn [{:keys [db]} [_ property-id expense-type-keys]]
   {:db       (assoc-in db [:mandatory-expense-configs :saving?] true)
    :dispatch [:app.core-ui.events/command
               :set-mandatory-expense-configs
               {:property-id property-id :expense-type-keys expense-type-keys}
               [::mandatory-expense-configs-mutated property-id]
               [::mandatory-expense-configs-save-error]]}))

(re-frame/reg-event-fx
 ::mandatory-expense-configs-mutated
 (fn [{:keys [db]} [_ property-id _result]]
   {:db         (assoc-in db [:mandatory-expense-configs :saving?] false)
    :dispatch-n [[::load-mandatory-expense-configs property-id]
                 [::load-all-mandatory-expense-configs]]}))

(re-frame/reg-event-db
 ::mandatory-expense-configs-save-error
 (fn [db _]
   (assoc-in db [:mandatory-expense-configs :saving?] false)))

;; ── Expense types ─────────────────────────────────────────────────────────

(re-frame/reg-event-fx
 ::load-expense-types
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:expense-types :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :expense-type}
               [::expense-types-loaded]
               [::expense-types-error]]}))

(re-frame/reg-event-db
 ::expense-types-loaded
 (fn [db [_ {:keys [expense-types]}]]
   (-> db
       (assoc-in [:expense-types :list] expense-types)
       (assoc-in [:expense-types :loading?] false))))

(re-frame/reg-event-db
 ::expense-types-error
 (fn [db _]
   (assoc-in db [:expense-types :loading?] false)))

(re-frame/reg-event-fx
 ::create-expense-type
 (fn [{:keys [db]} [_ {:keys [key name-en name-de distribution-method]}]]
   {:db       (assoc-in db [:expense-types :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-expense-type
               {:key                 key
                :name-en             name-en
                :name-de             name-de
                :distribution-method distribution-method}
               [::expense-type-mutated]
               [::expense-type-error]]}))

(re-frame/reg-event-fx
 ::update-expense-type
 (fn [{:keys [db]} [_ {:keys [id name-en name-de distribution-method]}]]
   {:db       (assoc-in db [:expense-types :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-expense-type
               {:id                  id
                :name-en             name-en
                :name-de             name-de
                :distribution-method distribution-method}
               [::expense-type-mutated]
               [::expense-type-error]]}))

(re-frame/reg-event-fx
 ::delete-expense-type
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:expense-types :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-expense-type
               {:id id}
               [::expense-type-mutated]
               [::expense-type-error]]}))

(re-frame/reg-event-fx
 ::expense-type-mutated
 (fn [{:keys [db]} _]
   {:db       (-> db
                  (assoc-in [:expense-types :saving?] false)
                  (assoc-in [:expense-types :save-error] false))
    :dispatch [::load-expense-types]}))

(re-frame/reg-event-db
 ::expense-type-error
 (fn [db _]
   (-> db
       (assoc-in [:expense-types :saving?] false)
       (assoc-in [:expense-types :save-error] true))))

;; ── Bank accounts ─────────────────────────────────────────────────────────

(re-frame/reg-event-fx
 ::load-bank-accounts
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:bank-accounts :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :bank-account}
               [::bank-accounts-loaded]
               [::bank-accounts-error]]}))

(re-frame/reg-event-db
 ::bank-accounts-loaded
 (fn [db [_ {:keys [bank-accounts]}]]
   (-> db
       (assoc-in [:bank-accounts :list] bank-accounts)
       (assoc-in [:bank-accounts :loading?] false))))

(re-frame/reg-event-db
 ::bank-accounts-error
 (fn [db _]
   (assoc-in db [:bank-accounts :loading?] false)))

(re-frame/reg-event-fx
 ::create-bank-account
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:bank-accounts :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-bank-account
               data
               [::bank-account-mutated]
               [::bank-account-error]]}))

(re-frame/reg-event-fx
 ::update-bank-account
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:bank-accounts :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-bank-account
               data
               [::bank-account-mutated]
               [::bank-account-error]]}))

(re-frame/reg-event-fx
 ::delete-bank-account
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:bank-accounts :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-bank-account
               {:id id}
               [::bank-account-mutated]
               [::bank-account-error]]}))

(re-frame/reg-event-fx
 ::bank-account-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:bank-accounts :saving?] false)
    :dispatch [::load-bank-accounts]}))

(re-frame/reg-event-db
 ::bank-account-error
 (fn [db _]
   (assoc-in db [:bank-accounts :saving?] false)))

;; ── Property Controlling (current-month liquidity + Soll/Ist) ───────────
;; Deliberately separate from the cost events above — this is a current-
;; status view, not derived from the annual `cost` entity.

(re-frame/reg-event-fx
 ::load-property-recurring-expenses
 (fn [{:keys [db]} [_ property-id]]
   {:db       (-> db
                  (assoc-in [:property-controlling :recurring-expenses :loading?] true)
                  (assoc-in [:property-controlling :property-id] property-id))
    :dispatch [:app.core-ui.events/query
               {:entity :property-recurring-expense :property-id property-id}
               [::property-recurring-expenses-loaded]
               [::property-recurring-expenses-error]]}))

(re-frame/reg-event-db
 ::property-recurring-expenses-loaded
 (fn [db [_ {:keys [property-recurring-expenses]}]]
   (-> db
       (assoc-in [:property-controlling :recurring-expenses :list] property-recurring-expenses)
       (assoc-in [:property-controlling :recurring-expenses :loading?] false))))

(re-frame/reg-event-db
 ::property-recurring-expenses-error
 (fn [db _]
   (assoc-in db [:property-controlling :recurring-expenses :loading?] false)))

(re-frame/reg-event-fx
 ::create-property-recurring-expense
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:property-controlling :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-property-recurring-expense
               data
               [::property-recurring-expense-mutated (:property-id data)]
               [::property-recurring-expense-error]]}))

(re-frame/reg-event-fx
 ::update-property-recurring-expense
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:property-controlling :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-property-recurring-expense
               data
               [::property-recurring-expense-mutated (get-in db [:property-controlling :property-id])]
               [::property-recurring-expense-error]]}))

(re-frame/reg-event-fx
 ::delete-property-recurring-expense
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:property-controlling :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-property-recurring-expense
               {:id id}
               [::property-recurring-expense-mutated (get-in db [:property-controlling :property-id])]
               [::property-recurring-expense-error]]}))

(re-frame/reg-event-fx
 ::property-recurring-expense-mutated
 (fn [{:keys [db]} [_ property-id _result]]
   {:db         (assoc-in db [:property-controlling :saving?] false)
    :dispatch-n [[::load-property-recurring-expenses property-id]
                 [::load-property-monthly-overview property-id
                  (get-in db [:property-controlling :year])
                  (get-in db [:property-controlling :month])]]}))

(re-frame/reg-event-db
 ::property-recurring-expense-error
 (fn [db _]
   (assoc-in db [:property-controlling :saving?] false)))

(re-frame/reg-event-fx
 ::load-property-cashflow-entries
 (fn [{:keys [db]} [_ property-id year]]
   {:db       (assoc-in db [:property-controlling :cashflow-entries :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :property-cashflow-entry :property-id property-id :year year}
               [::property-cashflow-entries-loaded]
               [::property-cashflow-entries-error]]}))

(re-frame/reg-event-db
 ::property-cashflow-entries-loaded
 (fn [db [_ {:keys [property-cashflow-entries]}]]
   (-> db
       (assoc-in [:property-controlling :cashflow-entries :list] property-cashflow-entries)
       (assoc-in [:property-controlling :cashflow-entries :loading?] false))))

(re-frame/reg-event-db
 ::property-cashflow-entries-error
 (fn [db _]
   (assoc-in db [:property-controlling :cashflow-entries :loading?] false)))

(re-frame/reg-event-fx
 ::create-property-cashflow-entry
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:property-controlling :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-property-cashflow-entry
               data
               [::property-cashflow-entry-mutated (:property-id data) (:year data)]
               [::property-cashflow-entry-error]]}))

(re-frame/reg-event-fx
 ::delete-property-cashflow-entry
 (fn [{:keys [db]} [_ id property-id year]]
   {:db       (assoc-in db [:property-controlling :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-property-cashflow-entry
               {:id id}
               [::property-cashflow-entry-mutated property-id year]
               [::property-cashflow-entry-error]]}))

(re-frame/reg-event-fx
 ::property-cashflow-entry-mutated
 (fn [{:keys [db]} [_ property-id year]]
   {:db         (assoc-in db [:property-controlling :saving?] false)
    :dispatch-n [[::load-property-cashflow-entries property-id year]
                 [::load-property-monthly-overview property-id year
                  (get-in db [:property-controlling :month])]]}))

(re-frame/reg-event-db
 ::property-cashflow-entry-error
 (fn [db _]
   (assoc-in db [:property-controlling :saving?] false)))

(re-frame/reg-event-fx
 ::load-property-monthly-overview
 (fn [{:keys [db]} [_ property-id year month]]
   {:db       (-> db
                  (assoc-in [:property-controlling :overview :loading?] true)
                  (assoc-in [:property-controlling :property-id] property-id)
                  (assoc-in [:property-controlling :year] year)
                  (assoc-in [:property-controlling :month] month))
    :dispatch [:app.core-ui.events/query
               {:entity :property-monthly-overview :property-id property-id :year year :month month}
               [::property-monthly-overview-loaded]
               [::property-monthly-overview-error]]}))

(re-frame/reg-event-db
 ::property-monthly-overview-loaded
 (fn [db [_ overview]]
   (-> db
       (assoc-in [:property-controlling :overview :data] overview)
       (assoc-in [:property-controlling :overview :loading?] false))))

(re-frame/reg-event-db
 ::property-monthly-overview-error
 (fn [db _]
   (assoc-in db [:property-controlling :overview :loading?] false)))

;; -- Org-wide rollup (Übersicht / Analysen) --

(re-frame/reg-event-fx
 ::load-org-monthly-controlling-overview
 (fn [{:keys [db]} [_ year month]]
   {:db       (assoc-in db [:org-controlling :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :org-monthly-controlling-overview :year year :month month}
               [::org-monthly-controlling-overview-loaded]
               [::org-monthly-controlling-overview-error]]}))

(re-frame/reg-event-db
 ::org-monthly-controlling-overview-loaded
 (fn [db [_ overview]]
   (-> db
       (assoc-in [:org-controlling :data] overview)
       (assoc-in [:org-controlling :loading?] false))))

(re-frame/reg-event-db
 ::org-monthly-controlling-overview-error
 (fn [db _]
   (assoc-in db [:org-controlling :loading?] false)))

;; ── Nebenkosten settlements ───────────────────────────────────────────────

(re-frame/reg-event-fx
 ::load-nebenkosten-settlements
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:nk-settlements :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :nk-settlement}
               [::nk-settlements-loaded]
               [::nk-settlements-error]]}))

(re-frame/reg-event-db
 ::nk-settlements-loaded
 (fn [db [_ {:keys [nebenkosten-settlements]}]]
   (-> db
       (assoc-in [:nk-settlements :list] (or nebenkosten-settlements []))
       (assoc-in [:nk-settlements :loading?] false))))

(re-frame/reg-event-db
 ::nk-settlements-error
 (fn [db _]
   (assoc-in db [:nk-settlements :loading?] false)))

(re-frame/reg-event-fx
 ::create-nebenkosten-settlement
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:nk-settlements :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-nebenkosten-settlement
               data
               [::nk-settlement-mutated]
               [::nk-settlement-error]]}))

(re-frame/reg-event-fx
 ::delete-nebenkosten-settlement
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:nk-settlements :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-nebenkosten-settlement
               {:id id}
               [::nk-settlement-mutated]
               [::nk-settlement-error]]}))

(re-frame/reg-event-fx
 ::nk-settlement-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:nk-settlements :saving?] false)
    :dispatch [::load-nebenkosten-settlements]}))

(re-frame/reg-event-db
 ::nk-settlement-error
 (fn [db _]
   (assoc-in db [:nk-settlements :saving?] false)))

;; ── NK outstanding markers (Nachzahlung als offen vorgemerkt) ─────────────

(re-frame/reg-event-fx
 ::load-nk-outstandings
 (fn [_ _]
   {:dispatch [:app.core-ui.events/query
               {:entity :nk-outstanding}
               [::nk-outstandings-loaded]
               [::nk-outstandings-error]]}))

(re-frame/reg-event-db
 ::nk-outstandings-loaded
 (fn [db [_ {:keys [nk-outstandings]}]]
   (assoc-in db [:nk-outstandings :list] (or nk-outstandings []))))

(re-frame/reg-event-db
 ::nk-outstandings-error
 (fn [db _]
   db))

(re-frame/reg-event-fx
 ::upsert-nk-outstanding
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:nk-outstandings :saving?] true)
    :dispatch [:app.core-ui.events/command
               :upsert-nk-outstanding
               data
               [::nk-outstanding-mutated]
               [::nk-outstanding-error]]}))

(re-frame/reg-event-fx
 ::delete-nk-outstanding
 (fn [{:keys [db]} [_ id reason]]
   {:db       (assoc-in db [:nk-outstandings :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-nk-outstanding
               {:id id :reason reason}
               [::nk-outstanding-mutated]
               [::nk-outstanding-error]]}))

(re-frame/reg-event-fx
 ::nk-outstanding-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:nk-outstandings :saving?] false)
    :dispatch [::load-nk-outstandings]}))

(re-frame/reg-event-db
 ::nk-outstanding-error
 (fn [db _]
   (assoc-in db [:nk-outstandings :saving?] false)))

;; ── NK explanation views (who opened a tenant's explanation, and when) ────

(re-frame/reg-event-fx
 ::load-nk-explanation-views
 (fn [_ _]
   {:dispatch [:app.core-ui.events/query
               {:entity :nk-explanation-view}
               [::nk-explanation-views-loaded]
               [::nk-explanation-view-error]]}))

(re-frame/reg-event-db
 ::nk-explanation-views-loaded
 (fn [db [_ {:keys [nk-explanation-views]}]]
   (assoc-in db [:nk-explanation-views :list] (or nk-explanation-views []))))

(re-frame/reg-event-fx
 ::record-nk-explanation-view
 (fn [_ [_ data]]
   {:dispatch [:app.core-ui.events/command
               :record-nk-explanation-view
               data
               [::load-nk-explanation-views]
               [::nk-explanation-view-error]]}))

(re-frame/reg-event-db
 ::nk-explanation-view-error
 (fn [db [_ error]]
   (js/console.error "NK explanation view:" (clj->js error))
   db))
