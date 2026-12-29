// Content for the in-app Help panel (components/help/HelpPanel.tsx).
// Kept separate from i18n.ts on purpose: this is prose documentation, not
// short UI labels, and i18n.ts is already very large — mixing the two would
// make both harder to maintain.

export type HelpTopic = {
  id: string;
  /** Restricts this topic to admin users (passed as HelpPanel's isSuperAdmin prop). */
  adminOnly?: boolean;
  title: { en: string; de: string };
  body: { en: string; de: string };
};

/**
 * Maps a dashboard section (dashboard.tsx's `activeTab`) to the help topic
 * id(s) relevant to it, so opening Help from inside a section shows just
 * that section's documentation instead of every topic. A section missing
 * here (or the public landing page, which passes no section at all) falls
 * back to the full topic list — see HelpPanel.tsx.
 */
export const SECTION_HELP_TOPICS: Record<string, string[]> = {
  overview:   ["overview", "getting-started"],
  properties: ["properties"],
  apartments: ["apartments-tenants", "rent-payments"],
  tenants:    ["apartments-tenants"],
  bank:       ["bank"],
  abrechnung: ["nebenkosten"],
  nkPayments: ["nebenkosten"],
  expenses:   ["expense-types"],
  documents:  ["documents"],
  inbox:      ["inbox"],
  analytics:  ["analytics", "controlling"],
  tax:        ["tax-de"],
  mtd:        ["mtd-uk"],
  accounting: ["accounting"],
  team:       ["team"],
  audit:      ["audit-log"],
  admin:      ["admin"],
};

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "getting-started",
    title: { en: "Getting started", de: "Erste Schritte" },
    body: {
      en: "Create an account from the landing page and choose your market — Germany (DE) or United Kingdom (UK). This choice decides which features you see: Nebenkostenabrechnung, Anlage V tax and SKR04 accounting for DE, Making Tax Digital for UK. Accounting and the new Objekt-Controlling are available to both markets. After signing up, add your first property under \"Immobilien\" to get started — everything else (apartments, tenants, payments, costs) is scoped to a property.",
      de: "Erstellen Sie auf der Landing-Page ein Konto und wählen Sie Ihren Markt — Deutschland (DE) oder Vereinigtes Königreich (UK). Diese Wahl bestimmt, welche Funktionen Sie sehen: Nebenkostenabrechnung, Steuer (Anlage V) und SKR04-Buchhaltung für DE, Making Tax Digital für UK. Buchhaltung und das neue Objekt-Controlling stehen beiden Märkten zur Verfügung. Legen Sie nach der Registrierung unter „Immobilien\" Ihre erste Immobilie an — alles andere (Wohnungen, Mieter, Zahlungen, Kosten) ist einer Immobilie zugeordnet.",
    },
  },
  {
    id: "overview",
    title: { en: "Übersicht (Dashboard)", de: "Übersicht (Dashboard)" },
    body: {
      en: "The first page after login. Shows, per property, occupancy (how many units are let) and — if Objekt-Controlling is enabled — this month's income, expenses and surplus, with independent year/month navigation. Below that: property/tenant counts, a Kontoauszug-coverage card, and an \"Offene Aufgaben\" checklist (missing rent payments, missing cost entries, missing tenant data, etc.) for the selected year.",
      de: "Die erste Seite nach dem Login. Zeigt pro Immobilie die Belegung (wie viele Einheiten vermietet sind) und — sofern Objekt-Controlling aktiviert ist — Einnahmen, Ausgaben und Überschuss des gewählten Monats, mit unabhängiger Jahres-/Monatsnavigation. Darunter: Anzahl Immobilien/Mieter, eine Kontoauszug-Abdeckungskarte sowie eine Liste „Offener Aufgaben\" (fehlende Mietzahlungen, fehlende Kosten, fehlende Mieterdaten etc.) für das gewählte Jahr.",
    },
  },
  {
    id: "properties",
    title: { en: "Immobilien (Properties)", de: "Immobilien" },
    body: {
      en: "Add a property with its address, IBAN (for Nebenkosten letters) and acquisition details (for tax). Open a property to see its tabs: Stammdaten (master data), Wohnungen (apartments), Garagen (garages), Mieter (tenants across all its apartments), Abrechnung (DE-only Nebenkostenabrechnung) and Controlling (current-month liquidity, if enabled). Add an apartment from the \"Wohnungen\" tab; add a garage from \"Garagen\".",
      de: "Legen Sie eine Immobilie mit Adresse, IBAN (für Nebenkosten-Schreiben) und Anschaffungsdaten (für die Steuer) an. Öffnen Sie eine Immobilie, um ihre Tabs zu sehen: Stammdaten, Wohnungen, Garagen, Mieter (aller Wohnungen dieser Immobilie), Abrechnung (nur DE, Nebenkostenabrechnung) und Controlling (aktuelle Monatsliquidität, falls aktiviert). Eine Wohnung legen Sie im Tab „Wohnungen\" an, eine Garage im Tab „Garagen\".",
    },
  },
  {
    id: "apartments-tenants",
    title: { en: "Wohnungen & Mieter (Apartments & Tenants)", de: "Wohnungen & Mieter" },
    body: {
      en: "Open an apartment to see its own tabs: Mieter (assign/manage the tenant), Miete (rent payments, month by month — Kaltmiete + Nebenkostenvorauszahlung), Kosten (cost allocation for this unit), Abrechnung (DE-only) and Einstellungen (living area, meter numbers, etc.). A tenant record holds the lease start/end date, agreed Kaltmiete/Nebenkosten and number of residents — all used by the yearly checklist and the Nebenkostenabrechnung.",
      de: "Öffnen Sie eine Wohnung, um ihre eigenen Tabs zu sehen: Mieter (Mieter zuordnen/verwalten), Miete (Mietzahlungen Monat für Monat — Kaltmiete + Nebenkostenvorauszahlung), Kosten (Kostenumlage dieser Einheit), Abrechnung (nur DE) und Einstellungen (Wohnfläche, Zählernummern etc.). Ein Mieter-Datensatz enthält Mietbeginn/-ende, vereinbarte Kaltmiete/Nebenkosten und Personenzahl — all das nutzen die Jahres-Checkliste und die Nebenkostenabrechnung.",
    },
  },
  {
    id: "rent-payments",
    title: { en: "Recording a rent payment", de: "Mietzahlung erfassen" },
    body: {
      en: "Go to Immobilien → select a property → Wohnungen → select the apartment → tab \"Miete\". Enter Kaltmiete and Nebenkosten warm for the relevant month (you can also mark a month as \"not paid\" instead of entering an amount). These figures feed the yearly Nebenkostenabrechnung, Objekt-Controlling's income, and Analysen automatically — no separate entry needed anywhere else.",
      de: "Gehen Sie zu Immobilien → Objekt auswählen → Wohnungen → Wohnung auswählen → Tab „Miete\". Tragen Sie Kaltmiete und Nebenkosten warm für den jeweiligen Monat ein (alternativ kann ein Monat als „nicht bezahlt\" markiert werden). Diese Werte fließen automatisch in die jährliche Nebenkostenabrechnung, die Einnahmen im Objekt-Controlling und in die Analysen ein — eine weitere Erfassung ist nirgends nötig.",
    },
  },
  {
    id: "bank",
    title: { en: "Kontoauszug (Bank statements)", de: "Kontoauszug" },
    body: {
      en: "Connect a bank account (FinTS/HBCI) under \"Kontoauszug\" to pull real transactions and match them to rent payments or costs instead of typing every entry by hand. Credentials are never stored — each session re-authenticates with your bank. PDF statements work too. Every statement is kept with its entries, so importing it again adds nothing twice. The balance check compares the bank's closing balance with your accounting and names what is missing.",
      de: "Verbinden Sie unter „Kontoauszug\" ein Bankkonto (FinTS/HBCI), um echte Kontobewegungen abzurufen und diese Mietzahlungen oder Kosten zuzuordnen, statt jeden Eintrag von Hand zu tippen. Zugangsdaten werden nicht gespeichert — jede Sitzung meldet sich erneut bei Ihrer Bank an. Auch PDF-Kontoauszüge lassen sich einlesen. Jeder Auszug bleibt mit seinen Buchungen gespeichert, ein erneuter Import legt also nichts doppelt an. Der Abgleich vergleicht den Endsaldo der Bank mit Ihrer Buchhaltung und nennt, was fehlt.",
    },
  },
  {
    id: "expense-types",
    title: { en: "Kostenarten (Expense types)", de: "Kostenarten" },
    body: {
      en: "The catalog of cost categories used by the annual Nebenkostenabrechnung (e.g. Hausmeister, Versicherung, Grundsteuer), each with a distribution method (by living area, by number of residents, by unit, or manual) that decides how a property-level cost is split across apartments.",
      de: "Der Katalog der Kostenarten für die jährliche Nebenkostenabrechnung (z. B. Hausmeister, Versicherung, Grundsteuer), jeweils mit einem Verteilerschlüssel (nach Wohnfläche, Personenzahl, Wohneinheit oder manuell), der bestimmt, wie eine Kostenposition der Immobilie auf die Wohnungen umgelegt wird.",
    },
  },
  {
    id: "nebenkosten",
    title: { en: "Abrechnung (Nebenkostenabrechnung) — DE only", de: "Abrechnung (Nebenkostenabrechnung) — nur DE" },
    body: {
      en: "The yearly German utility-cost settlement: enter the property's annual costs per Kostenart, mark which ones are mandatory (\"Pflichtkosten\"), and the system allocates them to each apartment and compares against the tenant's Nebenkostenvorauszahlung to produce the settlement letter. This is based on a full calendar year of PAST data — a different concern from Objekt-Controlling's current-month view below.",
      de: "Die jährliche Nebenkostenabrechnung: Erfassen Sie die Jahreskosten der Immobilie je Kostenart, markieren Sie welche davon Pflichtkosten sind, und das System rechnet sie auf die Wohnungen um und vergleicht sie mit der Nebenkostenvorauszahlung des Mieters, um das Abrechnungsschreiben zu erstellen. Das basiert auf einem vollständigen, VERGANGENEN Kalenderjahr — ein anderes Thema als die aktuelle Monatsansicht im Objekt-Controlling weiter unten.",
    },
  },
  {
    id: "controlling",
    title: { en: "Objekt-Controlling (current-month liquidity)", de: "Objekt-Controlling" },
    body: {
      en: "Shows, per property, what it earned and spent THIS month and the resulting surplus — Kaltmiete/Nebenkosten income is pulled automatically from recorded rent payments; expenses (loan installments, reserves, heating/operating costs, utility-provider costs, other) are booked manually in the property's own \"Controlling\" tab. Define a recurring expense once (e.g. \"Stadtwerke\") and the Soll/Ist check will warn you if no matching booking shows up for 2+ months in a row — before it becomes a reminder or back-payment. This is current status, never a recalculation of the annual Nebenkostenabrechnung above. Also summarized in Übersicht and in its own tab in Analysen.",
      de: "Zeigt pro Immobilie, was sie DIESEN Monat eingenommen und ausgegeben hat und den daraus resultierenden Überschuss — Kaltmiete-/Nebenkosten-Einnahmen werden automatisch aus erfassten Mietzahlungen übernommen; Ausgaben (Darlehensraten, Rücklagen, Heiz-/Betriebskosten, Versorgerkosten, Sonstiges) werden im Tab „Controlling\" der jeweiligen Immobilie manuell gebucht. Legen Sie eine wiederkehrende Ausgabe einmal an (z. B. „Stadtwerke\"), und der Soll-/Ist-Check warnt Sie, wenn 2 oder mehr Monate in Folge keine passende Buchung erfolgt — bevor daraus eine Mahnung oder Nachzahlung wird. Das zeigt den aktuellen Status, nie eine Neuberechnung der jährlichen Nebenkostenabrechnung oben. Auch zusammengefasst in der Übersicht und in einem eigenen Tab in den Analysen.",
    },
  },
  {
    id: "analytics",
    title: { en: "Analysen (Analytics)", de: "Analysen" },
    body: {
      en: "Three tabs: \"Geschäftsübersicht\" (year-based income/expenses/net from recorded rent payments and annual costs, with monthly and 5-year charts), \"Je Immobilie\" (the same, drilled into one property and its apartments), and — if enabled — \"Objekt-Controlling\" (current-month totals across all properties, a per-property table, the portfolio-wide Soll/Ist warning list, and per-apartment rent figures for the selected month).",
      de: "Drei Tabs: „Geschäftsübersicht\" (jahresbasierte Einnahmen/Ausgaben/Ergebnis aus erfassten Mietzahlungen und Jahreskosten, mit Monats- und 5-Jahres-Diagrammen), „Je Immobilie\" (dasselbe, aufgeschlüsselt auf eine Immobilie und ihre Wohnungen), und — falls aktiviert — „Objekt-Controlling\" (Monatssummen über alle Immobilien, eine Tabelle je Objekt, die Soll-/Ist-Warnliste über den gesamten Bestand und die Mietzahlen je Wohnung für den gewählten Monat).",
    },
  },
  {
    id: "documents",
    title: { en: "Dokumente (Documents)", de: "Dokumente" },
    body: {
      en: "A place to keep files related to your properties and tenants.",
      de: "Ein Ort, um Dateien rund um Ihre Immobilien und Mieter abzulegen.",
    },
  },
  {
    id: "inbox",
    title: { en: "Postfach (Inbox)", de: "Postfach" },
    body: {
      en: "Your organization's own email inbox for tenant/lead correspondence, directly inside the app.",
      de: "Das eigene E-Mail-Postfach Ihrer Organisation für die Korrespondenz mit Mietern/Interessenten, direkt in der App.",
    },
  },
  {
    id: "tax-de",
    title: { en: "Steuer / Anlage V — DE only", de: "Steuer (Anlage V) — nur DE" },
    body: {
      en: "Supports the German \"Anlage V\" rental-income tax form (Einkünfte aus Vermietung und Verpachtung). If you manage more than one property, the section opens on an \"Overview\" tab — a searchable list of every property for the selected year, each row showing a readiness badge plus its income, deductions and result; click a row to drill into that property's full detail (the same \"Zurück zur Übersicht\" link takes you back). With only one property, you land directly on the detail view.\n\nEach property's detail starts with a \"Readiness\" checklist — the same philosophy as the Nebenkostenabrechnung's tenant-readiness check: it lists exactly what's still missing (e.g. \"no building value set\", \"no acquisition date recorded\", \"no local comparable rent set\"), with a one-line explanation of why each item matters and where to fix it. The PDF export button only unlocks once every item is checked off — the numbers displayed above it are always live, but the official export is deliberately gated so you don't file something based on incomplete data.\n\nWhat feeds the calculation, in plain terms:\n• AfA (Absetzung für Abnutzung) — the annual depreciation of the building value, never the land. Configure it once per property (building value, rate, start date) in the \"AfA Setup\" tab; the first year is always calculated pro-rata by month, not a full year.\n• Loan interest (Schuldzinsen) — only the interest portion of a mortgage payment is deductible, never the principal repayment (Tilgung). Record each year's paid interest in the \"Loans\" tab.\n• Erhaltungsaufwand (repairs/maintenance) — ordinary repairs are deductible in the year paid, or you can spread larger ones evenly over 2–5 years (§82b EStDV) to smooth out a big renovation. Watch the warning: repairs in the first 3 years after buying that total more than 15% of the building value are treated by the tax office as acquisition-related production costs (anschaffungsnahe Herstellungskosten) and must be depreciated via AfA instead of deducted immediately.\n• The 66%-rule (§21 Abs. 2 EStG) — if you rent to someone below market rate, set the local comparable rent per apartment. Below 50% of that rent, only the matching percentage of expenses is deductible; between 50–66%, full deduction requires a positive long-term profit forecast (Totalüberschussprognose). The readiness check and any applicable warning both reflect this automatically once a comparable rent is on file.\n\nThe final number — the taxable surplus or loss (Überschuss/Verlust), adjusted for your ownership share if you don't own 100% — is what you report in Anlage V of your income tax return.",
      de: "Unterstützt die Anlage V (Einkünfte aus Vermietung und Verpachtung). Wer mehr als eine Immobilie verwaltet, landet zuerst im Tab „Übersicht\" — einer durchsuchbaren Liste aller Immobilien für das gewählte Jahr, jede Zeile mit Bereitschafts-Badge sowie Einnahmen, Abzügen und Ergebnis; ein Klick auf eine Zeile öffnet die vollständige Detailansicht dieser Immobilie (über „Zurück zur Übersicht\" geht es wieder zurück). Bei nur einer Immobilie gelangt man direkt in die Detailansicht.\n\nJede Detailansicht beginnt mit der Checkliste „Bereitschaft\" — nach demselben Prinzip wie die Mieter-Bereitschaftsprüfung der Nebenkostenabrechnung: Sie listet genau auf, was noch fehlt (z. B. „kein Gebäudewert hinterlegt\", „kein Anschaffungsdatum erfasst\", „keine ortsübliche Vergleichsmiete hinterlegt\"), jeweils mit einer kurzen Erklärung, warum der Punkt wichtig ist und wo er behoben wird. Der PDF-Export wird erst freigeschaltet, sobald jeder Punkt erfüllt ist — die angezeigten Zahlen sind immer aktuell, der offizielle Export ist aber bewusst gesperrt, damit nichts auf Basis unvollständiger Daten eingereicht wird.\n\nWas in die Berechnung einfließt, einfach erklärt:\n• AfA (Absetzung für Abnutzung) — die jährliche Abschreibung des Gebäudewerts, nie des Grundstücks. Einmal je Immobilie im Tab „AfA-Konfiguration\" einrichten (Gebäudewert, Satz, Beginn); das erste Jahr wird immer monatsgenau (zeitanteilig) berechnet, nicht als volles Jahr.\n• Schuldzinsen (Darlehen) — nur der Zinsanteil einer Darlehensrate ist abziehbar, nie die Tilgung. Die jährlich gezahlten Zinsen im Tab „Darlehen\" erfassen.\n• Erhaltungsaufwand (Reparaturen/Instandhaltung) — gewöhnliche Reparaturen sind im Zahlungsjahr abziehbar, größere lassen sich wahlweise gleichmäßig über 2–5 Jahre verteilen (§82b EStDV), um eine größere Renovierung zu glätten. Achtung bei der Warnung: Erhaltungsaufwand der ersten 3 Jahre nach dem Kauf, der insgesamt mehr als 15% des Gebäudewerts ausmacht, gilt als anschaffungsnahe Herstellungskosten und darf nicht sofort abgesetzt werden, sondern nur über die AfA.\n• Die 66-%-Regel (§21 Abs. 2 EStG) — bei verbilligter Vermietung die ortsübliche Vergleichsmiete je Wohnung hinterlegen. Unter 50% dieser Miete ist nur der entsprechende Anteil der Werbungskosten abziehbar; zwischen 50–66% ist der volle Abzug nur bei positiver Totalüberschussprognose möglich. Sowohl die Bereitschaftsprüfung als auch eine eventuelle Warnung berücksichtigen das automatisch, sobald eine Vergleichsmiete hinterlegt ist.\n\nDas Endergebnis — der Überschuss bzw. Verlust, bei abweichendem Eigentumsanteil entsprechend angepasst — ist der Wert, der in der Anlage V Ihrer Einkommensteuererklärung anzugeben ist.",
    },
  },
  {
    id: "mtd-uk",
    title: { en: "Making Tax Digital — UK only", de: "Making Tax Digital — nur UK" },
    body: {
      en: "Groundwork for HMRC's Making Tax Digital for Income Tax (sandbox): connect your HMRC account, enter your National Insurance Number so your business ID can be looked up, review the quarterly readiness check (based on the same recorded rent payments plus manually entered income/expenses), and submit quarterly updates/the final declaration once ready. Not yet approved for real production submissions.",
      de: "Grundlage für HMRC's Making Tax Digital for Income Tax (Sandbox): HMRC-Konto verbinden, Ihre National Insurance Number eintragen, damit Ihre Business-ID ermittelt werden kann, den Quartals-Bereitschaftscheck prüfen (basierend auf denselben erfassten Mietzahlungen plus manuell erfassten Einnahmen/Ausgaben) und bei Bereitschaft Quartalsmeldungen/die Abschlusserklärung einreichen. Noch nicht für echte Produktiv-Einreichungen freigegeben.",
    },
  },
  {
    id: "accounting",
    title: { en: "Buchhaltung (Accounting)", de: "Buchhaltung" },
    body: {
      en: "Double-entry bookkeeping (SKR04-style journal entries) for your organization, available to both markets.",
      de: "Doppelte Buchführung (Journalbuchungen im SKR04-Stil) für Ihre Organisation, verfügbar für beide Märkte.",
    },
  },
  {
    id: "team",
    title: { en: "Teamverwaltung (Team management)", de: "Teamverwaltung" },
    body: {
      en: "Invite colleagues to your organization and control which sections each person can access.",
      de: "Laden Sie Kolleginnen und Kollegen in Ihre Organisation ein und steuern Sie, auf welche Bereiche die jeweilige Person Zugriff hat.",
    },
  },
  {
    id: "audit-log",
    title: { en: "Audit-Log", de: "Audit-Log" },
    body: {
      en: "A record of who created or changed what and when, across the organization — useful once more than one person is working in the same account.",
      de: "Ein Protokoll, wer wann was angelegt oder geändert hat — hilfreich, sobald mehr als eine Person im selben Konto arbeitet.",
    },
  },
  {
    id: "language-market",
    title: { en: "Language & market", de: "Sprache & Markt" },
    body: {
      en: "Switch the interface language (EN/DE) at any time via the pill in the top bar (landing page) or dashboard header — it does not change your organization's market. The market (DE/UK) is chosen at signup and decides which market-specific sections you see; a super admin can see everything regardless of market.",
      de: "Die Oberflächensprache (EN/DE) lässt sich jederzeit über die Pille in der oberen Leiste (Landing-Page) oder im Dashboard-Header umschalten — das ändert nicht den Markt Ihrer Organisation. Der Markt (DE/UK) wird bei der Registrierung gewählt und bestimmt, welche marktspezifischen Bereiche Sie sehen; ein Super-Admin sieht unabhängig vom Markt alles.",
    },
  },
  {
    id: "admin",
    adminOnly: true,
    title: { en: "Super-Admin-Bereich", de: "Super-Admin-Bereich" },
    body: {
      en: "Visible only to super admins: Feature Management (enable/disable any section globally or per organization — this is how Objekt-Controlling, for example, gets turned on for a specific customer), user/trial management, the Leads CRM, and visitor satisfaction feedback collected from the landing page.",
      de: "Nur für Super-Admins sichtbar: Feature Management (jeden Bereich global oder pro Organisation aktivieren/deaktivieren — so wird z. B. Objekt-Controlling für einen bestimmten Kunden freigeschaltet), Nutzer-/Testphasenverwaltung, das Leads-CRM sowie das von der Landing-Page gesammelte Besucher-Feedback.",
    },
  },
];
