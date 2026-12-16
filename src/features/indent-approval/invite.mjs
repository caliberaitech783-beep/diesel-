// An invite for one person on an approver or summary list: a link that opens the right Telegram bot with Start,
// a Copy button, and a WhatsApp message to send it. The person still shares their mobile number once, and it
// must match the number on the list, so a forwarded link is of no use to anyone who is not listed.
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export const botLink = (username, start = 'diesel') => /^\w{5,32}$/.test(String(username ?? '')) ? 'https://t.me/' + username + '?start=' + start : '';

export function inviteMessage({ name, link, purpose }) {
  return 'Hi ' + (String(name ?? '').trim() || 'there') + ', please open this link in Telegram and press Start, then tap "Share my mobile number". '
    + 'You will then get ' + purpose + ' from Caliber Diesel on Telegram.\n' + link;
}

// The WhatsApp address for a 10-digit Indian mobile, or WhatsApp's own contact picker when there is no number.
export function whatsappLink(phone, text) {
  const digits = String(phone ?? '').replace(/\D/g, '').slice(-10);
  return 'https://wa.me/' + (/^[6-9]\d{9}$/.test(digits) ? '91' + digits : '') + '?text=' + encodeURIComponent(text);
}

// The cell shown beside a person who has not linked yet. Without the bot's name there is no link to give.
export function inviteTools({ username, name, phone, purpose, start, waiting = 'Waiting for Start in the bot' }) {
  const link = botLink(username, start);
  if (!link) return '<span class="waiting">' + escape(waiting) + '</span>';
  const text = inviteMessage({ name, link, purpose });
  return `<span class="waiting">Not connected yet</span><div class="invite"><input class="invite-link" readonly value="${escape(link)}" aria-label="Telegram link for ${escape(name)}">
    <button type="button" class="invite-copy" data-copy="${escape(text)}">Copy invite</button>
    <a class="invite-wa" href="${escape(whatsappLink(phone, text))}" target="_blank" rel="noopener">Send on WhatsApp</a></div>`;
}

export const inviteScript = path => `<script src="${path}/assets/invite.js" defer></script>`;
