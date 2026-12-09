/* Booking page (book.html): the form talks to the booking-system API with fetch.
   The API address and the shop's id come from data-api and data-shop on the form, which the
   build fills from data/site.json. Without JavaScript, or when the API cannot be reached,
   the page shows the phone number instead of the form.
   Every text from the API is written with textContent, never as HTML. */
(function () {
  'use strict';

  var form = document.querySelector('[data-booking]');
  if (!form || !window.fetch || !window.Intl || !window.Promise) return;

  var ZONE = 'Europe/Athens';   // the API works in the shop's local time
  var DAYS_AHEAD = 14;
  var base = form.getAttribute('data-api') + '/api/businesses/' +
    encodeURIComponent(form.getAttribute('data-shop'));

  var fallback = document.querySelector('[data-booking-fallback]');
  var servicesBox = form.querySelector('[data-services]');
  var daysBox = form.querySelector('[data-days]');
  var timesBox = form.querySelector('[data-times]');
  var statusLine = form.querySelector('[data-status]');
  var errorLine = form.querySelector('[data-error]');
  var submitBtn = form.querySelector('[data-submit]');
  var done = document.querySelector('[data-done]');
  var doneText = document.querySelector('[data-done-text]');

  var services = [];          // [{ id, name, durationMinutes, priceCents }]
  var slotsByService = {};    // service id -> { "2026-03-02": ["10:00", ...] }
  var latestRequest = 0;      // answers to older requests are ignored

  /* ---------- Dates in the shop's time zone ---------- */
  function todayKey() {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    var get = function (type) { return parts.filter(function (p) { return p.type === type; })[0].value; };
    return get('year') + '-' + get('month') + '-' + get('day');
  }

  function addDays(key, n) {
    var d = new Date(key + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  // Formats a day key ("2026-03-02") in Greek. Noon UTC keeps the date the same in any zone.
  function dayText(key, options) {
    var opts = { timeZone: 'UTC' };
    Object.keys(options).forEach(function (k) { opts[k] = options[k]; });
    return new Intl.DateTimeFormat('el-GR', opts).format(new Date(key + 'T12:00:00Z')).replace('.', '');
  }

  function longDay(key) {
    return dayText(key, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  var euros = new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR' });

  /* ---------- Talking to the API ---------- */
  // A sleeping free-tier server can take long to wake up; a request that hangs must still end,
  // so the visitor gets the phone number instead of a page that waits forever.
  var TIMEOUT_MS = 15000;
  function send(url, options) {
    var opts = options || {};
    if (window.AbortController) {
      var controller = new AbortController();
      setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
      opts.signal = controller.signal;
    }
    return fetch(url, opts);
  }

  function getJson(path) {
    return send(base + path, { headers: { Accept: 'application/json' } }).then(function (res) {
      if (!res.ok) throw new Error('booking API answered ' + res.status);
      return res.json();
    });
  }

  /* ---------- Building the choices (radio buttons that look like pills) ---------- */
  function choice(name, value, lines, disabled) {
    var label = document.createElement('label');
    label.className = 'choice';
    var input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.disabled = disabled;
    label.appendChild(input);
    var face = document.createElement('span');
    face.className = 'choice__face';
    lines.forEach(function (line) {
      var span = document.createElement('span');
      span.className = line[0];
      span.textContent = line[1];
      face.appendChild(span);
    });
    label.appendChild(face);
    return label;
  }

  function checked(name) {
    return form.querySelector('input[name="' + name + '"]:checked');
  }

  function selectedService() {
    var input = checked('service');
    if (!input) return null;
    return services.filter(function (s) { return String(s.id) === input.value; })[0] || null;
  }

  function setStatus(text) { statusLine.textContent = text; }
  function setError(text) { errorLine.textContent = text; }

  // The API is down or answers nonsense: hide the form and show the phone number instead.
  function showFallback() {
    form.hidden = true;
    fallback.hidden = false;
    fallback.textContent = '';
    fallback.appendChild(document.createTextNode(
      'Η online κράτηση δεν είναι διαθέσιμη αυτή τη στιγμή. Πάρε μας τηλέφωνο στο '));
    var phone = document.querySelector('[data-done] a[href^="tel:"]');
    if (phone) fallback.appendChild(phone.cloneNode(true));
    fallback.appendChild(document.createTextNode('.'));
  }

  /* ---------- Services ---------- */
  function renderServices() {
    servicesBox.replaceChildren();
    services.forEach(function (s) {
      servicesBox.appendChild(choice('service', String(s.id), [
        ['choice__main', s.name],
        ['choice__sub', s.durationMinutes + '′ · ' + euros.format(s.priceCents / 100)]
      ], false));
    });
  }

  function loadServices() {
    return getJson('/services').then(function (list) {
      services = list;
      if (services.length === 0) throw new Error('no services');
      renderServices();
      setStatus('Διάλεξε υπηρεσία για να δεις τις ελεύθερες ώρες.');
    });
  }

  /* ---------- Days and times ---------- */
  function loadSlots(service, force) {
    if (!force && slotsByService[service.id]) {
      renderDays(slotsByService[service.id]);
      return Promise.resolve();
    }
    var id = ++latestRequest;
    daysBox.replaceChildren();
    timesBox.replaceChildren();
    setStatus('Έλεγχος διαθεσιμότητας...');
    form.setAttribute('aria-busy', 'true');
    var today = todayKey();
    var requests = [];
    for (var i = 0; i < DAYS_AHEAD; i++) {
      requests.push(getJson('/services/' + encodeURIComponent(service.id) + '/slots?date=' + addDays(today, i)));
    }
    // One request per day, all at the same time.
    return Promise.all(requests).then(function (answers) {
      if (id !== latestRequest) return;
      var byDay = {};
      answers.forEach(function (answer) {
        // Times are local to the shop, e.g. "10:30:00"; the form only shows hours and minutes.
        byDay[answer.date] = answer.startTimes.map(function (t) { return t.slice(0, 5); });
      });
      slotsByService[service.id] = byDay;
      renderDays(byDay);
    }).catch(function () {
      if (id !== latestRequest) return;
      setStatus('Δεν ήταν δυνατός ο έλεγχος διαθεσιμότητας. Δοκίμασε ξανά ή πάρε μας τηλέφωνο.');
    }).then(function () {
      if (id === latestRequest) form.removeAttribute('aria-busy');
    });
  }

  function renderDays(byDay) {
    daysBox.replaceChildren();
    timesBox.replaceChildren();
    var today = todayKey();
    var first = null;
    for (var i = 0; i < DAYS_AHEAD; i++) {
      var key = addDays(today, i);
      var free = (byDay[key] || []).length > 0;
      var el = choice('day', key, [
        ['choice__sub', i === 0 ? 'Σήμερα' : dayText(key, { weekday: 'short' })],
        ['choice__main', dayText(key, { day: 'numeric' })],
        ['choice__sub', dayText(key, { month: 'short' })]
      ], !free);
      el.querySelector('input').setAttribute('aria-label', longDay(key) + (free ? '' : ', χωρίς ελεύθερες ώρες'));
      daysBox.appendChild(el);
      if (free && !first) first = el.querySelector('input');
    }
    if (first) {
      first.checked = true;
      renderTimes(first.value);
    } else {
      setStatus('Δεν υπάρχουν ελεύθερες ώρες τις επόμενες ' + DAYS_AHEAD + ' ημέρες. Πάρε μας τηλέφωνο.');
    }
  }

  function renderTimes(key) {
    timesBox.replaceChildren();
    var service = selectedService();
    var times = (service && slotsByService[service.id] && slotsByService[service.id][key]) || [];
    times.forEach(function (time) {
      timesBox.appendChild(choice('time', time, [['choice__main', time]], false));
    });
    setStatus(times.length
      ? times.length + ' ελεύθερες ώρες, ' + longDay(key) + '.'
      : 'Καμία ελεύθερη ώρα αυτή την ημέρα.');
  }

  form.addEventListener('change', function (event) {
    var target = event.target;
    if (target.name === 'service') {
      setError('');
      loadSlots(selectedService(), false);
    } else if (target.name === 'day') {
      renderTimes(target.value);
    }
  });

  /* ---------- Sending the booking ---------- */
  // The API wants an optional + and 10 to 15 digits. Greek numbers without a country code
  // (69... mobiles, 2... landlines) get +30 in front.
  function internationalPhone(raw) {
    var digits = raw.replace(/[\s().-]/g, '');
    if (digits.indexOf('00') === 0) digits = '+' + digits.slice(2);
    if (/^(69|2)\d{8}$/.test(digits)) digits = '+30' + digits;
    return digits;
  }

  function problemFor(fields) {
    if (!selectedService()) return 'Διάλεξε υπηρεσία.';
    if (!checked('day') || !checked('time')) return 'Διάλεξε ημέρα και ώρα.';
    if (fields.fullName === '') return 'Συμπλήρωσε το όνομά σου.';
    if (!/^\+?\d{10,15}$/.test(fields.phone)) return 'Το τηλέφωνο δεν φαίνεται σωστό.';
    if (fields.email === '' || !form.elements.email.checkValidity()) return 'Συμπλήρωσε σωστό email.';
    return '';
  }

  function showDone(service, day, time) {
    doneText.textContent = 'Σε περιμένουμε ' + longDay(day) + ' στις ' + time + ' για ' + service.name + '.';
    form.hidden = true;
    done.hidden = false;
    done.focus();
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var fields = {
      fullName: form.elements.fullName.value.trim(),
      phone: internationalPhone(form.elements.phone.value.trim()),
      email: form.elements.email.value.trim()
    };
    var problem = problemFor(fields);
    if (problem) {
      setError(problem);
      return;
    }
    var service = selectedService();
    var day = checked('day').value;
    var time = checked('time').value;

    submitBtn.disabled = true;
    setError('');
    setStatus('Κλείνουμε το ραντεβού σου...');
    send(base + '/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        serviceOfferingId: service.id,
        startsAt: day + 'T' + time + ':00',   // local shop time, no time zone
        fullName: fields.fullName,
        phone: fields.phone,
        email: fields.email
      })
    }).then(function (res) {
      setStatus('');
      if (res.ok) {
        delete slotsByService[service.id];
        showDone(service, day, time);
      } else if (res.status === 400) {
        setError('Έλεγξε το όνομα, το τηλέφωνο και το email σου.');
      } else if (res.status === 409 || res.status === 422 || res.status === 404) {
        // 409: someone took the time meanwhile. 422: the time has passed or no longer fits.
        // 404: the service was removed. Show fresh times.
        setError('Η ώρα αυτή δεν είναι πλέον διαθέσιμη. Διάλεξε άλλη ώρα.');
        return loadSlots(service, true);
      } else {
        // Server trouble or too many requests (429): reloading the times would only add load.
        setError('Κάτι πήγε στραβά στο σύστημα κρατήσεων. Δοκίμασε σε λίγο ή πάρε μας τηλέφωνο.');
      }
    }).catch(function () {
      // The booking may have been saved even though the answer never arrived.
      setError('Δεν ήταν δυνατή η σύνδεση. Αν δεν είσαι σίγουρος ότι το ραντεβού κλείστηκε, ' +
        'πάρε μας τηλέφωνο πριν δοκιμάσεις ξανά.');
    }).then(function () {
      submitBtn.disabled = false;
    });
  });

  /* ---------- Start ---------- */
  // JavaScript works, so the "needs JavaScript" text would be wrong while the services load.
  fallback.textContent = 'Φόρτωση κρατήσεων...';
  loadServices().then(function () {
    fallback.hidden = true;
    form.hidden = false;
  }).catch(showFallback);
})();
