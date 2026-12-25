// Reports: the search box and the area buttons narrow the cards.
const box = document.getElementById('rp-search'), chips = [...document.querySelectorAll('.rp-chips button')], cards = [...document.querySelectorAll('.rp-card')];
let area = '';
const show = () => { const words = box.value.toLowerCase().split(/\s+/).filter(Boolean); for (const card of cards) { const text = card.textContent.toLowerCase(); card.hidden = Boolean(area && card.dataset.area !== area) || !words.every(word => text.includes(word)); } };
box.addEventListener('input', show);
for (const chip of chips) chip.addEventListener('click', () => { area = chip.dataset.area; for (const other of chips) other.setAttribute('aria-pressed', String(other === chip)); show(); });
