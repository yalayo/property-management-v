(ns app.weg-ui.events
  (:require [re-frame.core :as re-frame :refer [after]]
            [app.weg-ui.db :as db]))

(def local-storage-interceptor (after db/db->local-store))

;; ── Owners ───────────────────────────────────────────────────────────────

(re-frame/reg-event-fx
 ::load-owners
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:weg :owners :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :owner}
               [::owners-loaded]
               [::owners-error]]}))

(re-frame/reg-event-db
 ::owners-loaded
 [local-storage-interceptor]
 (fn [db [_ {:keys [owners]}]]
   (-> db
       (assoc-in [:weg :owners :list] owners)
       (assoc-in [:weg :owners :loading?] false))))

(re-frame/reg-event-fx
 ::owners-error
 (fn [{:keys [db]} [_ error]]
   (js/console.error "Failed to load owners:" error)
   {:db (assoc-in db [:weg :owners :loading?] false)}))

(re-frame/reg-event-db
 ::open-add-owner-dialog
 [local-storage-interceptor]
 (fn [db _]
   (assoc-in db [:weg :owners :add-dialog-open?] true)))

(re-frame/reg-event-db
 ::close-add-owner-dialog
 [local-storage-interceptor]
 (fn [db _]
   (assoc-in db [:weg :owners :add-dialog-open?] false)))

(re-frame/reg-event-fx
 ::add-owner
 (fn [{:keys [db]} [_ {:keys [name email phone start-date end-date apartment-id]}]]
   {:db       (assoc-in db [:weg :owners :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-owner
               {:name name :email email :phone phone
                :start-date start-date :end-date end-date
                :apartment-id apartment-id}
               [::owner-added]
               [::owner-save-error]]}))

(re-frame/reg-event-fx
 ::owner-added
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   {:db       (-> db
                  (assoc-in [:weg :owners :saving?] false)
                  (assoc-in [:weg :owners :add-dialog-open?] false))
    :dispatch [::load-owners]}))

(re-frame/reg-event-db
 ::owner-save-error
 [local-storage-interceptor]
 (fn [db [_ error]]
   (js/console.error "Failed to save owner:" error)
   (assoc-in db [:weg :owners :saving?] false)))

(re-frame/reg-event-db
 ::select-owner
 [local-storage-interceptor]
 (fn [db [_ id]]
   (assoc-in db [:weg :owners :selected-id] id)))

(re-frame/reg-event-db
 ::clear-selected-owner
 [local-storage-interceptor]
 (fn [db _]
   (assoc-in db [:weg :owners :selected-id] nil)))

(re-frame/reg-event-fx
 ::update-owner
 (fn [{:keys [db]} [_ id data]]
   {:db       (assoc-in db [:weg :owners :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-owner
               (assoc data :id id)
               [::owner-updated]
               [::owner-save-error]]}))

(re-frame/reg-event-fx
 ::owner-updated
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:weg :owners :saving?] false)
    :dispatch [::load-owners]}))

(re-frame/reg-event-fx
 ::delete-owner
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:weg :owners :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-owner
               {:id id}
               [::owner-deleted]
               [::owner-save-error]]}))

(re-frame/reg-event-fx
 ::owner-deleted
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   {:db       (-> db
                  (assoc-in [:weg :owners :saving?] false)
                  (assoc-in [:weg :owners :selected-id] nil))
    :dispatch [::load-owners]}))

;; ── Miteigentumsanteile — plain apartment/update-apartment, no separate
;; command: MEA lives on the apartment entity (core.cljs's
;; handle-update-apartment!), not on the owner. ────────────────────────────

(re-frame/reg-event-fx
 ::set-miteigentumsanteile
 (fn [{:keys [db]} [_ apartment-id value]]
   {:db       (assoc-in db [:weg :owners :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-apartment
               {:id apartment-id :miteigentumsanteile value}
               [::miteigentumsanteile-updated]
               [::owner-save-error]]}))

(re-frame/reg-event-fx
 ::miteigentumsanteile-updated
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:weg :owners :saving?] false)
    :dispatch [:app.apartment-ui.events/load-apartments]}))

;; ── Wirtschaftsplan (§28 WEG) ────────────────────────────────────────────

(re-frame/reg-event-db
 ::select-property
 [local-storage-interceptor]
 (fn [db [_ property-id]]
   (assoc-in db [:weg :wirtschaftsplan :property-id] property-id)))

(re-frame/reg-event-db
 ::set-year
 [local-storage-interceptor]
 (fn [db [_ year]]
   (assoc-in db [:weg :wirtschaftsplan :year] year)))

(re-frame/reg-event-fx
 ::load-wirtschaftsplan
 (fn [{:keys [db]} [_ property-id year]]
   {:db       (assoc-in db [:weg :wirtschaftsplan :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :wirtschaftsplan :property-id property-id :year year}
               [::wirtschaftsplan-loaded]
               [::wirtschaftsplan-error]]}))

