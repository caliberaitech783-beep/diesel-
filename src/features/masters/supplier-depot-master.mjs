export const supplierDepotMaster = [
  {
    name: 'Supplier and depot',
    fields: [
      { label: 'Supplier (A/C Code)', required: true },
      { label: 'Depot name', required: true },
      { label: 'Depot location (city, state)', required: true },
      { label: 'Expected delivery days', required: true, type: 'number', step: 1, min: 1, max: 30, hint: 'Number of days diesel takes to reach site from this depot.' },
      { label: 'GPS location', required: false },
      { label: 'Status', required: true },
    ],
  },
];
