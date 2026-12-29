import { test } from "node:test";
import assert from "node:assert/strict";
import { detectBankName, isValidIban, parseStatement } from "./bankParser";

const HEAD = ["HypoVereinsbank", "IBAN: DE89 3704 0044 0532 0130 00", "Kontoinhaber: Max Muster"];
const ROWS = [
  "03.01.2025", "03.01.2025", "SEPA-GUTSCHRIFT", "Miete Müller", "600,00 EUR",
  "10.01.2025", "10.01.2025", "SEPA-LASTSCHRIFT", "Stadtwerke Rechnung 12,", "-80,50 EUR",
];
const amounts = (s: ReturnType<typeof parseStatement>) => s.transactions.map(tx => tx.amount);
const balances = (s: ReturnType<typeof parseStatement>) => [s.opening, s.closing];

test("transactions, balances, period and account are read", () => {
  const s = parseStatement([...HEAD, "Kontoauszug vom 01.01.2025 bis 31.01.2025", "Alter Kontostand", "1.000,00 EUR", ...ROWS, "Neuer Kontostand", "1.519,50 EUR"]);
  assert.deepEqual(s.transactions[0], { date: "2025-01-03", description: "SEPA-GUTSCHRIFT Miete Müller", amount: 600, year: 2025, month: 1 });
  assert.deepEqual(amounts(s), [600, -80.5]);
  assert.deepEqual(balances(s), [1000, 1519.5]);
  assert.deepEqual(s.period, { from: "2025-01-01", to: "2025-01-31", year: 2025, month: 1 });
  assert.equal(s.meta?.iban, "DE89370400440532013000");
});

test("the balance below the last transaction does not change its amount", () => {
  for (const end of [["Neuer Kontostand", "1.519,50 EUR"], ["Neuer Kontostand 1.519,50 EUR"], ["Neuer", "Kontostand", "1.519,50"], ["Kontostand am", "31.01.2025", "EUR 1.519,50"]])
    assert.deepEqual(amounts(parseStatement([...ROWS, ...end])), [600, -80.5], end.join("|"));
});

test("balances are found however a bank writes them", () => {
  const cases: [string[], string[], (number | null)[]][] = [
    [["Kontostand am 31.12.2024", "1.000,00"], ["Kontostand am 31.01.2025", "1.519,50"], [1000, 1519.5]],
    [["Saldovortrag 1.000,00 H"], ["Endsaldo 1.519,50 H"], [1000, 1519.5]],
    [["Alter Saldo 2.000,00 S"], ["Neuer Saldo 1.480,50 S"], [-2000, -1480.5]],
    [["Anfangssaldo 100,00-"], ["Schlusssaldo 419,50+"], [-100, 419.5]],
    [["Alter Kontostand", "Neuer Kontostand", "1.000,00", "1.519,50"], [], [1000, 1519.5]],
    [["Opening balance 1.000,00"], ["Closing balance 1.519,50"], [1000, 1519.5]],
    [["Alter Kontostand vom 31.12.2024 1.000,00"], ["Neuer Kontostand vom 31.01.2025 1.700,00"], [1000, 1700]],
    [[], ["Kontostand am 31.01.2025 1.519,50"], [null, 1519.5]],
    [[], [], [null, null]],
  ];
  for (const [before, after, expected] of cases)
    assert.deepEqual(balances(parseStatement([...before, ...ROWS, ...after])), expected, [...before, ...after].join("|"));
});

test("a row with text behind its amount is only taken when the balances prove it", () => {
  const rows = [...ROWS, "Seite 1 von 2", "20.01.2025", "20.01.2025", "Miete Ada", "50,00 EUR"];
  const proven = parseStatement(["Alter Kontostand 1.000,00", ...rows, "Neuer Kontostand 1.569,50"]);
  assert.deepEqual(amounts(proven), [600, -80.5, 50]);
  assert.deepEqual(proven.transactions[1].description, "SEPA-LASTSCHRIFT Stadtwerke Rechnung 12,");
  assert.deepEqual(amounts(parseStatement(["Alter Kontostand 1.000,00", ...rows, "Neuer Kontostand 1.700,00"])), [600, 50]);
  assert.deepEqual(amounts(parseStatement(rows)), [600, 50]);
});