(re-frame/reg-event-db
 ::wirtschaftsplan-loaded
 [local-storage-interceptor]
 (fn [db [_ {:keys [wirtschaftsplan lines]}]]
   (-> db
       (assoc-in [:weg :wirtschaftsplan :current] wirtschaftsplan)
       (assoc-in [:weg :wirtschaftsplan :lines] lines)
       (assoc-in [:weg :wirtschaftsplan :loading?] false))))

(re-frame/reg-event-fx
 ::wirtschaftsplan-error
 (fn [{:keys [db]} [_ error]]
   (js/console.error "Failed to load Wirtschaftsplan:" error)
   {:db (assoc-in db [:weg :wirtschaftsplan :loading?] false)}))

(defn- reload-wirtschaftsplan-fx [db]
  (let [property-id (get-in db [:weg :wirtschaftsplan :property-id])
        year        (get-in db [:weg :wirtschaftsplan :year])]
    (when property-id
      [::load-wirtschaftsplan property-id year])))

(re-frame/reg-event-fx
 ::create-wirtschaftsplan
 (fn [{:keys [db]} [_ year]]
   (let [property-id (get-in db [:weg :wirtschaftsplan :property-id])]
     {:db       (assoc-in db [:weg :wirtschaftsplan :saving?] true)
      :dispatch [:app.core-ui.events/command
                 :create-wirtschaftsplan
                 {:property-id property-id :year year}
                 [::wirtschaftsplan-saved]
                 [::wirtschaftsplan-save-error]]})))

(re-frame/reg-event-fx
 ::update-wirtschaftsplan
 (fn [{:keys [db]} [_ id data]]
   {:db       (assoc-in db [:weg :wirtschaftsplan :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-wirtschaftsplan
               (assoc data :id id)
               [::wirtschaftsplan-saved]
               [::wirtschaftsplan-save-error]]}))

(re-frame/reg-event-fx
 ::wirtschaftsplan-saved
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:weg :wirtschaftsplan :saving?] false)
    :dispatch (reload-wirtschaftsplan-fx db)}))

(re-frame/reg-event-db
 ::wirtschaftsplan-save-error
 [local-storage-interceptor]
 (fn [db [_ error]]
   (js/console.error "Failed to save Wirtschaftsplan:" error)
   (assoc-in db [:weg :wirtschaftsplan :saving?] false)))

(re-frame/reg-event-fx
 ::add-wirtschaftsplan-line
 (fn [{:keys [db]} [_ {:keys [line amount]}]]
   (let [wp-id (:db/id (get-in db [:weg :wirtschaftsplan :current]))]
     {:db       (assoc-in db [:weg :wirtschaftsplan :saving?] true)
      :dispatch [:app.core-ui.events/command
                 :create-wirtschaftsplan-line
                 {:wirtschaftsplan-id wp-id :line line :amount amount}
                 [::wirtschaftsplan-saved]
                 [::wirtschaftsplan-save-error]]})))

(re-frame/reg-event-fx
 ::delete-wirtschaftsplan-line
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:weg :wirtschaftsplan :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-wirtschaftsplan-line
               {:id id}
               [::wirtschaftsplan-saved]
               [::wirtschaftsplan-save-error]]}))

;; ── Eigentümerversammlung + Beschluss (§23/§25 WEG) ──────────────────────

(re-frame/reg-event-fx
 ::load-versammlungen
 (fn [{:keys [db]} [_ property-id]]
   {:db       (assoc-in db [:weg :versammlung :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :versammlung :property-id property-id}
               [::versammlungen-loaded]
               [::versammlung-error]]}))

(re-frame/reg-event-db
 ::versammlungen-loaded
 [local-storage-interceptor]
 (fn [db [_ {:keys [versammlungen]}]]
   (-> db
       (assoc-in [:weg :versammlung :list] versammlungen)
       (assoc-in [:weg :versammlung :loading?] false))))

(re-frame/reg-event-fx
 ::load-beschluesse
 (fn [{:keys [db]} [_ property-id]]
   {:db       (assoc-in db [:weg :beschluss :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :beschluss :property-id property-id}
               [::beschluesse-loaded]
               [::versammlung-error]]}))

(re-frame/reg-event-db
 ::beschluesse-loaded
 [local-storage-interceptor]
 (fn [db [_ {:keys [beschluesse]}]]
   (-> db
       (assoc-in [:weg :beschluss :list] beschluesse)
       (assoc-in [:weg :beschluss :loading?] false))))

(re-frame/reg-event-fx
 ::versammlung-error
 (fn [{:keys [db]} [_ error]]
   (js/console.error "Failed to load Versammlungen/Beschlüsse:" error)
   {:db (-> db
            (assoc-in [:weg :versammlung :loading?] false)
            (assoc-in [:weg :beschluss :loading?] false))}))

