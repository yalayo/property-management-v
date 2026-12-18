(ns app.weg-ui.views
  (:require [reagent.core :as r]
            [re-frame.core :as re-frame]
            [app.weg-ui.subs :as subs]
            [app.weg-ui.events :as events]
            ["/components/weg/OwnersList$default"  :as owners-list-js]
            ["/components/weg/AddOwner$default"    :as add-owner-js]
            ["/components/weg/ManageOwner$default" :as manage-owner-js]
            ["/components/weg/WirtschaftsplanEditor$default" :as wirtschaftsplan-editor-js]
            ["/components/weg/VersammlungenPanel$default" :as versammlungen-panel-js]
            ["/components/weg/HausgeldPayments$default" :as hausgeld-payments-js]
            ["/components/weg/Jahresabrechnung$default" :as jahresabrechnung-js]))

(def owners-list  (r/adapt-react-class owners-list-js))
(def add-owner    (r/adapt-react-class add-owner-js))
(def manage-owner (r/adapt-react-class manage-owner-js))
(def wirtschaftsplan-editor (r/adapt-react-class wirtschaftsplan-editor-js))
(def versammlungen-panel (r/adapt-react-class versammlungen-panel-js))
(def hausgeld-payments (r/adapt-react-class hausgeld-payments-js))
(def jahresabrechnung-view (r/adapt-react-class jahresabrechnung-js))

