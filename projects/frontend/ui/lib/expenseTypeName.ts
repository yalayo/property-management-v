export type NamedExpenseType = { key?: string; name?: string; "name-de"?: string; "name-en"?: string };

/** Name of an expense type in `lang`; the German one if it has none in that language. */
export function expenseTypeName(type: NamedExpenseType, lang: string): string {
  const own = lang.startsWith("de") ? undefined : type["name-en"];
  return own || type["name-de"] || type["name-en"] || type.name || type.key || "";
}
