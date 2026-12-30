(ns app.core-ui.list-patch-test
  (:require [cljs.test :refer [deftest is testing]]
            [app.core-ui.list-patch :refer [apply-changes apply-delta]]))

(def ^:private ada  {:db/id "t1" :tenant/name "Ada" :tenant/apartment-id "a1" :tenant/phone "1"})
(def ^:private bert {:db/id "t2" :tenant/name "Bert" :tenant/apartment-id "a1"})
(def ^:private tenants {:tenants [ada bert]})
(def ^:private version {:kinds #{"tenant" "feature"} :lists [{:key :tenants :kind "tenant" :hide :tenant/archived}]})
(def ^:private in-a1 (assoc-in version [:lists 0 :where] {:tenant/apartment-id "a1"}))

(defn- changes [& {:keys [entities removed kinds untold]}]
  {:entities (vec entities) :removed (vec removed) :kinds (or kinds #{"tenant"}) :untold (or untold #{})})

(defn- names [result] (some->> (:tenants result) (mapv :tenant/name)))

(deftest own-changes-are-applied
  (let [apply! (fn [v & entities] (apply-changes tenants v (changes :entities entities)))]
    (is (= [(assoc (dissoc ada :tenant/phone) :tenant/name "Eve") bert]
           (:tenants (apply! version {:db/id "t1" :set {:tenant/name "Eve"} :unset #{:tenant/phone}}))))
    (is (= ["Ada" "Bert" "Cem"] (names (apply! version {:db/id "t3" :new? true :set {:tenant/name "Cem"}}))))
    (is (= ["Bert"] (names (apply-changes tenants version (changes :removed ["t1"])))))
    (testing "deleted and entered again under the same id"
      (is (= [bert {:db/id "t1" :tenant/name "New"}]
             (:tenants (apply-changes tenants version
                                      (changes :removed ["t1"] :entities [{:db/id "t1" :new? true :set {:tenant/name "New"}}]))))))
    (testing "an entity can leave a list, or never belong into it"
      (is (= ["Bert"] (names (apply! version {:db/id "t1" :set {:tenant/archived true}}))))
      (is (= ["Bert"] (names (apply! in-a1 {:db/id "t1" :set {:tenant/apartment-id "a2"}}))))
      (is (= ["Ada" "Bert"] (names (apply! in-a1 {:db/id "t3" :new? true :set {:tenant/apartment-id "a2"}})))))))

(deftest what-does-not-concern-a-list-leaves-it-as-it-is
  (doseq [c [(changes :kinds #{"cost"} :entities [{:db/id "c1" :new? true :set {:cost/line "water"}}])
             (changes :kinds #{})
             (changes :entities [{:db/id "t1" :set {:tenant/name "Ada"}}])
             (changes :entities [{:db/id "unknown" :set {:tenant/name "X"}}])]]
    (is (identical? tenants (apply-changes tenants version c)))))

(deftest what-can-not-be-applied-is-loaded-again
  (testing "an entity joins the list, but only part of it is known"
    (is (nil? (apply-changes tenants version (changes :entities [{:db/id "t9" :set {:tenant/archived false}}]))))
    (is (nil? (apply-changes tenants in-a1 (changes :entities [{:db/id "t9" :set {:tenant/apartment-id "a1"}}])))))
  (testing "the server does not say what became of it"
    (is (nil? (apply-changes tenants version (changes :untold #{"tenant"})))))
  (testing "the result is not made of plain lists, or of something else too"
    (is (nil? (apply-changes {:users []} {:kinds #{"tenant"}} (changes))))
    (is (nil? (apply-changes tenants version (changes :kinds #{"tenant" "feature"}))))))

(deftest a-delta-is-applied
  (let [eve {:db/id "t1" :tenant/name "Eve"} cem {:db/id "t3" :tenant/name "Cem"}]
    (is (= {:tenants [eve cem]} (apply-delta tenants {:delta {:put {:tenants [cem eve]} :removed ["t2"]}})))
    (is (identical? tenants (apply-delta tenants {:delta {:put {:tenants [ada]} :removed ["gone"]}})))))
