// Maple & Crumb: the phone menu (☰), the Our Menu sections button, and the Details buttons on menu cards.
(function () {
  var burger = document.querySelector('.burger');
  var main = document.getElementById('mainnav');

  function setMenu(open) {
    document.body.classList.toggle('nav-open', open);
    if (burger) burger.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function closeSections() {
    var open = document.querySelectorAll('.has-menu.open');
    for (var i = 0; i < open.length; i++) {
      open[i].classList.remove('open');
      var b = open[i].querySelector('.sub');
      if (b) b.setAttribute('aria-expanded', 'false');
    }
  }

  if (burger) burger.addEventListener('click', function () {
    setMenu(!document.body.classList.contains('nav-open'));
  });

  // Choosing a link closes the menu
  if (main) main.addEventListener('click', function (e) {
    if (e.target.closest('a')) { setMenu(false); closeSections(); }
  });

  // Escape closes the menu and the sections dropdown
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { setMenu(false); closeSections(); }
  });

  // The ▾ button opens Breads, Pastries and Cakes with a tap or a click, not only on hover
  var subs = document.querySelectorAll('.has-menu .sub');
  for (var i = 0; i < subs.length; i++) subs[i].addEventListener('click', function () {
    var wrap = this.closest('.has-menu');
    var open = !wrap.classList.contains('open');
    wrap.classList.toggle('open', open);
    this.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.has-menu')) closeSections();
  });

  // Menu cards: Details shows Description, Size and Baked on
  var details = document.querySelectorAll('tr[data-item] .details');
  for (var j = 0; j < details.length; j++) details[j].addEventListener('click', function () {
    var row = this.closest('tr[data-item]');
    var open = !row.classList.contains('open');
    row.classList.toggle('open', open);
    this.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.textContent = open ? 'Hide details' : 'Details';
  });
})();
