// A table-driven test without rows leaves no test behind and so says nothing: here it fails.
export type Table = (...table: unknown[]) => (...test: unknown[]) => unknown;

/** `each` or `for`, which for an empty table makes one test (`it`) that fails. */
export const strictTable =
  (plain: Table, it: (title: string, run: () => void) => unknown): Table =>
  (...table) => {
    const [rows] = table;
    // A template table (each`…`) carries its headings and is never empty here.
    if (!Array.isArray(rows) || rows.length > 0) return plain(...table);
    return (title) =>
      it(`${String(title)} (table)`, () => {
        throw new Error('This table has no rows, so nothing was checked.');
      });
  };
