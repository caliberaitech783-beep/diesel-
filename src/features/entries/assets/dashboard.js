// Diesel Dashboard: the period and site apply as soon as they are changed, as in the prototype; Show stays for keyboards.
{
  const form = document.querySelector('[data-dash-filter]');
  if (form) {
    form.classList.add('live');
    for (const box of form.querySelectorAll('input[type=date], select')) box.addEventListener('change', () => {
      const from = form.elements.from.value, to = form.elements.to.value;
      if (from && to && from <= to) form.requestSubmit();
    });
  }
}
