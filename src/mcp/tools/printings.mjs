// Naming the printing of a person's copies in tool output: (SET) NUMBER and finish, as text lists write
// them, so a copy reported here can be pasted back into remove_cards or move_cards.

const FINISHES = { normal: 'non-foil', foil: 'foil', etched: 'etched' };

// e.g. "(TRK) 363 non-foil", or "(TRK) 363" without a finish. A copy whose printing isn't known says so.
export function printingLabel({ set, collectorNumber, finish }) {
  const printing = set ? `(${set.toUpperCase()}) ${collectorNumber}` : '(printing unknown)';
  return finish ? `${printing} ${FINISHES[finish] ?? finish}` : printing;
}

// A collection row's printing: its own set and number when the row gave them, else its matched card's.
export function rowPrinting(row, index) {
  const card = index.byId.get(row.scryfallId);
  return {
    set: row.set ?? card?.set,
    collectorNumber: row.set ? row.collectorNumber : card?.collectorNumber,
    finish: row.finish,
  };
}

// Every card's copies by binder and printing, from a person's collections (loadCollections): oracle ID ->
// [{ binder, isProtected, printings: [{ label, copies }] }], in binder and row order. Rows with no
// card data can't be tied to a card and are left out.
export function holdingsByCard(collections, index) {
  const byCard = new Map();
  for (const source of collections.sources) {
    for (const row of source.rows) {
      const oracleId = index.byId.get(row.scryfallId)?.oracleId;
      if (!oracleId) continue;
      const binders = byCard.get(oracleId) ?? new Map();
      const binder = binders.get(source.name) ?? {
        binder: source.name,
        isProtected: source.isProtected,
        counts: new Map(),
      };
      const label = `${printingLabel(rowPrinting(row, index))}${row.isProxy ? ' proxy' : ''}`;
      binder.counts.set(label, (binder.counts.get(label) ?? 0) + row.quantity);
      binders.set(source.name, binder);
      byCard.set(oracleId, binders);
    }
  }
  return new Map(
    [...byCard].map(([oracleId, binders]) => [
      oracleId,
      [...binders.values()].map(({ binder, isProtected, counts }) => ({
        binder,
        isProtected,
        printings: [...counts].map(([label, copies]) => ({ label, copies })),
      })),
    ]),
  );
}

// e.g. "Sorted: 1x (TRK) 363 non-foil; Valuables (protected): 1x (TRK) 7 foil".
export const holdingsText = (holdings = []) =>
  holdings
    .map(
      ({ binder, isProtected, printings }) =>
        `${binder}${isProtected ? ' (protected)' : ''}: ${printings.map(({ label, copies }) => `${copies}x ${label}`).join(', ')}`,
    )
    .join('; ') || 'none owned';
