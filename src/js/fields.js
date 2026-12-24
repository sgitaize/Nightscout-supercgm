/**
 * pebble-cgm fields – any Pebble plugin value in a complication.
 *
 * A complication ("slot") holds a spec "category/item/property|instance|pluginUuid", e.g.
 * "calendar/event/name|1|" (instance is 1-based, empty uuid = the user's preferred plugin).
 * One subscription per source; the text is cut down to what the slot can show.
 *
 *   var fields = require('./fields')({
 *     name: 'myface',
 *     permissions: ['Location', 'Calendar'],   // names in the face's usesPermissions
 *     send: function (text) { … }              // one line per slot, see c/fields.h
 *   });
 *   fields.set([{ spec: 'weather/location/temperature|1|', max: 5, lcd: true }, null, …]);
 *   fields.catalogue();                        // for the settings page (web/plugin-fields.js)
 *
 * Slot options: max = characters; lcd = segment font (upper case, no accents or symbols);
 * latin = font with A-Z, umlauts and common punctuation only (other accents are dropped);
 * freeDot = the font draws '.' inside the previous character, so it needs no room.
 */
var TEXT_SHAPES = ['shortText', 'longText', 'numericValue', 'timestamp', 'boolean'];
var RETRY_MS = 5 * 60000;
var REFRESH_MS = 15 * 60000;     // the watch drops values not confirmed for an hour
var GRACE_MS = 30 * 60000;       // keep an expired value this long (phone app suspended)
var NO_LIMIT_MS = 60 * 60000;    // envelope without validUntilMs

function parseSpec(spec) {
  var parts = String(spec || '').split('|'), path = parts[0].split('/');
  if (path.length !== 3 || !path[0] || !path[1] || !path[2]) return null;
  return { category: path[0], item: path[1], property: path[2],
           instance: Math.max(1, parseInt(parts[1], 10) || 1), plugin: parts[2] || '' };
}

