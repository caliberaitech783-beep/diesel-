// The Depot Master as other forms read it: each active depot with the supplier it belongs to.
const text = value => String(value ?? '').trim();

export function supplierDepotRows(records) {
  return (records ?? []).filter(record => record?.values && record.status !== 'deleted' && !/^inactive$/i.test(text(record.values.Status)))
    .map(({ values }) => ({ supplier: text(values['Supplier (A/C Code)']), depot: text(values['Depot name']), place: text(values['Depot location (city, state)']) }))
    .filter(row => row.supplier && row.depot);
}
