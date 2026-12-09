# Objekt-Controlling: Liquiditätsübersicht & Soll-/Ist-Check

## Das Problem

Viele Vermieter mit mehreren Objekten kennen die Situation: Man möchte auf
einen Blick wissen, wie ein bestimmtes Haus **aktuell** finanziell dasteht —
nicht erst am Jahresende bei der Nebenkostenabrechnung, sondern jeden Monat:

> "Was hat dieses Haus diesen Monat eingenommen, was hat es ausgegeben und
> was bleibt übrig?"

Bisher bedeutet das in der Praxis: Kontoauszüge durchsehen, Zahlen in Excel
übertragen, Formeln pflegen — und das parallel zur eigentlichen
Verwaltungssoftware. Bei wachsendem Bestand wird das schnell aufwendig und
fehleranfällig. Besonders ärgerlich: Wenn ein Versorger (Stadtwerke,
Fernwärme, Versicherung) plötzlich zwei oder drei Monate nicht abbucht,
merkt man das oft erst Monate später — durch eine Mahnung, eine
Nachzahlung oder beim zufälligen Prüfen der Kontoauszüge.

**Objekt-Controlling** löst genau das: eine Liquiditätsübersicht je
Immobilie, direkt im Dashboard, plus eine automatische Frühwarnung bei
ausbleibenden wiederkehrenden Zahlungen.

## Wichtige Abgrenzung

Objekt-Controlling ist **kein Ersatz für die Nebenkostenabrechnung** und
verwendet auch nicht deren Daten. Die Nebenkostenabrechnung rechnet rückwirkend
ein ganzes Abrechnungsjahr ab und verteilt die Kosten auf die Mieter.
Objekt-Controlling dagegen zeigt den **aktuellen, laufenden Monat** —
eine reine Status- und Liquiditätssicht für den Vermieter selbst, unabhängig
von der jährlichen Abrechnung. Beide Funktionen laufen nebeneinander und
beeinflussen sich nicht.

## Was das Dashboard zeigt

Pro Immobilie, mit Monats-Navigation (← aktueller Monat →):

| Bereich | Inhalt |
|---|---|
| **Einnahmen** | Gesamte Mieteinnahmen, aufgeteilt in Kaltmiete und Nebenkostenvorauszahlung (automatisch aus den erfassten Mietzahlungen), plus sonstige Einnahmen |
| **Ausgaben** | Darlehensraten, Rücklagen, Heiz- und Betriebskosten, regelmäßige Versorgerkosten, sonstige Ausgaben |
| **Überschuss / verfügbare Liquidität** | Einnahmen minus Ausgaben für den gewählten Monat |
| **Soll-/Ist-Check** | Warnt, wenn eine als wiederkehrend markierte Ausgabe seit 2 oder mehr abgeschlossenen Monaten nicht gebucht wurde |

Die Mieteinnahmen werden **automatisch** aus den bereits im System erfassten
Mietzahlungen übernommen — hier ist keine Doppelerfassung nötig. Ausgaben
(Darlehensraten, Rücklagen, Betriebskosten, Versorgerkosten, Sonstiges)
werden monatlich manuell gebucht, ähnlich wie man es heute mit
Kontoauszügen/Excel macht, nur direkt im System und mit sofortiger
Auswertung.

## Beispiel: Mehrfamilienhaus "Holunderweg 4"

Ein Vermieter wählt das Objekt "Holunderweg 4" aus und sieht für November 2026:

- **Einnahmen:** € 4.200,00 (davon € 3.600,00 Kaltmiete, € 600,00
  Nebenkostenvorauszahlung)
- **Ausgaben:** € 1.150,00 Darlehensrate, € 200,00 Rücklage, € 380,00
  Heiz-/Betriebskosten, € 95,00 Versorgerkosten
- **Überschuss:** € 2.375,00

Darunter erscheint eine Warnung: *"Stadtwerke München — seit 2 Monaten
keine Zahlung erfasst"* mit einem Button "Zahlung erfassen". Der Vermieter
sieht sofort, dass hier etwas nicht stimmt — ohne erst Kontoauszüge
durchsuchen zu müssen.

## Soll-/Ist-Check einrichten

1. In der Immobilie den neuen Tab **"Controlling"** öffnen.
2. Unter **"Wiederkehrende Ausgaben"** einen Eintrag anlegen, z. B.
   "Stadtwerke München" mit Kategorie "Regelmäßige Versorgerkosten" und
   optional dem erwarteten Betrag.
3. Jeden Monat, wenn die tatsächliche Abbuchung erfolgt, die Zahlung unter
   "Buchungen diesen Monat" erfassen (verknüpft automatisch mit der
   wiederkehrenden Ausgabe).
4. Bleibt eine Buchung zwei volle Monate in Folge aus, erscheint die
   Warnung automatisch — ganz ohne manuelles Nachhalten.

## Verfügbarkeit & Aktivierung

Objekt-Controlling ist eine eigenständige, über den Super-Admin-Bereich
**ein- und ausschaltbare** Funktion (Feature: *"Objekt-Controlling"*) —
sowohl global als auch pro Kunde einzeln steuerbar. Sie steht sowohl
deutschen als auch britischen Kunden zur Verfügung.

## Nächste Schritte (Ausblick)

Ein natürlicher nächster Ausbauschritt — noch nicht Teil dieser Version —
wäre ein automatisch generierter **Monatsbericht für Eigentümer**, der
genau diese Liquiditätsübersicht als PDF oder E-Mail-Zusammenfassung
bereitstellt, ohne dass der Verwalter die Zahlen manuell aufbereiten muss.
