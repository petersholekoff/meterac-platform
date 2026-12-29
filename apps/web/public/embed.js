// MeterAC вградим widget.
// 1) Самостоятелна страница /embed.html?station=N25&metric=t&lang=bg&theme=dark (за iframe).
// 2) Скрипт за сайта на потребителя:
//    <div data-meterac-station="N25" data-metric="t" data-lang="bg" data-theme="dark"></div>
//    <script src="https://<host>/embed.js" async></script>
(function () {
  var scriptSrc = document.currentScript ? document.currentScript.src : location.origin + '/embed.js';

  // ---------------------------------------------------------------- loader режим
  var root = document.getElementById('meterac-embed');
  if (!root) {
    var origin = new URL(scriptSrc, location.href).origin;
    var nodes = document.querySelectorAll('[data-meterac-station]');
    nodes.forEach(function (el) {
      var p = new URLSearchParams();
      ['station', 'metric', 'lang', 'theme'].forEach(function (k) {
        var v = el.getAttribute('data-' + k);
        if (v) p.set(k, v);
      });
      var iframe = document.createElement('iframe');
      iframe.src = origin + '/embed.html?' + p.toString();
      iframe.width = el.getAttribute('data-width') || '320';
      iframe.height = el.getAttribute('data-height') || '180';
      iframe.loading = 'lazy';
      iframe.style.border = '0';
      iframe.style.borderRadius = '16px';
      iframe.style.maxWidth = '100%';
      iframe.title = 'MeterAC';
      el.appendChild(iframe);
    });
    return;
  }

  // ---------------------------------------------------------------- embed режим
  var params = new URLSearchParams(location.search);
  var station = /^N\d+$/.test(params.get('station') || '') ? params.get('station') : 'N25';
  var METRICS = {
    t: { label: { bg: 'Температура', en: 'Temperature' }, unit: '°C', decimals: 1, color: '#FF8A65' },
    dew: { label: { bg: 'Точка на оросяване', en: 'Dew point' }, unit: '°C', decimals: 1, color: '#FACC15' },
    p: { label: { bg: 'Налягане', en: 'Pressure' }, unit: 'hPa', decimals: 1, color: '#C084FC' },
    rh: { label: { bg: 'Влажност', en: 'Humidity' }, unit: '%', decimals: 0, color: '#38BDF8' },
    pm25: { label: { bg: 'PM2.5', en: 'PM2.5' }, unit: 'µg/m³', decimals: 0, color: '#34D399' },
    cpm: { label: { bg: 'Радиация', en: 'Radiation' }, unit: 'CPM', decimals: 0, color: '#A3E635' }
  };
  var metric = METRICS[params.get('metric')] ? params.get('metric') : 't';
  var lang = params.get('lang') === 'en' ? 'en' : 'bg';
  var theme = params.get('theme') === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.lang = lang;

  var def = METRICS[metric];
  var T = {
    bg: {
      noData: 'Няма данни',
      updated: 'Обновено ',
      t: 'T',
      rh: 'Влажност',
      pm25: 'PM2.5',
      p: 'Налягане'
    },
    en: {
      noData: 'No data',
      updated: 'Updated ',
      t: 'T',
      rh: 'RH',
      pm25: 'PM2.5',
      p: 'Pressure'
    }
  }[lang];

  var $ = function (id) {
    return document.getElementById(id);
  };
  var valueEl = $('me-value');
  var labelEl = $('me-label');
  var nameEl = $('me-name');
  var dotEl = $('me-dot');
  var secEl = $('me-secondary');
  var updEl = $('me-updated');
  var linkEl = $('me-link');
  var sparkPath = $('me-spark-path');

  var fmt = function (v, decimals) {
    return v == null || !isFinite(v) ? '—' : Number(v).toFixed(decimals);
  };
  var metricVal = function (n) {
    switch (metric) {
      case 'p':
        return n.p_sea;
      case 'dew':
        return n.dew;
      case 'rh':
        return n.rh;
      case 'pm25':
        return n.pm25;
      case 'cpm':
        return n.cpm;
      default:
        return n.t;
    }
  };

  var renderSpark = function (points) {
    if (!points || points.length < 2) {
      sparkPath.setAttribute('d', '');
      return;
    }
    var min = Infinity;
    var max = -Infinity;
    for (var i = 0; i < points.length; i++) {
      var v = points[i][1];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    var span = max - min || 1;
    var W = 160;
    var H = 54;
    var pad = 4;
    var d = '';
    for (var j = 0; j < points.length; j++) {
      var x = pad + (j / (points.length - 1)) * (W - pad * 2);
      var y = H - pad - ((points[j][1] - min) / span) * (H - pad * 2);
      d += (j === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    sparkPath.setAttribute('d', d);
  };

  var chip = function (label, text) {
    var s = document.createElement('span');
    s.className = 'me-chip';
    var b = document.createElement('b');
    b.textContent = label + ' ';
    s.appendChild(b);
    s.appendChild(document.createTextNode(text));
    return s;
  };

  var refresh = function () {
    var now = Date.now();
    fetch('/api/nodes/' + encodeURIComponent(station), { signal: AbortSignal.timeout(15000) })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (n) {
        nameEl.textContent = n.name + ' · ' + n.id;
        dotEl.className = 'me-dot' + (n.active === 1 ? ' on' : '');
        var v = metricVal(n);
        valueEl.style.color = def.color;
        valueEl.innerHTML = '';
        valueEl.appendChild(document.createTextNode(fmt(v, def.decimals)));
        var unit = document.createElement('small');
        unit.textContent = ' ' + def.unit;
        valueEl.appendChild(unit);
        labelEl.textContent = def.label[lang] + (n.altitude != null ? ' · ' + Math.round(n.altitude) + ' m' : '');
        secEl.innerHTML = '';
        secEl.appendChild(chip(T.t, fmt(n.t, 1) + ' °C'));
        secEl.appendChild(chip(T.rh, fmt(n.rh, 0) + ' %'));
        secEl.appendChild(chip(T.pm25, fmt(n.pm25, 0) + ' µg/m³'));
        secEl.appendChild(chip(T.p, fmt(n.p_sea, 1) + ' hPa'));
        updEl.textContent = n.last_ts
          ? T.updated +
            new Date(n.last_ts).toLocaleString(lang === 'bg' ? 'bg-BG' : 'en-GB', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit'
            })
          : '';
        linkEl.href = '/#/node/' + encodeURIComponent(station);
      })
      .catch(function () {
        nameEl.textContent = station;
        valueEl.textContent = '—';
        labelEl.textContent = T.noData;
        secEl.innerHTML = '';
        updEl.textContent = '';
      });

    // Мини графика за последните 24 часа (при липса на raw — дневни за 7 дни).
    var loadSeries = function (res, from) {
      return fetch(
        '/api/nodes/' +
          encodeURIComponent(station) +
          '/series?metric=' +
          metric +
          '&res=' +
          res +
          '&from=' +
          from +
          '&to=' +
          now,
        { signal: AbortSignal.timeout(20000) }
      )
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (d) {
          return d.points || [];
        });
    };
    loadSeries('raw', now - 24 * 3600 * 1000)
      .then(function (pts) {
        if (pts.length >= 2) {
          renderSpark(pts);
          return;
        }
        return loadSeries('daily', now - 7 * 24 * 3600 * 1000).then(renderSpark);
      })
      .catch(function () {
        renderSpark([]);
      });
  };

  refresh();
  setInterval(refresh, 5 * 60 * 1000);
})();
