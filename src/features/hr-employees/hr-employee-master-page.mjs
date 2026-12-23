import { mastersMenuLink } from '../masters/master-navigation.mjs';
import { masterSidebar } from '../masters/master-sidebar.mjs';
import { themeHead, themeToggle } from '../theme/theme-toggle.mjs';
import { masterDataFileMenu } from '../master-data/file-menu.mjs';
import { tableCellAttributes } from '../master-data/table-layout.mjs';
import { hrEmployeeMaster as master, hrEmployeeMasterPath as path } from './hr-employee-master.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

// The Employee Master (HR) page: a search box, a drop-down for site, department and category, the list and its pages.
export function hrEmployeeMasterPage({ actor, masterDataPath, rows, total, all, filters, search, offset, pageSize, notice, readAt, site }) {
  const chosen = Object.fromEntries(filters.filter(filter => filter.chosen).map(filter => ['f_' + filter.key, filter.chosen]));
  const query = values => new URLSearchParams({ ...(search ? { q: search } : {}), ...chosen, ...values }).toString();
  const link = values => path + (query(values) ? '?' + query(values) : '');
  const pages = Math.max(1, Math.ceil(total / pageSize)), pageNo = Math.floor(offset / pageSize) + 1;
  const narrowed = Boolean(search || Object.keys(chosen).length);
  const body = rows.map(row => `<tr>${master.columns.map(([key, label], index) =>
    index ? `<td data-label="${escape(label)}"${tableCellAttributes(row[key])}>${escape(row[key])}</td>` : `<th scope="row">${escape(row[key])}</th>`).join('')}</tr>`).join('');
  const empty = all ? 'No employee matches. Clear the search or the filters to see the whole list.' : notice ? 'No list to show yet.' : 'HR lists no working employee at your site.';
  return `<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(master.name)} · Diesel</title><link rel="icon" href="/masters/assets/pulse.png">
  ${themeHead}
  <link rel="stylesheet" href="/masters/assets/workspace.css"><link rel="stylesheet" href="/entries/assets/workspace.css"><script defer src="/entries/assets/workspace-shell.js"></script>
  <link rel="stylesheet" href="/master-data/assets/master-data.css">
  <link rel="stylesheet" href="/masters/assets/records.css">
  <script type="module" src="/master-data/assets/download.js"></script>
  <script type="module" src="/master-data/assets/pulse-search.js"></script>
  <script type="module" src="/masters/assets/navigation.js"></script><script type="module" src="/masters/assets/sidebar-toggle.js"></script>
</head><body>
  <a class="skip" href="#workspace">Skip to ${escape(master.name)}</a>
  <header class="masthead">
    <div class="brand"><img src="/masters/assets/pulse.png" alt="" width="36" height="36">
      <span class="wordmark">Caliber <strong>Pulse</strong></span><span class="product">Diesel</span></div>
    <div class="account">${themeToggle}<span>${escape(actor.name)}</span><form method="post" action="/api/sign-out"><button>Sign out</button></form></div>
  </header>
  <div class="layout">
    ${masterSidebar({ hidden: true, masterData: true, masterDataPath, pulseMasters: true })}
    <main id="workspace" class="master-data-workspace" tabindex="-1" aria-labelledby="workspace-title">
      <header class="workspace-heading master-data-heading">
        ${mastersMenuLink(masterDataPath, 'Back to Master Data')}
        <h1 id="workspace-title">${escape(master.name)}</h1>
        <form class="pulse-search" role="search" aria-label="Search ${escape(master.name)}" method="get" action="${path}" data-pulse-search>
          <label class="pulse-search-box"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
            <input type="search" name="q" value="${escape(search)}" maxlength="256" placeholder="Search employee ID, name, designation…" aria-label="Search ${escape(master.name)}" data-pulse-q><kbd title="Press / to search">/</kbd></label>
          ${filters.map(filter => `<select name="f_${escape(filter.key)}" aria-label="${escape(filter.label)}" data-pulse-apply><option value="">All ${escape(filter.plural)}</option>${filter.values.map(value =>
            `<option${value === filter.chosen ? ' selected' : ''}>${escape(value)}</option>`).join('')}</select>`).join('')}
        </form>
        <div class="master-data-tools" data-export-source="${escape(path + '/records' + (query({}) ? '?' + query({}) : ''))}" data-export-name="employee-master-hr">
          ${masterDataFileMenu('Download')}
        </div>
      </header>
      ${site ? `<p class="record-meta">Site · ${escape(site)}</p>` : ''}
      <p class="record-meta">Read only, from HR${readAt ? ' · list read ' + escape(readAt) : ''}. To add or correct a person, change it in HR Pulse; Diesel shows it within 15 minutes.</p>
      <p class="pulse-result">Showing <b>${total.toLocaleString('en-IN')}</b>${narrowed ? ' of ' + all.toLocaleString('en-IN') : ''} employee${total === 1 ? '' : 's'}${filters.filter(filter => filter.chosen).map(filter => ' · ' + escape(filter.chosen)).join('')}${search ? ' · “' + escape(search) + '”' : ''}${narrowed ? ` · <a href="${path}">Clear filters</a>` : ''}</p>
      <output class="master-data-feedback" aria-live="polite"></output>
      ${notice ? `<p class="record-meta" role="alert">${escape(notice)}</p>` : ''}
      <div class="master-data-table" role="region" aria-label="${escape(master.name)} records" tabindex="0">
        <table>
          <thead><tr>${master.columns.map(([, label], index) => `<th scope="col"${index === 0 ? ' data-record-key' : ''}>${escape(label)}</th>`).join('')}</tr></thead>
          <tbody>${body || `<tr class="master-data-empty"><td colspan="${master.columns.length}">${empty}</td></tr>`}</tbody>
        </table>
      </div>
      <nav class="pulse-pager" aria-label="${escape(master.name)} pages">
        ${offset ? `<a class="pulse-page-prev" href="${escape(link({ offset: Math.max(0, offset - pageSize) }))}">‹ Previous</a>` : '<span class="pulse-page-prev off" aria-disabled="true">‹ Previous</span>'}
        <span class="pulse-page-no">Page ${pageNo} of ${pages} · ${total ? (offset + 1).toLocaleString('en-IN') + '–' + Math.min(offset + pageSize, total).toLocaleString('en-IN') : 0} of ${total.toLocaleString('en-IN')}</span>
        ${offset + pageSize < total ? `<a class="pulse-page-next" href="${escape(link({ offset: offset + pageSize }))}">Next ›</a>` : '<span class="pulse-page-next off" aria-disabled="true">Next ›</span>'}
      </nav>
    </main>
  </div>
</body></html>`;
}
