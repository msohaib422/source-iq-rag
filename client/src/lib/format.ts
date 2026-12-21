/** Small presentation helpers shared by the pages. */

/** "1 page" / "2 pages" — the count and its correctly pluralised noun. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
