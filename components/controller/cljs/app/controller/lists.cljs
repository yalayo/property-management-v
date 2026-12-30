(ns app.controller.lists
  "Queries whose answer is simply an organization's entities of one kind, as
  data. Because the client is told the same (see `described`), it can apply a
  change to the list it has instead of asking for the whole list again."
  (:require [app.controller.features :as features]
            [app.worker.async :refer [js-await]]))

;; :key    where the list is in the answer
;; :kind   attribute namespace of its entities
;; :by     [attribute parameter], only the entities with that value
;; :hide   attribute that, when true, keeps an entity out of the list
;; :shared entities of organization "system" belong to it too
(def ^:private queries
  {:get-properties                       [{:key :properties :kind "property"}]
   :get-apartments                       [{:key :apartments :kind "apartment"}]
   :get-apartments-by-property           [{:key :apartments :kind "apartment" :by [:apartment/property-id :property-id]}]
   :get-onboardings                      [{:key :onboardings :kind "onboarding"}]
   ;; Archived tenants are kept for history; every screen and calculation
   ;; built on these lists has to ignore them.
   :get-tenants                          [{:key :tenants :kind "tenant" :hide :tenant/archived}]
   :get-tenants-by-apartment             [{:key :tenants :kind "tenant" :hide :tenant/archived
                                           :by [:tenant/apartment-id :apartment-id]}]
   :get-owners                           [{:key :owners :kind "owner"}]
   :get-owners-by-apartment              [{:key :owners :kind "owner" :by [:owner/apartment-id :apartment-id]}]
   :get-versammlungen                    [{:key :versammlungen :kind "eigentuemerversammlung"
                                           :by [:eigentuemerversammlung/property-id :property-id]}]
   :get-beschluesse                      [{:key :beschluesse :kind "beschluss" :by [:beschluss/property-id :property-id]}]
   :get-costs                            [{:key :costs :kind "cost" :by [:cost/property-id :property-id]}]
   :get-all-costs                        [{:key :costs :kind "cost"}]
   :get-apartment-costs                  [{:key :costs :kind "apartment-cost" :by [:apartment-cost/apartment-id :apartment-id]}]
   :get-all-apartment-costs              [{:key :costs :kind "apartment-cost"}]
   :get-rent-payments                    [{:key :rent-payments :kind "rent-payment" :by [:rent-payment/apartment-id :apartment-id]}]
   :get-all-rent-payments                [{:key :rent-payments :kind "rent-payment"}]
   :get-expense-types                    [{:key :expense-types :kind "expense-type" :shared true}]
   :get-mandatory-expense-configs        [{:key :mandatory-expense-configs :kind "mandatory-expense-config"
                                           :by [:mandatory-expense-config/property-id :property-id]}]
   :get-all-mandatory-expense-configs    [{:key :mandatory-expense-configs :kind "mandatory-expense-config"}]
   :get-all-residents-count-changes      [{:key :residents-count-changes :kind "persons-change"}]
   :get-all-journal-entries              [{:key :journal-entries :kind "journal-entry"}]
   :get-all-nebenkosten-settlements      [{:key :nebenkosten-settlements :kind "nk-settlement"}]
   :get-all-nk-outstandings              [{:key :nk-outstandings :kind "nk-outstanding"}]
   :get-all-tax-incomes                  [{:key :tax-incomes :kind "tax-income"}]
   :get-all-tax-expenses                 [{:key :tax-expenses :kind "tax-expense"}]
   :get-all-uk-rental-incomes            [{:key :uk-rental-incomes :kind "uk-rental-income"}]
   :get-all-uk-rental-expenses           [{:key :uk-rental-expenses :kind "uk-rental-expense"}]
   :get-uk-obligations                   [{:key :uk-mtd-obligations :kind "uk-mtd-obligation"}]
   :get-uk-mtd-submissions               [{:key :uk-mtd-submissions :kind "uk-mtd-submission"}]
   :get-all-tenant-mieten                [{:key :tenant-mieten :kind "tenant-miete"}]
   :get-all-garages                      [{:key :garages :kind "garage"}]
   :get-all-garage-payments              [{:key :garage-payments :kind "garage-payment"}]
   :get-all-contract-templates           [{:key :contract-templates :kind "contract-template"}]
   :get-all-contract-template-paragraphs [{:key :contract-template-paragraphs :kind "contract-template-paragraph"}]
   :get-property-tax-configs             [{:key :property-tax-configs :kind "property-tax-config"}]
   :get-property-loans                   [{:key :property-loans :kind "property-loan"}]
   :get-property-maintenances            [{:key :property-maintenances :kind "property-maintenance"}]
   :get-bank-accounts                    [{:key :bank-accounts :kind "bank-account"}]
   :get-bank-statements                  [{:key :bank-statements :kind "bank-statement"}
                                          {:key :bank-transactions :kind "bank-transaction"}]})

(defn of-query
  "The lists `command` answers with, or nil if it is not such a query."
  [command data]
  (some->> (get queries command)
           (mapv (fn [{[attr parameter] :by :as l}]
                   (cond-> (dissoc l :by)
                     attr (assoc :where {attr (get data parameter)}))))))

(defn described [lists] (mapv #(dissoc % :shared) lists))

(defn readable-kinds
  "The kinds of entities `user` gets to see in some list."
  [user]
  (into #{}
        (comp (filter (fn [[command _]] (features/sections-allowed? (features/command->sections command) user)))
              (mapcat val)
              (map :kind))
        queries))

(defn- owner-attr [{:keys [kind]}] (keyword kind "organization-id"))

(defn- in-list?
  "System entries are shared defaults, some of them for one market only; an
  organization's own have no such restriction, as it is in one market."
  [{:keys [kind where hide shared] :as l} user entity]
  (let [owner  (get entity (owner-attr l))
        market (get entity (keyword kind "market"))]
    (and (or (= owner (:org-id user))
             (and shared (= owner "system") (or (nil? market) (= market (:market user)))))
         (every? (fn [[attr value]] (= value (get entity attr))) where)
         (not (and hide (get entity hide))))))

(defn read+ [storage lists user]
  (js-await [found (js/Promise.all
                    (into-array
                     (for [l lists]
                       (js-await [shared (when (:shared l) ((:entities-where storage) [[(owner-attr l) "system"]]))
                                  own    ((:entities-where storage) (into [[(owner-attr l) (:org-id user)]] (:where l)))]
                                 [(:key l) (filterv #(in-list? l user %) (concat shared own))]))))]
            (into {} (array-seq found))))

(defn changes+
  "Like `read+`, but only what became of the `changed` entities, as storage's
  :changes-since reports them."
  [storage lists user changed]
  (let [gone (into #{} (comp (filter :removed?) (map :id)) changed)
        ids  (into [] (comp (map :id) (remove gone) (distinct)) changed)]
    (js-await [entities (if (seq ids) ((:pull-many storage) ids '[*]) [])]
              (let [put  (into {} (map (fn [l] [(:key l) (filterv #(in-list? l user %) entities)])) lists)
                    kept (into #{} (comp (mapcat val) (map :db/id)) put)]
                {:delta {:put     put
                         :removed (into (vec gone) (remove kept) ids)}}))))
