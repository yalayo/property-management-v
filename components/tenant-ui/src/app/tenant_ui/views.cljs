(ns app.tenant-ui.views
  (:require [reagent.core :as r]
            [re-frame.core :as re-frame]
            [app.tenant-ui.subs :as subs]
            [app.tenant-ui.events :as events]
            ["/lib/occupancy" :refer [occupancyOf]]
            ["/components/tenants/TenantsList$default"  :as tenants-list-js]
            ["/components/tenants/AddTenant$default"    :as add-tenant-js]
            ["/components/tenants/ManageTenant$default" :as manage-tenant-js]))

(def tenants-list  (r/adapt-react-class tenants-list-js))
(def add-tenant    (r/adapt-react-class add-tenant-js))
(def manage-tenant (r/adapt-react-class manage-tenant-js))

(defn- vacant-apartments [apartments tenants]
  (let [js-tenants (clj->js (or tenants []))]
    (remove #(.-current (occupancyOf (clj->js %) js-tenants)) apartments)))

(defn component [_]
  (re-frame/dispatch [::events/load-tenants])
  (re-frame/dispatch [::events/load-residents-count-changes])
  (fn [{:keys [apartments properties garages tenant-mieten is-read-only?]}]
    (let [tenants          @(re-frame/subscribe [::subs/tenants])
          loading?         @(re-frame/subscribe [::subs/loading?])
          saving?          @(re-frame/subscribe [::subs/saving?])
          add-dialog-open? @(re-frame/subscribe [::subs/add-dialog-open?])
          selected-id      @(re-frame/subscribe [::subs/selected-tenant-id])
          persons-changes  @(re-frame/subscribe [::subs/persons-changes])
          selected-tenant  (when selected-id (first (filter #(= (:db/id %) selected-id) tenants)))]
      ;; Branch on the resolved entity, not the bare id — same fix as
      ;; apartment-ui's apartment-view branch: a selected-id can be stale
      ;; (restored from the shared "props-state" localStorage dump after
      ;; logging into a different org), in which case selected-tenant is nil
      ;; and ManageTenant.tsx's unguarded `tenant.id`-style access crashes.
      (if selected-tenant
        [manage-tenant
         {:tenant      (clj->js selected-tenant)
          :isReadOnly  is-read-only?
          :isSaving    saving?
          :personsChanges (clj->js (filter #(= (str (:persons-change/tenant-id %)) (str selected-id)) persons-changes))
          :onAddPersonsChange (when-not is-read-only?
                                (fn [data]
                                  (let [d (js->clj data :keywordize-keys true)]
                                    (re-frame/dispatch
                                     [::events/create-residents-count-change
                                      {:tenant-id    (:tenantId d)
                                       :apartment-id (:apartmentId d)
                                       :year         (:year d)
                                       :from-date    (:fromDate d)
                                       :count        (:count d)}]))))
          :onDeletePersonsChange (when-not is-read-only?
                                   (fn [id]
                                     (re-frame/dispatch [::events/delete-residents-count-change id])))
          :onBack   #(re-frame/dispatch [::events/clear-selected-tenant])
          :onDelete (fn [id] (re-frame/dispatch [::events/delete-tenant id]))
          :onUpdate (fn [id data]
                      (let [d (js->clj data :keywordize-keys true)]
                        (re-frame/dispatch [::events/update-tenant id
                                            {:first-name        (:firstName d)
                                             :last-name         (:lastName d)
                                             :email             (:email d)
                                             :phone             (:phone d)
                                             :start-date        (:startDate d)
                                             :end-date          (:endDate d)
                                             :birthday          (:birthday d)
                                             :household-members (:householdMembers d)
                                             :residents-count   (:residentsCount d)
                                             :kaltmiete         (:kaltmiete d)
                                             :nebenkosten-warm  (:nebenkostenWarm d)
                                             :deposit           (:deposit d)}])))}]
        [tenants-list
         {:tenants               (clj->js tenants)
          :apartments            (clj->js (or apartments []))
          :properties            (clj->js (or properties []))
          :garages               (clj->js (or garages []))
          :tenantMieten          (clj->js (or tenant-mieten []))
          :isReadOnly            is-read-only?
          :isLoading             loading?
          :isAddTenantDialogOpen  add-dialog-open?
          :onOpenAddTenantDialog  #(re-frame/dispatch [::events/open-add-dialog])
          :onCloseAddTenantDialog #(re-frame/dispatch [::events/close-add-dialog])
          :onManageTenant         (fn [id] (re-frame/dispatch [::events/select-tenant id]))}
         (when add-dialog-open?
           (r/as-element
            [add-tenant
             {:apartments (clj->js (vacant-apartments apartments tenants))
              :tenants    (clj->js tenants)
              :isLoading  saving?
              :onClose    #(re-frame/dispatch [::events/close-add-dialog])
              :onSubmit   (fn [data]
                            (let [d (js->clj data :keywordize-keys true)]
                              (re-frame/dispatch [::events/add-tenant
                                                  {:first-name   (:firstName d)
                                                   :last-name    (:lastName d)
                                                   :email        (:email d)
                                                   :phone        (:phone d)
                                                   :start-date   (:startDate d)
                                                   :end-date     (:endDate d)
                                                   :apartment-id (:apartmentId d)
                                                   :deposit      (:deposit d)}])))}]))]))))
