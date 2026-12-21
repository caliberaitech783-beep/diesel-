// The document types an entry can be made under, each tied to the one module that offers it.
// A module's Document Type box lists only the active types saved here for that module.
export const documentTypeModules = ['Vehicle fuel Issue', 'GRN & Department Inspection', 'Inter Unit Transfer', 'Internal Transfer', 'ISSUE RETURN', 'Purchase Bill'];

export const documentTypeMaster = [
  {
    name: 'Document type',
    fields: [
      { label: 'Document Type Name', required: true },
      { label: 'To be Used in (Module)', required: true, options: documentTypeModules, hint: 'The module whose Document Type box offers this type.' },
      { label: 'Status', required: true },
    ],
  },
];
