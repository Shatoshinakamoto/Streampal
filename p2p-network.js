// Streampal viewer for the decentralized DBlockbuster network.
// Finds providers through the browser hub, lets the viewer pick one, and plays the file
// with range requests (play-while-downloading and seeking) through the service worker.
(function () {
  var DEFAULT_SEEDS = ['wss://gateway.dblockbuster.net:8443'];
  var SEEDS_KEY = 'streampal-gateways';
  var AUTOPICK_KEY = 'streampal-p2p-autopick';
  var hub = null;
  var hubKey = '';
  var current = { token: 0, key: null, results: [], session: null, streamId: null, port: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return typeof escapeHtml === 'function' ? escapeHtml(String(s)) : String(s).replace(/[&<>"']/g, ''); }
  function status(text) { var el = $('p2p-status-text'); if (el) el.textContent = text; }

  function getSeeds() {
    var saved = [];
    try { saved = JSON.parse(localStorage.getItem(SEEDS_KEY) || '[]'); } catch (e) {}
    return saved.concat(DEFAULT_SEEDS.filter(function (u) { return saved.indexOf(u) < 0; }));
  }
  function saveSeeds(list) { localStorage.setItem(SEEDS_KEY, JSON.stringify(list)); }
  function validGateway(url) {
    // An https page can only open wss:// sockets (ws:// to localhost is allowed).
    return /^wss:\/\/[^\s]+$/.test(url) || /^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/\S*)?$/.test(url);
  }

  function getHub(iceMode) {
    var key = getSeeds().join('|') + '|' + iceMode;
    if (!hub || hubKey !== key) {
      if (hub) hub.close();
      hub = new window.DBlockbusterHub({ seeds: getSeeds(), relayOnly: iceMode === 'turn', timeout: 8000 });
      hubKey = key;
      hub._connected = null;
    }
    return hub;
  }

  function ensureConnected(h) {
    if (!h._connected) {
      h._connected = h.connect().catch(function (err) { h._connected = null; throw err; });
    }
    return h._connected;
  }

  function contentKey(type, id, season, episode) {
    return type === 'tv' ? 'tv:' + id + ':' + season + ':' + episode : 'movie:' + id;
  }

  function ratingScore(peerId) {
    var ratings = {};
    try { ratings = JSON.parse(localStorage.getItem('streampal-provider-ratings') || '{}'); } catch (e) {}
    var r = ratings[peerId];
    return r ? (r.positive ? 1 : -1) : 0;
  }

  function sizeLabel(bytes) {
    if (!bytes) return '';
    return bytes > 1073741824 ? (bytes / 1073741824).toFixed(1) + ' GB' : Math.round(bytes / 1048576) + ' MB';
  }

  // ===== provider picker =====
  function ensurePicker() {
    var picker = $('p2p-picker');
    if (picker) return picker;
    picker = document.createElement('div');
    picker.id = 'p2p-picker';
    picker.className = 'p2p-picker hidden';
    var overlay = $('p2p-overlay');
    (overlay || $('p2p-player')).appendChild(picker);
    return picker;
  }

  function renderPicker() {
    var picker = ensurePicker();
    var autopick = localStorage.getItem(AUTOPICK_KEY) !== 'false';
    var rows = current.results.map(function (r, i) {
      var id = r.provider.peerId;
      var blocked = typeof isProviderBlocked === 'function' && isProviderBlocked(id);
      var name = (r.provider.meta && r.provider.meta.name) || id.substring(0, 8);
      var rate = ratingScore(id);
      return '<li class="p2p-pick' + (blocked ? ' blocked' : '') + '">' +
        '<span class="p2p-pick-name">' + esc(name) + '</span>' +
        '<span class="p2p-pick-meta">' + esc(sizeLabel(r.item.size)) + (r.item.format ? ' ' + esc(r.item.format) : '') +
        (rate > 0 ? ' · liked' : rate < 0 ? ' · disliked' : '') + (blocked ? ' · blocked' : '') + '</span>' +
        '<button class="p2p-action-btn" data-pick="' + i + '"' + (blocked ? ' disabled' : '') + '>Play</button></li>';
    }).join('');
    picker.innerHTML = '<div class="p2p-picker-head"><strong>' + current.results.length + ' provider' +
      (current.results.length === 1 ? '' : 's') + ' found</strong>' +
      '<label class="p2p-autopick"><input type="checkbox" id="p2p-autopick"' + (autopick ? ' checked' : '') + '> Pick the best automatically</label></div>' +
      '<ul class="p2p-pick-list">' + rows + '</ul>';
    picker.classList.remove('hidden');
    picker.querySelectorAll('[data-pick]').forEach(function (btn) {
      btn.onclick = function () { play(current.results[Number(btn.getAttribute('data-pick'))]); };
    });
    $('p2p-autopick').onchange = function (e) { localStorage.setItem(AUTOPICK_KEY, e.target.checked ? 'true' : 'false'); };
  }

  function hidePicker() { var p = $('p2p-picker'); if (p) p.classList.add('hidden'); }

  function addChangeButton() {
    var actions = $('p2p-provider-actions');
    if (!actions || $('p2p-change-btn')) return;
    var btn = document.createElement('button');
    btn.id = 'p2p-change-btn';
    btn.className = 'p2p-action-btn';
    btn.textContent = 'Change provider';
    btn.onclick = function () { closeSession(); renderPicker(); };
    actions.insertBefore(btn, actions.firstChild);
  }

  // ===== playback through the service worker =====
  function closeSession() {
    if (current.streamId && navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'dbb-stream-end', streamId: current.streamId });
    }
    if (current.port) { try { current.port.close(); } catch (e) {} }
    if (current.session) { try { current.session.close(); } catch (e) {} }
    current.session = null; current.streamId = null; current.port = null;
    var video = $('p2p-video');
    if (video) { video.removeAttribute('src'); video.load(); }
  }

  function swReady() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(false);
    if (navigator.serviceWorker.controller) return Promise.resolve(true);
    return Promise.race([
      navigator.serviceWorker.ready.then(function () {
        return navigator.serviceWorker.controller ? true : new Promise(function (res) {
          navigator.serviceWorker.addEventListener('controllerchange', function () { res(true); }, { once: true });
          setTimeout(function () { res(false); }, 2500);
        });
      }),
      new Promise(function (res) { setTimeout(function () { res(false); }, 3000); })
    ]);
  }

  async function play(entry) {
    var token = ++current.token;
    closeSession();
    hidePicker();
    var peerId = entry.provider.peerId;
    var overlay = $('p2p-overlay');
    if (overlay) overlay.classList.remove('connected');
    status('Connecting to provider...');
    var session;
    try {
      session = await hub.open(entry.provider);
    } catch (err) {
      if (token !== current.token) return;
      status('Could not reach that provider: ' + err.message);
      renderPicker();
      return;
    }
    if (token !== current.token) { session.close(); return; }
    current.session = session;
    p2pStream.providerId = peerId;
    p2pStream.pc = session.pc;
    p2pStream.dataChannel = session.channel;
    p2pStream.transferStart = Date.now();
    p2pStream.transferBytes = 0;
    session.pc.onconnectionstatechange = function () {
      if (token !== current.token) return;
      if (session.pc.connectionState === 'failed' || session.pc.connectionState === 'disconnected') {
        status('Connection lost, trying another provider...');
        if (typeof handleProviderFallback === 'function') handleProviderFallback();
      }
    };

    var video = $('p2p-video');
    var viaWorker = await swReady();
    try {
      if (viaWorker) {
        var head = await session.readRange(entry.item.key, 0, 0);
        var size = head.size;
        var streamId = 's' + Math.random().toString(36).slice(2);
        current.streamId = streamId;
        var channel = new MessageChannel();
        current.port = channel.port1;
        channel.port1.onmessage = function (event) { serveRange(session, entry.item.key, size, event.data, event.ports[0]); };
        navigator.serviceWorker.controller.postMessage({ type: 'dbb-stream-start', streamId: streamId, size: size }, [channel.port2]);
        video.src = './__dbb/' + streamId + '.mp4';
      } else {
        status('Downloading... (open Streampal again after it installs for instant playback)');
        var whole = await session.readRange(entry.item.key, undefined, undefined, function (got, total) {
          if (token === current.token && total) status('Downloading ' + Math.round(got / total * 100) + '%');
        });
        video.src = URL.createObjectURL(whole.blob);
      }
      if (token !== current.token) return;
      video.play().catch(function () {});
      status('Streaming');
      if (overlay) overlay.classList.add('connected');
      $('p2p-info') && $('p2p-info').classList.remove('hidden');
      $('p2p-provider-actions') && $('p2p-provider-actions').classList.remove('hidden');
      addChangeButton();
      var conn = $('p2p-connection-type');
      if (conn) conn.textContent = 'Peer to peer';
      if (typeof trackProvider === 'function') trackProvider(peerId);
      if (typeof startTransferStats === 'function') startTransferStats();
    } catch (err) {
      if (token !== current.token) return;
      status('Playback failed: ' + err.message);
      renderPicker();
    }
  }

  // Answers one range request from the service worker, streaming pieces back as they arrive.
  async function serveRange(session, key, size, req, port) {
    if (!port) return;
    var cancelled = false;
    port.onmessage = function (e) { if (e.data && e.data.cancel) cancelled = true; };
    try {
      await session.readRange(key, req.start, req.end, null, function (piece) {
        if (cancelled) return;
        p2pStream.transferBytes += piece.byteLength;
        if (typeof trackBandwidthUsage === 'function') trackBandwidthUsage(piece.byteLength);
        var copy = piece.slice(0);
        port.postMessage({ chunk: copy }, [copy]);
      });
      port.postMessage({ done: true });
    } catch (err) {
      port.postMessage({ error: err.message });
    }
  }

  // ===== entry points used by script.js =====
  async function start(id, type, season, episode, iceMode) {
    var token = ++current.token;
    closeSession();
    hidePicker();
    var overlay = $('p2p-overlay');
    if (overlay) overlay.classList.remove('connected');
    if (!window.DBlockbusterHub) { status('The P2P network library failed to load'); return; }
    status('Finding providers...');
    var h = getHub(iceMode || 'p2p');
    try {
      await ensureConnected(h);
    } catch (err) {
      if (token === current.token) status('Could not reach any gateway. Add one on the DBlockbuster page.');
      return;
    }
    if (token !== current.token) return;
    current.key = contentKey(type, id, season, episode);
    var results = [];
    try { results = await h.find(current.key); } catch (e) {}
    if (token !== current.token) return;
    current.results = results.filter(function (r) { return r.item.key === current.key; });
    if (!current.results.length) { status('No provider on the network has this title right now'); return; }
    current.results.sort(function (a, b) { return ratingScore(b.provider.peerId) - ratingScore(a.provider.peerId); });
    var usable = current.results.filter(function (r) { return !(typeof isProviderBlocked === 'function' && isProviderBlocked(r.provider.peerId)); });
    if (!usable.length) { status('Every provider with this title is blocked'); renderPicker(); return; }
    var autopick = localStorage.getItem(AUTOPICK_KEY) !== 'false';
    if (usable.length === 1 || autopick) play(usable[0]);
    else { status('Choose a provider'); renderPicker(); }
  }

  function stop() {
    current.token++;
    closeSession();
    hidePicker();
  }

  // ===== gateway list on the DBlockbuster page =====
  function renderGateways() {
    var list = $('db-gateway-list');
    if (!list) return;
    var saved = [];
    try { saved = JSON.parse(localStorage.getItem(SEEDS_KEY) || '[]'); } catch (e) {}
    var all = saved.concat(DEFAULT_SEEDS.filter(function (u) { return saved.indexOf(u) < 0; }));
    list.innerHTML = all.map(function (u) {
      var removable = saved.indexOf(u) >= 0;
      return '<li><span>' + esc(u) + '</span>' + (removable ? '<button class="p2p-action-btn" data-rm="' + esc(u) + '">Remove</button>' : '<em>built in</em>') + '</li>';
    }).join('');
    list.querySelectorAll('[data-rm]').forEach(function (b) {
      b.onclick = function () {
        saveSeeds(saved.filter(function (u) { return u !== b.getAttribute('data-rm'); }));
        renderGateways();
      };
    });
  }

  function bindGatewayForm() {
    var form = $('db-gateway-form');
    if (!form || form._bound) { renderGateways(); return; }
    form._bound = true;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('db-gateway-input');
      var url = input.value.trim();
      var msg = $('db-gateway-msg');
      if (!validGateway(url)) { msg.textContent = 'Use a wss:// address (ws:// only works for localhost).'; return; }
      var saved = [];
      try { saved = JSON.parse(localStorage.getItem(SEEDS_KEY) || '[]'); } catch (err) {}
      if (saved.indexOf(url) < 0) saved.push(url);
      saveSeeds(saved.slice(0, 20));
      input.value = '';
      msg.textContent = 'Added. It is used the next time you play from the network.';
      renderGateways();
    });
    renderGateways();
  }

  window.DBBNetwork = { start: start, stop: stop, bindGatewayForm: bindGatewayForm, contentKey: contentKey, validGateway: validGateway };
  document.addEventListener('DOMContentLoaded', bindGatewayForm);
})();
