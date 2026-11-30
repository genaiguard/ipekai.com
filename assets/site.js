/* Long-form pages: builds the table of contents beside the article from its
   h2 headings and marks the section being read. */
(function () {
  var page = document.querySelector('.page');
  var toc = document.querySelector('.toc');
  if (!page || !toc) return;

  var heads = [].slice.call(page.querySelectorAll('h2'));
  if (heads.length < 2) { toc.parentNode.removeChild(toc); return; }

  function slug(s) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  }

  heads.forEach(function (h, i) {
    if (!h.id) h.id = slug(h.textContent) || 'section-' + (i + 1);
    var li = document.createElement('li');
    var a = document.createElement('a');
    a.href = '#' + h.id;
    a.textContent = h.textContent.trim();
    li.appendChild(a);
    toc.appendChild(li);
  });

  var links = [].slice.call(toc.querySelectorAll('a'));
  var ticking = false;
  function mark() {
    ticking = false;
    var line = window.innerHeight * 0.3;
    var at = 0;
    for (var i = 0; i < heads.length; i++) {
      if (heads[i].getBoundingClientRect().top < line) at = i;
    }
    links.forEach(function (a, i) { a.classList.toggle('is-active', i === at); });
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; requestAnimationFrame(mark); }
  }, { passive: true });
  mark();
})();
