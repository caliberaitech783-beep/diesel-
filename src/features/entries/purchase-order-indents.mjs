import { sourceChoices } from './entry-choices.mjs';
import { formatIndentNumber, indentDueDate } from './indent-details.mjs';

// Only approved indents of this PO's selected site, with their uncommitted balance.
export function purchaseOrderIndents(doc, rows, actor) {
  const site = doc.rev ? doc.site : actor.selectedSite ?? actor.site;
  if (!site || site !== doc.site || site !== actor.site) return [];
  const local = rows.filter(row => row.site === site);
  return sourceChoices({ source: 'E1' }, doc, local, actor).map(row => {
    const ordered = local.filter(order => order.type === 'E2' && order.id !== doc.id && order.data.indent === row.id && !order.data?.amendOf && order.id !== doc.data?.amendOf
      && !['Draft', 'Returned', 'Superseded'].includes(order.status)).reduce((sum, order) => sum + Number(order.result.litres ?? 0), 0);
    // The indent's required date becomes the order's delivery date when the indent is chosen.
    return { value: row.id, label: formatIndentNumber(row.number), site, day: row.day, required: indentDueDate(row),
      litres: row.result.litres, remaining: row.closed ? Number(local.find(order => order.id === doc.data?.amendOf)?.result?.litres ?? 0) : Math.max(0, row.result.litres - ordered), remarks: row.data.remarks ?? '' };
  }).sort((a, b) => b.day.localeCompare(a.day) || a.label.localeCompare(b.label, 'en', { numeric: true }));
}
