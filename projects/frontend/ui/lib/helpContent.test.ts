import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import i18n from "./i18n";
import { HELP_TOPICS, SECTION_HELP_TOPICS } from "./helpContent";

const LANGS = ["de", "en"] as const;
const dashboard = readFileSync(new URL("../pages/dashboard.tsx", import.meta.url), "utf8");

// Names on the screen that are written in the component instead of i18n.ts.
const NOT_TRANSLATED = [
  "Stammdaten", "Feature Management", "Super Admin", "Leads", "Visitor Satisfaction", "In-App Feedback",
  "Survey Questions", "Data Export / Import",
];

const labels = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Object.values(value ?? {}).flatMap(labels);

test("every section in the menu has help", () => {
  const menu = dashboard.slice(dashboard.indexOf("const ALL_NAV_ITEMS"), dashboard.indexOf("const NAV_ITEMS"));
  const sections = [...menu.matchAll(/\bid: "(\w+)"/g)].map(m => m[1]);
  assert.ok(sections.length > 15, "menu found");
  assert.deepEqual(sections.filter(id => !SECTION_HELP_TOPICS[id]?.length), []);
  assert.deepEqual(Object.keys(SECTION_HELP_TOPICS).filter(id => !sections.includes(id)), []);
});

test("sections and topics fit together", () => {
  const ids = HELP_TOPICS.map(t => t.id), used = Object.values(SECTION_HELP_TOPICS).flat();
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  assert.deepEqual(used.filter(id => !ids.includes(id)), []);
  assert.deepEqual(ids.filter(id => !used.includes(id)), []);
  for (const topic of HELP_TOPICS) for (const lang of LANGS) {
    assert.ok(topic.title[lang].trim() && topic.body[lang].trim(), `${topic.id} ${lang}`);
  }
});

test("names quoted in the help exist on the screen", () => {
  for (const lang of LANGS) {
    const known = new Set([...labels(i18n.getDataByLanguage(lang)), ...NOT_TRANSLATED]);
    const quoted = HELP_TOPICS.flatMap(t =>
      [...t.body[lang].matchAll(lang === "de" ? /„([^“]+)“/g : /“([^”]+)”/g)].map(m => ({ id: t.id, name: m[1] })));
    assert.ok(quoted.length > 80, lang);
    assert.deepEqual(quoted.filter(q => !known.has(q.name)), [], lang);
  }
});
