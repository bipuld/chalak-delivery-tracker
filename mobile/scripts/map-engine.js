// The live map, shared by the app (inside a page of its own) and the customer's tracking page.
// Needs maplibregl and VEHICLES. `apply` takes the whole state and works out what changed.
function chalakMap(el, opt) {
  // The country of the company: west, south, east, north.
  var home = function () { var b = (state && state.home) || [-125, -45, 150, 62]; return [[b[0], b[1]], [b[2], b[3]]]; };
  var map, styled = false, plain = false, shown = {}, state = null, fitted = null, viewed = null, look = null, deep = false, buttons = {}, touched = 0;
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var raster = function () {
    return { version: 8, sources: { osm: { type: 'raster', tiles: [opt.tiles], tileSize: 256, maxzoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] };
  };
  var make = function (tag, name, parent) { var d = document.createElement(tag); d.className = name; if (parent) parent.appendChild(d); return d; };

  function start(s) {
    look = s.dark ? 'dark' : 'light';
    map = new maplibregl.Map({ container: el, style: opt[look], bounds: home(), fitBoundsOptions: { padding: 10 }, maxPitch: 70, attributionControl: false, fadeDuration: 120 });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    map.on('style.load', dress);
    map.on('error', function (e) { if (!styled && !plain && !(e && e.sourceId)) fallback(); });
    setTimeout(function () { if (!styled) fallback(); }, 9000);
    map.on('click', function (e) { opt.send({ type: 'press', lat: e.lngLat.lat, lng: e.lngLat.lng }); });
    ['dragstart', 'zoomstart'].forEach(function (n) { map.on(n, function (e) { if (e.originalEvent) touched = Date.now(); }); });
    map.on('rotate', function () { Object.keys(shown).forEach(function (id) { turn(shown[id]); }); });
    if (s.controls) controls();
  }
  // The vector map cannot be reached: plain pictures of the map are better than none.
  function fallback() { plain = true; el.classList.add('plain'); map.setStyle(raster()); }

  // Names in Latin letters, because this kind of map cannot join Devanagari letters correctly yet.
  function dress() {
    styled = true;
    var st = map.getStyle(), solid = false, source = null;
    st.layers.forEach(function (l) {
      if (l.type === 'fill-extrusion') solid = true;
      if (l['source-layer'] === 'building') source = l.source;
      var field = l.layout && l.layout['text-field'];
      if (field && JSON.stringify(field).indexOf('name') >= 0) map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], '']);
    });
    if (look === 'dark' && !plain) st.layers.forEach(brighter);
    if (!solid && source) map.addLayer({ id: 'c-buildings', type: 'fill-extrusion', source: source, 'source-layer': 'building', minzoom: 14.5, paint: { 'fill-extrusion-color': look === 'dark' ? '#2B3138' : '#DAD7D2', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.85 } });
    line();
    if (deep) relief(true);
  }
  // The night map as it comes is hard to read on a phone in a car: clearer roads, water and names.
  function brighter(l) {
    var set = function (name, value) { try { map.setPaintProperty(l.id, name, value); } catch (e) { /* this layer has no such colour */ } };
    var part = l['source-layer'] || '';
    if (l.type === 'background') set('background-color', '#171B1F');
    if (l.type === 'fill' && part === 'water') set('fill-color', '#1D3F63');
    if (l.type === 'line' && part === 'waterway') set('line-color', '#28527E');
    if (l.type === 'fill' && (part === 'landcover' || part === 'park')) set('fill-color', '#1B2A22');
    if (l.type === 'fill' && part === 'building') set('fill-color', '#22282D');
    if (l.type === 'line' && part === 'transportation' && !/casing/.test(l.id)) set('line-color', ['match', ['get', 'class'], ['motorway', 'trunk'], '#B98A4A', ['primary', 'secondary'], '#8C7A5E', ['tertiary'], '#6C747C', '#4A525A']);
    if (l.type === 'line' && part === 'boundary') set('line-color', '#7D8791');
    if (l.type === 'symbol') { set('text-color', '#D5DCE2'); set('text-halo-color', '#14171A'); set('text-halo-width', 1.4); }
  }
  function line() {
    var on = state && state.path && state.path.length > 1;
    var data = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: on ? state.path.map(function (p) { return [p[1], p[0]]; }) : [] } };
    if (map.getSource('c-path')) return map.getSource('c-path').setData(data);
    if (!on) return;
    map.addSource('c-path', { type: 'geojson', data: data });
    var round = { 'line-cap': 'round', 'line-join': 'round' };
    map.addLayer({ id: 'c-under', type: 'line', source: 'c-path', layout: round, paint: { 'line-color': '#FFFFFF', 'line-width': 10, 'line-opacity': 0.95 } });
    map.addLayer({ id: 'c-path', type: 'line', source: 'c-path', layout: round, paint: { 'line-color': '#FF6A1F', 'line-width': 5.5 } });
  }
  // Hills from open height data, only when asked for, because it costs mobile data.
  function relief(on) {
    try {
      if (on && !map.getSource('c-hills')) map.addSource('c-hills', { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 13, tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank">Tilezen</a>' });
      map.setTerrain(on ? { source: 'c-hills', exaggeration: 1.2 } : null);
    } catch (e) { /* a flat map is fine */ }
  }

  function controls() {
    var box = make('div', 'c-tools', el);
    [['in', '<path d="M12 5v14M5 12h14"/>', function () { map.zoomIn(); }],
     ['out', '<path d="M5 12h14"/>', function () { map.zoomOut(); }],
     ['fit', '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', function () { fit(true); }],
     ['here', '<path d="M3 11 21 3l-8 18-2-8z"/>', function () { opt.send({ type: 'locate' }); }],
     ['nepal', '<path d="M2 19 9 6l4 7 2-3 7 9z"/>', function () { map.fitBounds(home(), { padding: 10, pitch: 0, bearing: 0 }); }],
     ['deep', '<path d="m12 3 8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12 4 7.500"/>', function () {
       deep = !deep; buttons.deep.setAttribute('aria-pressed', deep); relief(deep);
       map.easeTo({ pitch: deep ? 60 : 0, bearing: deep ? 20 : 0, duration: reduced ? 0 : 800 });
     }],
    ].forEach(function (b) {
      var d = buttons[b[0]] = make('button', '', box);
      d.type = 'button'; if (b[0] === 'here' && !opt.here) d.style.display = 'none'; d.innerHTML = '<svg viewBox="0 0 24 24">' + b[1] + '</svg>'; d.onclick = function (e) { e.stopPropagation(); b[2](); };
    });
  }

  function sign(m) {
    var d = make('div', 'c-m c-' + m.look + (m.selected ? ' on' : '') + (m.stale ? ' stale' : '') + (m.moving ? ' moving' : ''));
    if (m.look === 'driver') {
      make('i', 'c-wave', d);
      make('i', 'c-arrow', d);
      make('b', '', d).style.backgroundImage = 'url(' + (PICTURES[m.kind] || PICTURES.van) + ')';
      if (m.photo) { var p = make('img', '', d); p.src = m.photo; p.alt = ''; p.onerror = function () { p.remove(); }; }
    } else make('b', '', d);
    if (m.label) make('span', '', d).textContent = m.label;
    return d;
  }
  // The picture taken from the right side, so the vehicle always faces along its road.
  function turn(k) {
    var a = k.el.querySelector('.c-arrow'), v = k.el.querySelector('.c-driver b');
    if (!v) return;
    var angle = ((k.way == null ? 60 : k.way - map.getBearing()) + 720) % 360;
    v.style.backgroundPositionX = -(Math.round(angle / 15) % 24) * 70 + 'px';
    a.style.display = k.way == null ? 'none' : '';
    a.style.transform = 'rotate(' + angle + 'deg)';
  }
  function put(m, k) {
    var wrap = make('div', 'c-hold');
    wrap.appendChild(sign(m));
    wrap.setAttribute('role', 'button'); wrap.setAttribute('aria-label', m.label || ''); wrap.tabIndex = 0;
    wrap.onclick = function (e) { e.stopPropagation(); opt.send({ type: 'marker', id: m.id }); };
    wrap.onkeydown = function (e) { if (e.key === 'Enter') wrap.onclick(e); };
    wrap.style.zIndex = m.look === 'driver' ? 3 : 1;
    k.el = wrap;
    k.at = new maplibregl.Marker({ element: wrap, anchor: 'center' }).setLngLat(k.here).addTo(map);
    turn(k);
  }
  var metres = function (a, b) { var x = (b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180) * 111320, y = (b[1] - a[1]) * 110540; return [Math.sqrt(x * x + y * y), (Math.atan2(x, y) * 180 / Math.PI + 360) % 360]; };
  // Glides to the new place instead of jumping there.
  function move(k, to) {
    var from = k.here, step = metres(from, to), now = performance.now();
    if (step[0] > 5) k.way = step[1];
    var gap = Math.min(4000, Math.max(600, now - (k.t || now)));
    k.t = now; cancelAnimationFrame(k.run);
    if (reduced || step[0] > 5000 || document.hidden) { k.here = to; k.at.setLngLat(to); return turn(k); }
    turn(k);
    (function go(t) {
      var p = Math.min(1, Math.max(0, (t - now) / gap));
      k.here = [from[0] + (to[0] - from[0]) * p, from[1] + (to[1] - from[1]) * p];
      k.at.setLngLat(k.here);
      if (p < 1) k.run = requestAnimationFrame(go);
    })(now);
  }
  function fit(smooth) {
    var pts = (state.path || []).map(function (p) { return [p[1], p[0]]; }).concat(state.markers.filter(function (m) { return m.look !== 'me' || state.markers.length === 1; }).map(function (m) { return [m.lng, m.lat]; }));
    var only = state.markers.filter(function (m) { return m.selected; });
    if (only.length) pts = only.map(function (m) { return [m.lng, m.lat]; });
    if (!pts.length) return map.fitBounds(home(), { padding: 10, animate: !!smooth });
    var b = new maplibregl.LngLatBounds(pts[0], pts[0]);
    pts.forEach(function (p) { b.extend(p); });
    var room = state.room || {}, pad = Math.min(56, (el.clientHeight - (room.top || 0) - (room.bottom || 0)) / 5);
    map.fitBounds(b, { padding: { top: pad + (room.top || 0), bottom: pad + (room.bottom || 0), left: pad + (room.left || 0), right: state.controls ? 74 : pad }, maxZoom: 15.5, animate: !!smooth && !reduced });
  }

  // Inside the part of the map that no panel covers.
  function inside(m) {
    var p = map.project([m.lng, m.lat]), room = state.room || {};
    return p.x > (room.left || 0) && p.x < el.clientWidth && p.y > (room.top || 0) && p.y < el.clientHeight - (room.bottom || 0);
  }

  return function apply(s) {
    var first = !map;
    state = s;
    if (first) try { start(s); } catch (e) { el.textContent = (s.text && s.text.none) || ''; el.classList.add('none'); return; }
    document.body.classList.toggle('dark', !!s.dark);
    el.style.setProperty('--top', ((s.room && s.room.top) || 0) + 'px'); el.style.setProperty('--bottom', ((s.room && s.room.bottom) || 0) + 'px');
    var want = s.dark ? 'dark' : 'light';
    if (want !== look) { look = want; if (!plain) map.setStyle(opt[look], { diff: false }); }
    Object.keys(buttons).forEach(function (id) { var t = s.text && s.text[id]; if (t) { buttons[id].title = t; buttons[id].setAttribute('aria-label', t); } });
    var keep = {};
    s.markers.forEach(function (m) {
      keep[m.id] = 1;
      var sig = [m.look, m.kind, m.selected, m.label, m.stale, m.moving, m.photo].join('|'), k = shown[m.id], to = [m.lng, m.lat];
      if (!k) { k = shown[m.id] = { here: to, sig: sig, to: to, way: m.way }; put(m, k); return; }
      if (k.sig !== sig) { k.sig = sig; k.el.replaceChildren(sign(m)); k.el.setAttribute('aria-label', m.label || ''); turn(k); }
      if (k.to[0] !== to[0] || k.to[1] !== to[1]) { k.to = to; move(k, to); }
    });
    // A vehicle that leaves the picture is brought back, unless someone is just looking around.
    if (s.follow && !first && Date.now() - touched > 20000 && s.markers.some(function (m) { return m.look === 'driver' && !inside(m); })) fit(true);
    Object.keys(shown).forEach(function (id) { if (!keep[id]) { cancelAnimationFrame(shown[id].run); shown[id].at.remove(); delete shown[id]; } });
    if (styled) line();
    if (fitted !== s.fitKey && !(s.view && viewed !== s.view.key)) { fit(fitted !== null); fitted = s.fitKey; }
    if (s.view && viewed !== s.view.key) { viewed = s.view.key; fitted = s.fitKey; map.flyTo({ center: [s.view.lng, s.view.lat], zoom: s.view.zoom, duration: reduced ? 0 : 1400 }); }
  };
}
