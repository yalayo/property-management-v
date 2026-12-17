// Placeholder tokens available to contract-template paragraphs. A paragraph's
// body/heading may contain `{{tokenName}}`; buildContractTokens resolves every
// token from the tenant/apartment/property(/garage) records already loaded in
// the app, and substitutePlaceholders fills them in at PDF-generation time.

import { formatDate } from "./date";

export const CONTRACT_TOKENS: { key: string; label: string }[] = [
  { key: "mieterVorname",  label: "Vorname des Mieters" },
  { key: "mieterNachname", label: "Nachname des Mieters" },
  { key: "mieterName",     label: "Voller Name des Mieters" },
  { key: "mieterStrasse",  label: "Straße des Mieters (bisherige Anschrift)" },
  { key: "mieterPlzOrt",   label: "PLZ/Ort des Mieters (bisherige Anschrift)" },
  { key: "mieterTelefon",  label: "Telefonnummer des Mieters" },
  { key: "mieterEmail",    label: "E-Mail des Mieters" },
  { key: "vermieterName",    label: "Name des Vermieters" },
  { key: "vermieterStrasse", label: "Straße des Vermieters" },
  { key: "vermieterPlzOrt",  label: "PLZ/Ort des Vermieters" },
  { key: "objektName",    label: "Name der Immobilie" },
  { key: "objektStrasse", label: "Straße der Immobilie" },
  { key: "objektPlzOrt",  label: "PLZ/Ort der Immobilie" },
  { key: "wohnungCode",   label: "Wohnungsbezeichnung" },
  { key: "wohnflaeche",   label: "Wohnfläche (m²)" },
  { key: "kaltmiete",     label: "Kaltmiete" },
  { key: "nebenkosten",   label: "Nebenkosten-Vorauszahlung" },
  { key: "garage",        label: "Garagenmiete (leer, falls keine Garage)" },
  { key: "gesamtmiete",   label: "Gesamtmiete (Kaltmiete + NK + Garage)" },
  { key: "kaution",       label: "Kaution" },
  { key: "mietbeginn",    label: "Mietbeginn (Datum)" },
  { key: "heute",         label: "Heutiges Datum" },
  { key: "ort",           label: "Ort (für Unterschrift)" },
  { key: "iban",          label: "IBAN" },
  { key: "bankname",      label: "Bank" },
  { key: "kontoinhaber",  label: "Kontoinhaber" },
];

function fmtEur(v: number | string | null | undefined): string {
  const n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : v;
  if (n == null || isNaN(n)) return "";
  return `${n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR`;
}

function num(v: any): number {
  const n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : Number(v);
  return isNaN(n) ? 0 : n;
}

export function buildContractTokens(opts: {
  tenant: any;
  apartment?: any;
  property?: any;
  garage?: any;
}): Record<string, string> {
  const { tenant, apartment, property, garage } = opts;

  const firstName = tenant?.["first-name"] ?? "";
  const lastName  = tenant?.["last-name"] ?? "";
  const kaltmiete = num(tenant?.kaltmiete);
  const nk        = num(tenant?.["nebenkosten-warm"]);
  const garageRent = garage ? num(garage["monthly-rent"]) : 0;

  return {
    mieterVorname:  firstName,
    mieterNachname: lastName,
    mieterName:     [firstName, lastName].filter(Boolean).join(" "),
    mieterStrasse:  tenant?.street ?? "",
    mieterPlzOrt:   tenant?.["postal-city"] ?? "",
    mieterTelefon:  tenant?.phone ?? "",
    mieterEmail:    tenant?.email ?? "",

    vermieterName:    property?.["landlord-name"] ?? property?.name ?? "",
    vermieterStrasse: property?.["landlord-street"] ?? "",
    vermieterPlzOrt:  property?.["landlord-postal-city"] ?? "",

    objektName:    property?.name ?? "",
    objektStrasse: property?.address ?? "",
    objektPlzOrt:  [property?.["postal-code"], property?.city].filter(Boolean).join(" "),

    wohnungCode: apartment?.code ?? "",
    wohnflaeche: apartment?.wohnflaeche != null ? `${num(apartment.wohnflaeche).toLocaleString("de-DE")} qm` : "",

    kaltmiete:   fmtEur(kaltmiete),
    nebenkosten: fmtEur(nk),
    garage:      garage ? fmtEur(garageRent) : "",
    gesamtmiete: fmtEur(kaltmiete + nk + garageRent),
    kaution:     tenant?.deposit != null ? fmtEur(tenant.deposit) : "",

    mietbeginn: tenant?.["start-date"] ? formatDate(tenant["start-date"]) : "",
    heute:      formatDate(new Date()),
    ort:        property?.city ?? "",

    iban:         property?.iban ?? "",
    bankname:     property?.["bank-name"] ?? "",
    kontoinhaber: property?.["landlord-name"] ?? property?.name ?? "",
  };
}

const TOKEN_RE = /\{\{(\w+)\}\}/g;

export function substitutePlaceholders(text: string, tokens: Record<string, string>): string {
  if (!text) return "";
  return text.replace(TOKEN_RE, (match, key) => (key in tokens ? tokens[key] : match));
}