var LETTERS = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'AE', 'Ö': 'OE', 'Ü': 'UE', 'ß': 'ss' };
function clean(text, slot) {
  var lcd = slot.lcd;
  var s = String(text === undefined || text === null ? '' : text)
    .replace(/[−–—]/g, '-').replace(/[‘’]/g, "'").replace(/[\r\n\t  ]+/g, ' ');
  if (lcd) {
    s = s.replace(/[äöüÄÖÜß]/g, function (c) { return LETTERS[c]; });
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    s = s.replace(/(\d),(?=\d{3}(\D|$))/g, '$1').replace(/(\d),(\d)/g, '$1.$2')
      .toUpperCase().replace(/[^0-9A-Z .:%\/+-]/g, '');
  }
  if (slot.latin) {
    if (s.normalize) s = s.replace(/[^äöüÄÖÜß]/g, function (c) { return c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); });
    s = s.replace(/[^0-9A-Za-z %.:,+°\/'äöüÄÖÜß-]/g, '');
  }
  return s.replace(/ +/g, ' ').trim();
}

function size(text, slot) { return (slot.freeDot ? text.replace(/\./g, '') : text).length; }

function cut(text, slot) {
  while (text && size(text, slot) > slot.max) text = text.slice(0, -1);
  return text.trim();
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }

/** Number with as many digits as fit: 1234.56 -> "1234.6", "1235", "1K". */
function numberText(shape, slot) {
  var v = Number(shape.value);
  if (shape.value === null || shape.value === undefined || !isFinite(v)) return '';
  var tries = [];
  if (Math.round(v) !== v) tries.push(v.toFixed(2).replace(/0$/, ''), v.toFixed(1));
  tries.push(String(Math.round(v)));
  if (Math.abs(v) >= 1000) tries.push((v / 1000).toFixed(1) + 'K', Math.round(v / 1000) + 'K');
  if (Math.abs(v) >= 1000000) tries.push((v / 1000000).toFixed(1) + 'M', Math.round(v / 1000000) + 'M');
  if (shape.unit === '%') tries = tries.map(function (t) { return t + '%'; }).concat(tries);
  for (var i = 0; i < tries.length; i++) if (size(tries[i], slot) <= slot.max) return tries[i];
  return '';
}

function shapeText(name, shape, slot) {
  if (!shape) return '';
  if (name === 'numericValue') return numberText(shape, slot);
  if (name === 'timestamp') {
    var sec = Number(shape.value);
    if (!(sec > 0)) return '';
    var d = new Date(sec > 1e12 ? sec : sec * 1000);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  if (name === 'boolean') return shape.value === true ? 'ON' : shape.value === false ? 'OFF' : '';
  return clean(shape.text, slot);
}

/** The point of a series that is valid now, as a plain property. */
function seriesNow(series, nowSec) {
  var out = {}, step = Number(series.stepSec) || 3600;
  var i = series.start ? Math.floor((nowSec - series.start) / step) : 0;
  TEXT_SHAPES.forEach(function (name) {
    var s = series[name], v = s && s.values && i >= 0 ? s.values[i] : null;
    if (v === null || v === undefined) return;
    out[name] = name === 'shortText' || name === 'longText' ? { text: v } : { value: v, unit: s.unit };
  });
  return out;
}

/** Best text for a property: the first shape that fits, else the text cut off. */
function format(property, slot, nowSec) {
  if (!property) return '';
  if (property.series) property = seriesNow(property.series, nowSec);
  var order = slot.max >= 12 ? ['longText', 'shortText'] : ['shortText', 'longText'];
  order = order.concat(['timestamp', 'numericValue', 'boolean']);
  // A number says more than a text that has to be cut off
  for (var i = 0; i < order.length; i++) {
    var text = shapeText(order[i], property[order[i]], slot);
    if (text && size(text, slot) <= slot.max) return text;
  }
  return cut(shapeText('shortText', property.shortText, slot) || shapeText('longText', property.longText, slot), slot);
}

function shapesOf(list) {
  return (list || []).filter(function (s) { return TEXT_SHAPES.indexOf(String(s).replace('series.', '')) >= 0; });
}

module.exports = function (opts) {
  var LOG = '[' + (opts.name || 'fields') + '] ';
  var slots = [], sources = {}, timer = null, retry = null, sentAt = 0, lastText = null;

  function supported() { return typeof Pebble.subscribeToSource === 'function'; }
  function keyOf(f) { return f.category + '/' + f.item + '|' + f.plugin; }

  function slotText(slot) {
    if (!slot) return '';
    if (!supported()) return 'APP';                     // Pebble app < 2.0
    var src = sources[keyOf(slot.field)];
    if (!src) return '--';
    if (src.error === 'PERMISSION_DENIED') return cut('PERM', slot);
    var now = Date.now();
    if (!src.envelope || now > src.keepUntil) return '--';
    var inst = (src.envelope.instances || [])[slot.field.instance - 1];
    var p = inst && inst.properties && inst.properties[slot.field.property];
    return format(p, slot, Math.floor(now / 1000)) || '--';
  }

  function push(force) {
    var text = slots.map(slotText).join('\n');
    if (!force && text === lastText && Date.now() - sentAt < REFRESH_MS) return;
    lastText = text;
    sentAt = Date.now();
    opts.send(text);
  }

  function subscribe(key) {
    var src = sources[key];
    if (src.sub) { try { src.sub.unsubscribe(); } catch (e) {} src.sub = null; }
    var req = {
      category: src.category, item: src.item, properties: src.properties,
      onData: function (envelope) {
        if (sources[key] !== src) return;               // settings changed meanwhile
        src.error = null;
        src.envelope = envelope || {};
        src.keepUntil = envelope && envelope.validUntilMs ?
          Math.max(envelope.validUntilMs, Date.now()) + GRACE_MS : Date.now() + NO_LIMIT_MS;
        push();
      },
      onError: function (err) {
        if (sources[key] !== src) return;
        src.error = (err && err.code) || 'UNKNOWN';
        console.log(LOG + 'plugin source ' + key + ': ' + src.error);
        if (src.error === 'PLUGIN_UNAVAILABLE') { src.envelope = null; retryLater(); }
        push();
      }
    };
    if (src.plugin) req.plugin = src.plugin;
    try { src.sub = Pebble.subscribeToSource(req); }
    catch (e) { src.error = 'UNKNOWN'; console.log(LOG + 'subscribe failed ' + e); }
  }

  function retryLater() {
    if (retry) return;
    retry = setTimeout(function () {
      retry = null;
      Object.keys(sources).forEach(function (key) {
        if (sources[key].error === 'PLUGIN_UNAVAILABLE') subscribe(key);
      });
    }, RETRY_MS);
  }

  function stop() {
    Object.keys(sources).forEach(function (key) {
      if (sources[key].sub) { try { sources[key].sub.unsubscribe(); } catch (e) {} }
    });
    sources = {};
    if (timer) { clearInterval(timer); timer = null; }
    if (retry) { clearTimeout(retry); retry = null; }
  }

  return {
    /** One entry per slot, null = slot shows no plugin value. Replaces the previous set. */
    set: function (list) {
      stop();
      slots = (list || []).map(function (s) {
        var field = s && parseSpec(s.spec);
        return field ? { field: field, max: s.max || 5, lcd: !!s.lcd, latin: !!s.latin, freeDot: !!s.freeDot } : null;
      });
      lastText = null;
      var used = slots.filter(Boolean);
      if (!used.length) return;
      used.forEach(function (s) {
        var f = s.field, key = keyOf(f);
        var src = sources[key] || (sources[key] = { category: f.category, item: f.item, plugin: f.plugin, properties: [] });
        if (src.properties.indexOf(f.property) < 0) src.properties.push(f.property);
      });
      if (supported()) Object.keys(sources).forEach(subscribe);
      push(true);
      timer = setInterval(push, 60000);                 // series and expiry move with the clock
    },
    stop: stop,
    /** [[uuid, plugin name, [[category, item, [property…]]…]]…]: what this face can read and show. */
    catalogue: function () {
      var list = [];
      try { list = (Pebble.enumeratePlugins && Pebble.enumeratePlugins()) || []; } catch (e) {}
      var granted = opts.permissions || [];
      return list.map(function (plugin) {
        var out = [];
        (plugin.sources || []).forEach(function (s) {
          var missing = (s.callerPermissions || []).some(function (p) {
            return granted.indexOf(typeof p === 'string' ? p : p.name) < 0;
          });
          var props = Object.keys(s.properties || {}).filter(function (p) { return shapesOf(s.properties[p]).length; });
          if (missing || !props.length) return;
          (s.items || []).forEach(function (item) { out.push([s.category, item, props]); });
        });
        return [plugin.uuid, plugin.name, out];
      }).filter(function (p) { return p[2].length; });
    }
  };
};
module.exports.parseSpec = parseSpec;
module.exports.format = format;
