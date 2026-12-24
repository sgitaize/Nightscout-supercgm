/*
 * pebble-cgm: picker for a plugin value on a watch face's settings page.
 * The face passes fields.catalogue() as #…&sources=<json>.
 *   var picker = PluginFields.create(element, sources, { lang: 'de', onChange: fn });
 *   picker.set('weather/location/temperature|1|'); picker.get(); picker.lang('en');
 * get() returns '' while nothing is chosen. Works without ES6 (old web views).
 */
var PluginFields = (function () {
  var TEXT = {
    en: { source: 'Plugin source', value: 'Value', nth: 'Entry (1 = first)', choose: 'Please choose …',
          none: 'No readable plugins found. Install one in the Pebble app (2.0+), then open these settings again.',
          gone: 'not installed',
          hint: 'Short values fit best; longer text is cut off. Lists (appointments, tasks, lights) have several entries.' },
    de: { source: 'Plugin-Quelle', value: 'Wert', nth: 'Eintrag (1 = erster)', choose: 'Bitte wählen …',
          none: 'Keine lesbaren Plugins gefunden. In der Pebble-App (ab 2.0) eins installieren, dann diese Einstellungen neu öffnen.',
          gone: 'nicht installiert',
          hint: 'Kurze Werte passen am besten, längerer Text wird abgeschnitten. Listen (Termine, Aufgaben, Lampen) haben mehrere Einträge.' }
  };
  function label(s) { return String(s).replace(/_/g, ' '); }
  function el(tag, cls, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }
  function option(select, value, text) {
    var o = el('option', '', select);
    o.value = value;
    o.textContent = text;
    return o;
  }
  function field(root, tag) {
    var box = el('div', 'field plugin-field', root), l = el('label', '', box), input = el(tag, '', box);
    l.appendChild(document.createTextNode(''));
    return { box: box, label: l, input: input };
  }
  function create(root, sources, opts) {
    var lang = opts.lang === 'de' ? 'de' : 'en', cur = null;
    root.innerHTML = '';
    root.style.marginTop = '12px';
    var none = el('p', 'hint', root), src = field(root, 'select'), prop = field(root, 'select'), nth = field(root, 'input');
    var hint = el('p', 'hint', root);
    nth.input.type = 'number'; nth.input.min = 1; nth.input.max = 50; nth.input.value = 1;

    function find(key) {
      for (var i = 0; i < sources.length; i++)
        for (var j = 0; j < sources[i][2].length; j++) {
          var s = sources[i][2][j];
          if (sources[i][0] + '|' + s[0] + '/' + s[1] === key) return s;
        }
      return null;
    }
    function fillProps(wanted) {
      var s = find(src.input.value), props = s ? s[2].slice() : [];
      if (wanted && props.indexOf(wanted) < 0) props.push(wanted);
      prop.input.innerHTML = '';
      props.forEach(function (p) { option(prop.input, p, label(p)); });
      if (wanted) prop.input.value = wanted;
      prop.box.style.display = nth.box.style.display = src.input.value ? '' : 'none';
    }
    function render() {
      var t = TEXT[lang], key = cur ? cur.plugin + '|' + cur.path : '';
      src.label.firstChild.nodeValue = t.source; prop.label.firstChild.nodeValue = t.value;
      nth.label.firstChild.nodeValue = t.nth; hint.textContent = t.hint; none.textContent = t.none;
      src.input.innerHTML = '';
      option(src.input, '', t.choose);
      sources.forEach(function (p) {
        var g = el('optgroup', '', src.input);
        g.label = p[1];
        p[2].forEach(function (s) { option(g, p[0] + '|' + s[0] + '/' + s[1], label(s[1]) + ' (' + s[0] + ')'); });
      });
      if (cur && !find(key)) option(src.input, key, cur.path + ' – ' + t.gone);
      src.input.value = key;
      fillProps(cur && cur.property);
      nth.input.value = cur ? cur.nth : 1;
      none.style.display = sources.length ? 'none' : '';
      src.box.style.display = hint.style.display = sources.length || cur ? '' : 'none';
    }
    function read() {
      var parts = src.input.value.split('|');
      cur = src.input.value && prop.input.value ?
        { plugin: parts[0], path: parts[1], property: prop.input.value, nth: Math.max(1, parseInt(nth.input.value, 10) || 1) } : null;
      if (opts.onChange) opts.onChange();
    }
    src.input.addEventListener('change', function () { fillProps(); read(); });
    prop.input.addEventListener('change', read);
    nth.input.addEventListener('change', read);
    render();
    return {
      get: function () { return cur ? cur.path + '/' + cur.property + '|' + cur.nth + '|' + cur.plugin : ''; },
      set: function (spec) {
        var m = /^([^\/|]+\/[^\/|]+)\/([^\/|]+)\|(\d*)\|(.*)$/.exec(spec || '');
        cur = m ? { path: m[1], property: m[2], nth: parseInt(m[3], 10) || 1, plugin: m[4] } : null;
        render();
      },
      lang: function (l) { lang = l === 'de' ? 'de' : 'en'; render(); }
    };
  }
  return { create: create };
})();