(defn- reload-versammlungen+beschluesse-fx [property-id]
  (when property-id
    [[::load-versammlungen property-id]
     [::load-beschluesse property-id]]))

(re-frame/reg-event-fx
 ::create-versammlung
 (fn [{:keys [db]} [_ {:keys [date location]}]]
   (let [property-id (get-in db [:weg :wirtschaftsplan :property-id])]
     {:db       (assoc-in db [:weg :versammlung :saving?] true)
      :dispatch [:app.core-ui.events/command
                 :create-versammlung
                 {:property-id property-id :date date :location location}
                 [::versammlung-saved]
                 [::versammlung-save-error]]})))

(re-frame/reg-event-fx
 ::update-versammlung
 (fn [{:keys [db]} [_ id data]]
   {:db       (assoc-in db [:weg :versammlung :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-versammlung
               (assoc data :id id)
               [::versammlung-saved]
               [::versammlung-save-error]]}))

(re-frame/reg-event-fx
 ::delete-versammlung
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:weg :versammlung :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-versammlung
               {:id id}
               [::versammlung-saved]
               [::versammlung-save-error]]}))

(re-frame/reg-event-fx
 ::versammlung-saved
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   (let [property-id (get-in db [:weg :wirtschaftsplan :property-id])]
     {:db          (assoc-in db [:weg :versammlung :saving?] false)
      :dispatch-n (reload-versammlungen+beschluesse-fx property-id)})))

(re-frame/reg-event-db
 ::versammlung-save-error
 [local-storage-interceptor]
 (fn [db [_ error]]
   (js/console.error "Failed to save Versammlung:" error)
   (assoc-in db [:weg :versammlung :saving?] false)))

(re-frame/reg-event-fx
 ::create-beschluss
 (fn [{:keys [db]} [_ {:keys [title] :as data}]]
   (let [property-id (get-in db [:weg :wirtschaftsplan :property-id])]
     {:db       (assoc-in db [:weg :beschluss :saving?] true)
      :dispatch [:app.core-ui.events/command
                 :create-beschluss
                 (assoc data :property-id property-id :title title)
                 [::beschluss-saved]
                 [::beschluss-save-error]]})))

(re-frame/reg-event-fx
 ::update-beschluss
 (fn [{:keys [db]} [_ id data]]
   {:db       (assoc-in db [:weg :beschluss :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-beschluss
               (assoc data :id id)
               [::beschluss-saved]
               [::beschluss-save-error]]}))

(re-frame/reg-event-fx
 ::delete-beschluss
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:weg :beschluss :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-beschluss
               {:id id}
               [::beschluss-saved]
               [::beschluss-save-error]]}))

(re-frame/reg-event-fx
 ::beschluss-saved
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   (let [property-id (get-in db [:weg :wirtschaftsplan :property-id])]
     {:db          (assoc-in db [:weg :beschluss :saving?] false)
      :dispatch-n (reload-versammlungen+beschluesse-fx property-id)})))

(re-frame/reg-event-db
 ::beschluss-save-error
 [local-storage-interceptor]
 (fn [db [_ error]]
   (js/console.error "Failed to save Beschluss:" error)
   (assoc-in db [:weg :beschluss :saving?] false)))

;; ── Hausgeld (monthly owner contribution) payments (§19 Abs. 2 Nr. 4 WEG) ──

(re-frame/reg-event-db
 ::select-hausgeld-owner
 [local-storage-interceptor]
 (fn [db [_ owner-id]]
   (assoc-in db [:weg :hausgeld :owner-id] owner-id)))

(re-frame/reg-event-fx
 ::load-hausgeld-payments
 (fn [{:keys [db]} [_ owner-id]]
   {:db       (assoc-in db [:weg :hausgeld :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :hausgeld-payment :owner-id owner-id}
               [::hausgeld-payments-loaded]
               [::hausgeld-error]]}))

(re-frame/reg-event-db
 ::hausgeld-payments-loaded
 [local-storage-interceptor]
 (fn [db [_ {:keys [hausgeld-payments]}]]
   (-> db
       (assoc-in [:weg :hausgeld :list] hausgeld-payments)
       (assoc-in [:weg :hausgeld :loading?] false))))

(re-frame/reg-event-fx
 ::hausgeld-error
 (fn [{:keys [db]} [_ error]]
   (js/console.error "Failed to load Hausgeld-payments:" error)
   {:db (assoc-in db [:weg :hausgeld :loading?] false)}))

(defn- reload-hausgeld-fx [db]
  (let [owner-id (get-in db [:weg :hausgeld :owner-id])]
    (when owner-id
      [::load-hausgeld-payments owner-id])))