(defn- owners-section [{:keys [apartments is-read-only?]}]
  (let [owners           @(re-frame/subscribe [::subs/owners])
        loading?         @(re-frame/subscribe [::subs/owners-loading?])
        saving?          @(re-frame/subscribe [::subs/owners-saving?])
        add-dialog-open? @(re-frame/subscribe [::subs/add-owner-dialog-open?])
        selected-id      @(re-frame/subscribe [::subs/selected-owner-id])
        selected-owner   (when selected-id (first (filter #(= (:db/id %) selected-id) owners)))]
    (if selected-owner
      [manage-owner
       {:owner      (clj->js selected-owner)
        :isReadOnly is-read-only?
        :isSaving   saving?
        :onBack     #(re-frame/dispatch [::events/clear-selected-owner])
        :onDelete   (fn [id] (re-frame/dispatch [::events/delete-owner id]))
        :onUpdate   (fn [id data]
                      (let [d (js->clj data :keywordize-keys true)]
                        (re-frame/dispatch [::events/update-owner id
                                            {:name       (:name d)
                                             :email      (:email d)
                                             :phone      (:phone d)
                                             :start-date (:startDate d)
                                             :end-date   (:endDate d)}])))}]
      [owners-list
       {:owners                 (clj->js owners)
        :apartments             (clj->js (or apartments []))
        :isReadOnly             is-read-only?
        :isLoading              loading?
        :isAddOwnerDialogOpen   add-dialog-open?
        :onOpenAddOwnerDialog   #(re-frame/dispatch [::events/open-add-owner-dialog])
        :onCloseAddOwnerDialog  #(re-frame/dispatch [::events/close-add-owner-dialog])
        :onManageOwner          (fn [id] (re-frame/dispatch [::events/select-owner id]))
        :onSetMiteigentumsanteile (fn [apartment-id value]
                                     (re-frame/dispatch [::events/set-miteigentumsanteile apartment-id value]))}
       (when add-dialog-open?
         (r/as-element
          [add-owner
           {:apartments (clj->js (or apartments []))
            :isLoading  saving?
            :onClose    #(re-frame/dispatch [::events/close-add-owner-dialog])
            :onSubmit   (fn [data]
                          (let [d (js->clj data :keywordize-keys true)]
                            (re-frame/dispatch [::events/add-owner
                                                {:name         (:name d)
                                                 :email        (:email d)
                                                 :phone        (:phone d)
                                                 :start-date   (:startDate d)
                                                 :end-date     (:endDate d)
                                                 :apartment-id (:apartmentId d)}])))}]))])))

(defn- wirtschaftsplan-section [{:keys [properties is-read-only?]}]
  (let [property-id @(re-frame/subscribe [::subs/wirtschaftsplan-property-id])
        year        @(re-frame/subscribe [::subs/wirtschaftsplan-year])
        wp          @(re-frame/subscribe [::subs/wirtschaftsplan])
        lines       @(re-frame/subscribe [::subs/wirtschaftsplan-lines])
        saving?     @(re-frame/subscribe [::subs/wirtschaftsplan-saving?])
        property    (when property-id (first (filter #(= (str (:db/id %)) (str property-id)) properties)))
        readiness   (get-in property [:property/weg-wirtschaftsplan-readiness (keyword (str year))])]
    [:div.space-y-3
     [:select.border.rounded-md.text-sm.px-2.py-1.h-9
      {:value     (or (str property-id) "")
       :on-change (fn [e]
                    (let [v (.. e -target -value)]
                      (when (seq v)
                        (re-frame/dispatch [::events/select-property v])
                        (re-frame/dispatch [::events/load-wirtschaftsplan v year])
                        (re-frame/dispatch [::events/load-versammlungen v])
                        (re-frame/dispatch [::events/load-beschluesse v])
                        (re-frame/dispatch [::events/load-jahresabrechnung v year])
                        (re-frame/dispatch [::events/load-hausgeld-payments-for-property v]))))}
      [:option {:value ""} "— Immobilie wählen —"]
      (for [p (or properties [])]
        ^{:key (:db/id p)}
        [:option {:value (:db/id p)} (:property/name p)])]
     (when property-id
       [wirtschaftsplan-editor
        {:year            year
         :wirtschaftsplan (clj->js wp)
         :lines           (clj->js lines)
         :readiness       (clj->js readiness)
         :isReadOnly      is-read-only?
         :isSaving        saving?
         :onYearChange    (fn [y]
                             (re-frame/dispatch [::events/set-year y])
                             (re-frame/dispatch [::events/load-wirtschaftsplan property-id y])
                             (re-frame/dispatch [::events/load-jahresabrechnung property-id y]))
         :onCreate        (fn [_] (re-frame/dispatch [::events/create-wirtschaftsplan year]))
         :onUpdate        (fn [id data]
                            (let [d (js->clj data :keywordize-keys true)]
                              (re-frame/dispatch [::events/update-wirtschaftsplan id
                                                  (cond-> {}
                                                    (:costAllocationMethod d) (assoc :cost-allocation-method (:costAllocationMethod d))
                                                    (:status d)               (assoc :status (:status d))
                                                    (:ruecklageTarget d)      (assoc :ruecklage-target (:ruecklageTarget d)))])))
         :onAddLine       (fn [data]
                            (let [d (js->clj data :keywordize-keys true)]
                              (re-frame/dispatch [::events/add-wirtschaftsplan-line
                                                  {:line (:line d) :amount (:amount d)}])))
         :onDeleteLine    (fn [id] (re-frame/dispatch [::events/delete-wirtschaftsplan-line id]))}])]))

(defn- versammlung-section [{:keys [is-read-only?]}]
  (let [property-id @(re-frame/subscribe [::subs/wirtschaftsplan-property-id])
        versammlungen @(re-frame/subscribe [::subs/versammlungen])
        beschluesse   @(re-frame/subscribe [::subs/beschluesse])
        saving?       (or @(re-frame/subscribe [::subs/versammlung-saving?])
                          @(re-frame/subscribe [::subs/beschluss-saving?]))]
    (when property-id
      [versammlungen-panel
       {:versammlungen (clj->js versammlungen)
        :beschluesse   (clj->js beschluesse)
        :isReadOnly    is-read-only?
        :isSaving      saving?
        :onCreateVersammlung (fn [data]
                               (let [d (js->clj data :keywordize-keys true)]
                                 (re-frame/dispatch [::events/create-versammlung
                                                     {:date (:date d) :location (:location d)}])))
        :onUpdateVersammlung (fn [id data]
                               (let [d (js->clj data :keywordize-keys true)]
                                 (re-frame/dispatch [::events/update-versammlung id d])))
        :onDeleteVersammlung (fn [id] (re-frame/dispatch [::events/delete-versammlung id]))
        :onCreateBeschluss   (fn [data]
                               (let [d (js->clj data :keywordize-keys true)]
                                 (re-frame/dispatch [::events/create-beschluss
                                                     (cond-> {:title (:title d)}
                                                       (:versammlung-id d) (assoc :versammlung-id (:versammlung-id d)))])))
        :onUpdateBeschluss   (fn [id data]
                               (let [d (js->clj data :keywordize-keys true)]
                                 (re-frame/dispatch [::events/update-beschluss id d])))
        :onDeleteBeschluss   (fn [id] (re-frame/dispatch [::events/delete-beschluss id]))}])))

(defn- hausgeld-section [{:keys [is-read-only?]}]
  (let [owners        @(re-frame/subscribe [::subs/owners])
        selected-id   @(re-frame/subscribe [::subs/hausgeld-owner-id])
        payments      @(re-frame/subscribe [::subs/hausgeld-payments])
        saving?       @(re-frame/subscribe [::subs/hausgeld-saving?])]
    [hausgeld-payments
     {:owners          (clj->js owners)
      :payments        (clj->js payments)
      :selectedOwnerId selected-id
      :isReadOnly      is-read-only?
      :isSaving        saving?
      :onSelectOwner   (fn [owner-id]
                         (re-frame/dispatch [::events/select-hausgeld-owner owner-id])
                         (re-frame/dispatch [::events/load-hausgeld-payments owner-id]))
      :onAddPayment    (fn [data]
                         (let [d (js->clj data :keywordize-keys true)]
                           (re-frame/dispatch [::events/add-hausgeld-payment
                                               (cond-> {:year (:year d) :month (:month d) :value (:value d)}
                                                 (:ruecklage-portion d) (assoc :ruecklage-portion (:ruecklage-portion d)))])))
      :onTogglePaid    (fn [id paid] (re-frame/dispatch [::events/toggle-hausgeld-paid id paid]))
      :onDeletePayment (fn [id] (re-frame/dispatch [::events/delete-hausgeld-payment id]))}]))

(defn- jahresabrechnung-section [{:keys [apartments is-read-only?]}]
  (let [property-id @(re-frame/subscribe [::subs/wirtschaftsplan-property-id])
        year        @(re-frame/subscribe [::subs/wirtschaftsplan-year])
        owners      @(re-frame/subscribe [::subs/owners])
        payments    @(re-frame/subscribe [::subs/jahresabrechnung-payments])
        ja          @(re-frame/subscribe [::subs/jahresabrechnung])
        saving?     @(re-frame/subscribe [::subs/jahresabrechnung-saving?])]
    (when property-id
      [jahresabrechnung-view
       {:year             year
        :owners           (clj->js owners)
        :apartments       (clj->js (or apartments []))
        :hausgeldPayments (clj->js payments)
        :jahresabrechnung (clj->js ja)
        :isReadOnly       is-read-only?
        :isSaving         saving?
        :onYearChange     (fn [y]
                            (re-frame/dispatch [::events/set-year y])
                            (re-frame/dispatch [::events/load-jahresabrechnung property-id y]))
        :onCreate         (fn [_] (re-frame/dispatch [::events/create-jahresabrechnung year]))
        :onUpdate         (fn [id data]
                            (let [d (js->clj data :keywordize-keys true)]
                              (re-frame/dispatch [::events/update-jahresabrechnung id
                                                  (cond-> {}
                                                    (:actualTotalCosts d) (assoc :actual-total-costs (:actualTotalCosts d))
                                                    (:status d)           (assoc :status (:status d)))])))}])))

(defn component [_]
  (re-frame/dispatch [::events/load-owners])
  (fn [{:keys [properties apartments is-read-only?]}]
    [:div.space-y-6
     [owners-section {:apartments apartments :is-read-only? is-read-only?}]
     [wirtschaftsplan-section {:properties properties :is-read-only? is-read-only?}]
     [versammlung-section {:is-read-only? is-read-only?}]
     [hausgeld-section {:is-read-only? is-read-only?}]
     [jahresabrechnung-section {:apartments apartments :is-read-only? is-read-only?}]]))
