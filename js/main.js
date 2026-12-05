/* Cut Line Customs — shared site behaviour (mockup) */
(function () {
  var root = document.documentElement;
  if (!root.classList.contains('intro')) root.classList.add('ready');

  /* mobile menu */
  var toggle = document.querySelector('.menu-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var open = document.body.classList.toggle('menu-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.querySelectorAll('.mobile-nav a').forEach(function (a) {
      a.addEventListener('click', function () { document.body.classList.remove('menu-open'); toggle.setAttribute('aria-expanded', 'false'); });
    });
  }

  /* toast */
  var toast = document.createElement('div');
  toast.className = 'toast'; toast.setAttribute('role', 'status');
  document.body.appendChild(toast);
  var toastTimer;
  function showToast(msg) {
    toast.textContent = msg; toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 2200);
  }

  /* cart (mock — remembers count for this session) */
  var countEls = document.querySelectorAll('.cart-count');
  function getCount() { try { return +sessionStorage.getItem('clc-cart') || 0; } catch (e) { return 0; } }
  function renderCount(bump) {
    var n = getCount();
    countEls.forEach(function (el) {
      el.textContent = n; el.hidden = n === 0;
      if (bump) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    });
  }
  renderCount(false);
  document.querySelectorAll('[data-add]').forEach(function (btn) {
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      try { sessionStorage.setItem('clc-cart', getCount() + 1); } catch (e) {}
      renderCount(true);
      showToast('Added ' + btn.getAttribute('data-add') + ' to cart');
    });
  });

  /* option chips (one selection per group, updates price) */
  document.querySelectorAll('.options').forEach(function (group) {
    group.addEventListener('click', function (ev) {
      var chip = ev.target.closest('.chip'); if (!chip) return;
      ev.preventDefault();
      group.querySelectorAll('.chip').forEach(function (c) { c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'); });
      var price = chip.getAttribute('data-price');
      var card = group.closest('.card');
      if (price && card) card.querySelector('.price').textContent = price;
    });
  });

  /* shop filters */
  var filters = document.querySelector('.filters');
  if (filters) {
    filters.addEventListener('click', function (ev) {
      var chip = ev.target.closest('.chip'); if (!chip) return;
      var cat = chip.getAttribute('data-filter');
      filters.querySelectorAll('.chip').forEach(function (c) { c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'); });
      document.querySelectorAll('[data-cat]').forEach(function (card) {
        card.hidden = cat !== 'all' && card.getAttribute('data-cat').split(' ').indexOf(cat) === -1;
      });
    });
  }

  /* contact form (mock submit) */
  var form = document.querySelector('.form');
  if (form) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      form.closest('.panel').classList.add('sent');
      window.scrollTo({ top: form.closest('.panel').getBoundingClientRect().top + window.scrollY - 100, behavior: 'smooth' });
    });
    var file = form.querySelector('input[type=file]');
    if (file) file.addEventListener('change', function () {
      var label = form.querySelector('.upload b');
      if (file.files.length) label.textContent = file.files[0].name;
    });
  }

  /* footer year */
  document.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = new Date().getFullYear(); });
})();