(re-frame/reg-event-fx
 ::load-hausgeld-payments-for-property
 (fn [{:keys [db]} [_ property-id]]
   {:db       (assoc-in db [:weg :jahresabrechnung :payments-loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :hausgeld-payment :property-id property-id}
               [::hausgeld-payments-for-property-loaded]
               [::hausgeld-error]]}))

(re-frame/reg-event-db
 ::hausgeld-payments-for-property-loaded
 [local-storage-interceptor]
 (fn [db [_ {:keys [hausgeld-payments]}]]
   (-> db
       (assoc-in [:weg :jahresabrechnung :payments] hausgeld-payments)
       (assoc-in [:weg :jahresabrechnung :payments-loading?] false))))

(re-frame/reg-event-fx
 ::add-hausgeld-payment
 (fn [{:keys [db]} [_ {:keys [year month value] :as data}]]
   (let [owner-id (get-in db [:weg :hausgeld :owner-id])]
     {:db       (assoc-in db [:weg :hausgeld :saving?] true)
      :dispatch [:app.core-ui.events/command
                 :create-hausgeld-payment
                 (assoc data :owner-id owner-id :year year :month month :value value)
                 [::hausgeld-payment-saved]
                 [::hausgeld-save-error]]})))

(re-frame/reg-event-fx
 ::toggle-hausgeld-paid
 (fn [{:keys [db]} [_ id paid]]
   {:db       (assoc-in db [:weg :hausgeld :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-hausgeld-payment
               {:id id :paid paid}
               [::hausgeld-payment-saved]
               [::hausgeld-save-error]]}))

(re-frame/reg-event-fx
 ::delete-hausgeld-payment
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:weg :hausgeld :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-hausgeld-payment
               {:id id}
               [::hausgeld-payment-saved]
               [::hausgeld-save-error]]}))

(re-frame/reg-event-fx
 ::hausgeld-payment-saved
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:weg :hausgeld :saving?] false)
    :dispatch (reload-hausgeld-fx db)}))

(re-frame/reg-event-db
 ::hausgeld-save-error
 [local-storage-interceptor]
 (fn [db [_ error]]
   (js/console.error "Failed to save Hausgeld-payment:" error)
   (assoc-in db [:weg :hausgeld :saving?] false)))

;; ── Jahresabrechnung (annual settlement, §28 WEG) ────────────────────────

(re-frame/reg-event-fx
 ::load-jahresabrechnung
 (fn [{:keys [db]} [_ property-id year]]
   {:db       (assoc-in db [:weg :jahresabrechnung :loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :jahresabrechnung :property-id property-id :year year}
               [::jahresabrechnung-loaded]
               [::jahresabrechnung-error]]}))

(re-frame/reg-event-db
 ::jahresabrechnung-loaded
 [local-storage-interceptor]
 (fn [db [_ {:keys [jahresabrechnung]}]]
   (-> db
       (assoc-in [:weg :jahresabrechnung :current] jahresabrechnung)
       (assoc-in [:weg :jahresabrechnung :loading?] false))))

(re-frame/reg-event-fx
 ::jahresabrechnung-error
 (fn [{:keys [db]} [_ error]]
   (js/console.error "Failed to load Jahresabrechnung:" error)
   {:db (assoc-in db [:weg :jahresabrechnung :loading?] false)}))

(re-frame/reg-event-fx
 ::create-jahresabrechnung
 (fn [{:keys [db]} [_ year]]
   (let [property-id (get-in db [:weg :wirtschaftsplan :property-id])]
     {:db       (assoc-in db [:weg :jahresabrechnung :saving?] true)
      :dispatch [:app.core-ui.events/command
                 :create-jahresabrechnung
                 {:property-id property-id :year year}
                 [::jahresabrechnung-saved]
                 [::jahresabrechnung-save-error]]})))

(re-frame/reg-event-fx
 ::update-jahresabrechnung
 (fn [{:keys [db]} [_ id data]]
   {:db       (assoc-in db [:weg :jahresabrechnung :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-jahresabrechnung
               (assoc data :id id)
               [::jahresabrechnung-saved]
               [::jahresabrechnung-save-error]]}))

(re-frame/reg-event-fx
 ::jahresabrechnung-saved
 [local-storage-interceptor]
 (fn [{:keys [db]} _]
   (let [property-id (get-in db [:weg :wirtschaftsplan :property-id])
         year        (get-in db [:weg :wirtschaftsplan :year])]
     {:db       (assoc-in db [:weg :jahresabrechnung :saving?] false)
      :dispatch (when property-id [::load-jahresabrechnung property-id year])})))

(re-frame/reg-event-db
 ::jahresabrechnung-save-error
 [local-storage-interceptor]
 (fn [db [_ error]]
   (js/console.error "Failed to save Jahresabrechnung:" error)
   (assoc-in db [:weg :jahresabrechnung :saving?] false)))
