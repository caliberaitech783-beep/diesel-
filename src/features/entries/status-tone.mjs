// One colour for each state, the same on every list, dashboard, form and saved record:
// grey for a draft, amber while it waits on someone, green once approved, red when returned or declined.
const tone = { Draft: 'draft', Superseded: 'draft', Saved: 'waiting', 'Awaiting approval': 'waiting', 'Awaiting Treasury': 'waiting', 'Awaiting payment': 'waiting',
  'Receipt review': 'waiting', Requested: 'waiting', Posted: 'posted', Returned: 'returned', Rejected: 'returned', 'In transit': 'transit' };
export const statusTone = status => tone[status] ?? 'waiting';
export const approvalTones = { pending: 'waiting', approved: 'posted', declined: 'returned' };