test("without a printed period the transactions tell the month", () => {
  const row = (d: string) => [d, d, "Miete", "1,00 EUR"];
  const period = (...dates: string[]) => { const p = parseStatement(dates.flatMap(row)).period!; return [p.from, p.to, p.year, p.month]; };
  assert.deepEqual(period("30.12.2024", "28.01.2025"), ["2024-12-30", "2025-01-28", 2025, 1]);
  assert.deepEqual(period("05.02.2025"), ["2025-02-05", "2025-02-05", 2025, 2]);
  // Some other range on the page, not that of the statement
  assert.equal(parseStatement(["Mietzeitraum 01.03.2024 - 31.03.2024", ...row("05.02.2025")]).period!.month, 2);
  assert.equal(parseStatement(["Nichts"]).period, null);
});

test("the account of the statement is told apart from those of tenants", () => {
  const own = "DE89 3704 0044 0532 0130 00", tenant = "DE02 1002 0500 0003 2871 00", key = (s: string) => s.replace(/\s/g, "");
  const withTenant = ["03.01.2025", "03.01.2025", "Miete Müller Sparkasse IBAN:", tenant, "600,00 EUR"];
  const meta = (parts: string[], known: string[] = []) => { const m = parseStatement(parts, known).meta; return m && [m.iban, m.ownAccount]; };
  assert.deepEqual(meta(["Konto", own, ...withTenant]), [key(own), true]);
  assert.deepEqual(meta(["IBAN:", own, "Erstellt am 31.01.2025", ...withTenant]), [key(own), true]);
  // Not in the head: only an account that is known already is certain.
  assert.deepEqual(meta([...withTenant, "Neuer Kontostand 1,00", "IBAN:", own]), [key(tenant), false]);
  assert.deepEqual(meta([...withTenant, "Neuer Kontostand 1,00", "IBAN:", own], [key(own)]), [key(own), true]);
  assert.deepEqual(meta(["IBAN: DE88 3704 0044 0532 0130 00", ...ROWS]), ["DE88370400440532013000", false], "wrong check digits");
  // Rows that are only a guess, or none at all, do not make a tenant's IBAN certain.
  assert.deepEqual(meta(["03.01.2025", "03.01.2025", "Miete Müller IBAN:", tenant, "600,00 EUR", "Seite 1"]), [key(tenant), false]);
  assert.deepEqual(meta(["Miete Müller IBAN:", tenant]), [key(tenant), false]);
  assert.equal(meta(ROWS), null);
  assert.equal(parseStatement(["IBAN:", own, ...withTenant]).meta?.bankName, "Commerzbank", "not the bank of the tenant");
});

test("the owner ends where the next label starts", () => {
  const iban = ["IBAN: DE89 3704 0044 0532 0130 00", ...ROWS];
  for (const next of ["", "BIC COBADEFF", "Kontonummer 532013000", "Girokonto EUR"])
    assert.equal(parseStatement([`Kontoinhaber: Max Muster-Datumski ${next}`, ...iban]).meta?.owner, "Max Muster-Datumski", next);
  assert.equal(parseStatement([...iban, "Kontoinhaber: Erika Beispiel"]).meta?.owner, undefined, "not from the transactions");
});

test("IBANs and banks", () => {
  for (const iban of ["DE89370400440532013000", "AT611904300234573201", "GB82WEST12345698765432"]) assert.ok(isValidIban(iban), iban);
  for (const iban of ["", "DE89", "DE98370400440532013000", "de89370400440532013000"]) assert.ok(!isValidIban(iban), iban);
  assert.equal(detectBankName("DE12120300001234567890"), "DKB");
  assert.equal(detectBankName("DE12700202701234567890", "HypoVereinsbank Kontoauszug"), "HypoVereinsbank");
  assert.equal(detectBankName("DE12700501011234567890"), "Sparkasse");
  assert.equal(detectBankName("AT611904300234573201"), "");
});

test("written-out month names still work", () => {
  const s = parseStatement(["12. Dez. 2023", "Max Mieter Miete", "1.015,00", "15. Dez. 2023", "Hausgeld", "-200,00"]);
  assert.deepEqual(s.transactions.map(tx => [tx.date, tx.amount]), [["2023-12-12", 1015], ["2023-12-15", -200]]);
});
