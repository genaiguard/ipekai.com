/* /services/: reveal on scroll, and the contact form.
   The form posts to the Firebase callable function `submitContact`
   (functions/index.js). If that fails, it opens an email to
   info@ipekai.com with the message filled in, so no request is lost. */
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- reveal ---------- */
  var items = [].slice.call(document.querySelectorAll('.reveal'));
  if (!reduce && 'IntersectionObserver' in window && items.length) {
    document.documentElement.classList.add('js-reveal');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var el = e.target;
        var row = [].slice.call(el.parentNode.children).filter(function (c) { return c.classList.contains('reveal'); });
        el.style.transitionDelay = Math.min(row.indexOf(el), 5) * 70 + 'ms';
        el.classList.add('is-in');
        io.unobserve(el);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  }

  /* ---------- contact form ---------- */
  var form = document.getElementById('contact-form');
  if (!form) return;
  var msg = form.querySelector('.form-msg');
  var button = form.querySelector('button[type="submit"]');
  var startedAt = 0;
  var ENDPOINT = 'https://us-central1-ipekai.cloudfunctions.net/submitContact';

  form.addEventListener('focusin', function () { if (!startedAt) startedAt = Date.now(); });

  function invalid(field) {
    [form.name, form.email, form.message].forEach(function (f) { f.removeAttribute('aria-invalid'); });
    if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
  }

  function say(text, kind, html) {
    msg.className = 'form-msg' + (kind ? ' ' + kind : '');
    if (html) msg.innerHTML = html; else msg.textContent = text;
  }

  function mailtoFallback(d) {
    var body = 'Name: ' + d.name + '\nCompany: ' + (d.company || '-') + '\n\n' + d.message;
    var href = 'mailto:info@ipekai.com?subject=' + encodeURIComponent('AI services: ' + d.name + (d.company ? ' · ' + d.company : '')) +
      '&body=' + encodeURIComponent(body);
    say('', 'err', 'The form could not send just now. <a href="' + href.replace(/"/g, '&quot;') +
      '">Send it as an email instead</a>, with your message filled in, to info@ipekai.com.');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      company: form.company.value.trim(),
      message: form.message.value.trim(),
      honeypot: form.website.value,
      fillTimeMs: startedAt ? Date.now() - startedAt : 0,
      origin: location.origin
    };
    if (d.name.length < 2) { say('Please enter your name.', 'err'); invalid(form.name); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) { say('Please enter a valid email address.', 'err'); invalid(form.email); return; }
    if (d.message.length < 10) { say('Please add a few words about the workflow.', 'err'); invalid(form.message); return; }

    invalid(null);
    button.disabled = true;
    say('Sending…');
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: d })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; });
    }).then(function (res) {
      if (res.body && res.body.result && res.body.result.ok) {
        form.reset();
        say('Thanks, ' + d.name.split(' ')[0] + '. We have your note and will reply within one business day.', 'ok');
        if (window.gtag) window.gtag('event', 'generate_lead', { form: 'services' });
        return;
      }
      var err = res.body && res.body.error;
      if (err && err.status === 'INVALID_ARGUMENT' && err.message) { say(err.message, 'err'); return; }
      mailtoFallback(d);
    }).catch(function () {
      mailtoFallback(d);
    }).then(function () {
      button.disabled = false;
    });
  });
})();
