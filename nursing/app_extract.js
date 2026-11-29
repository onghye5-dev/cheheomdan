
(function () {
  'use strict';

  var FALLBACK_CDN = [
    'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js',
    'https://cdn.jsdelivr.net/npm/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js'
  ];

  var CAT_LABEL = {
    transit: '역·터미널·공항', shopping: '쇼핑·마트', highway: '휴게소',
    public: '공공·문화시설', medical: '병원·의료', education: '학교·교육',
    hotel: '숙박시설', office: '오피스·사업장', etc: '기타 시설'
  };
  var CAT_EMOJI = { transit: '🚇', shopping: '🛍️', highway: '🛣️', public: '🏛️', medical: '🏥',
    education: '🏫', hotel: '🏨', office: '🏢', etc: '🍼' };
  var ZONE_FULL = {
    '서울': '서울특별시', '부산': '부산광역시', '대구': '대구광역시', '인천': '인천광역시',
    '광주': '광주광역시', '대전': '대전광역시', '울산': '울산광역시', '세종': '세종특별자치시',
    '경기': '경기도', '강원': '강원특별자치도', '충북': '충청북도', '충남': '충청남도',
    '전북': '전북특별자치도', '전남': '전라남도', '경북': '경상북도', '경남': '경상남도',
    '제주': '제주특별자치도'
  };
  var ZONE_ORDER = ['서울','경기','인천','부산','대구','광주','대전','울산','세종','강원','충북','충남','전북','전남','경북','경남','제주'];

  var rooms = [];            // {id,name,zone,city,addr,loc,tel,kind,father,lat,lng,cat,_s}
  var zoneIndex = {};        // zone -> [cities]
  var map, clusterLayer, userMarker = null;
  var state = { q: '', zone: '', city: '', chip: 'all', radius: 0, nearby: false, sortDist: false };
  var userPos = null;        // {lat,lng}
  var selectedId = null;
  var listShown = 0;
  var currentList = [];
  var sheet = document.getElementById('sheet');
  var sheetBody = document.getElementById('sheetBody');
  var sheetTitle = document.getElementById('sheetTitle');
  var radiusBar = document.getElementById('radius');
  var backBtn = document.getElementById('backBtn');

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(t._tm); t._tm = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  /* ── 거리 ── */
  function haversine(a, b) {
    var R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function fmtDist(km) {
    if (km == null) return '';
    if (km < 1) return Math.max(10, Math.round(km * 1000 / 10) * 10) + 'm';
    if (km < 10) return km.toFixed(1) + 'km';
    return Math.round(km) + 'km';
  }

  /* ── 필터 ── */
  function matchesChip(r, chip) {
    if (chip === 'all') return true;
    if (chip === 'fam') return r.kind === '3';
    if (chip === 'mom') return r.kind === '4';
    if (chip === 'shop') return r.cat === 'shopping' || r.cat === 'highway';
    if (chip === 'transit') return r.cat === 'transit';
    if (chip === 'public') return r.cat === 'public';
    return true;
  }
  function searchTokens(q) { return q.trim().toLowerCase().split(/\s+/).filter(Boolean); }
  function matchesQuery(r, tokens) {
    if (!tokens.length) return true;
    for (var i = 0; i < tokens.length; i++) { if (r._s.indexOf(tokens[i]) === -1) return false; }
    return true;
  }
  function filtered() {
    var tokens = searchTokens(state.q);
    var out = [];
    for (var i = 0; i < rooms.length; i++) {
      var r = rooms[i];
      if (state.zone && r.zone !== state.zone) continue;
      if (state.city && r.city !== state.city) continue;
      if (!matchesChip(r, state.chip)) continue;
      if (!matchesQuery(r, tokens)) continue;
      out.push(r);
    }
    if (state.nearby && userPos) {
      for (var j = 0; j < out.length; j++) out[j]._d = haversine(userPos, out[j]);
      out.sort(function (a, b) { return a._d - b._d; });
      if (state.radius > 0) out = out.filter(function (r) { return r._d <= state.radius; });
    } else {
      for (var k = 0; k < out.length; k++) out[k]._d = null;
    }
    return out;
  }

  /* ── 지도 ── */
  function pinIcon(kind, sel) {
    return L.divIcon({
      className: '', iconSize: sel ? [26, 26] : [20, 20],
      iconAnchor: sel ? [13, 13] : [10, 10],
      html: '<div class="pin ' + (kind === '3' ? 'fam' : 'mom') + (sel ? ' sel' : '') + '"></div>'
    });
  }
  function clusterIcon(c) {
    var n = c.getChildCount(), size = n < 10 ? 34 : n < 100 ? 40 : 48;
    var cls = 'cluster' + (n < 10 ? ' small' : '');
    return L.divIcon({
      html: '<div class="' + cls + '" style="width:' + size + 'px;height:' + size + 'px;font-size:' + (n < 100 ? 12.5 : 12) + 'px">' + n + '</div>',
      className: '', iconSize: [size, size]
    });
  }

  function renderMarkers(list) {
    clusterLayer.clearLayers();
    var markers = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      var m = L.marker([r.lat, r.lng], { icon: pinIcon(r.kind, r.id === selectedId), title: r.name, riseOnHover: true });
      m._rid = r.id;
      m.on('click', (function (room) { return function () { openDetail(room, true); }; })(r));
      markers.push(m);
    }
    clusterLayer.addLayers(markers);
  }

  function fitToList(list, animate) {
    if (!list.length) return;
    var b = L.latLngBounds([list[0].lat, list[0].lng], [list[0].lat, list[0].lng]);
    for (var i = 1; i < list.length; i++) b.extend([list[i].lat, list[i].lng]);
    var isMobile = window.innerWidth < 640;
    var peekPad = sheet.classList.contains('peek') ? 96 : 40;
    map.fitBounds(b, {
      paddingTopLeft: isMobile ? [26, 220] : [40, 250],
      paddingBottomRight: isMobile ? [26, peekPad] : [40, peekPad],
      maxZoom: list.length === 1 ? 16 : 13,
      animate: animate !== false
    });
  }

  function applyFilter(opts) {
    opts = opts || {};
    var list = filtered();
    renderMarkers(list);
    updateCounts();
    if (opts.openList !== false && (state.nearby || state.q || state.zone || state.chip !== 'all')) {
      showList(list, opts.title);
    } else if (sheet.classList.contains('open')) {
      showList(list, opts.title);
    }
    if (opts.fit && list.length) fitToList(list, opts.animate);
    if (opts.fit && list.length === 0) { /* keep view */ }
  }

  function baseFiltered() {
    var tokens = searchTokens(state.q), out = [];
    for (var i = 0; i < rooms.length; i++) {
      var r = rooms[i];
      if (state.zone && r.zone !== state.zone) continue;
      if (state.city && r.city !== state.city) continue;
      if (!matchesQuery(r, tokens)) continue;
      out.push(r);
    }
    return out;
  }

  function updateCounts() {
    var base = baseFiltered();
    var c = { all: base.length, fam: 0, mom: 0, shop: 0, transit: 0, public: 0 };
    for (var i = 0; i < base.length; i++) {
      var r = base[i];
      if (r.kind === '3') c.fam++;
      if (r.kind === '4') c.mom++;
      if (r.cat === 'shopping' || r.cat === 'highway') c.shop++;
      if (r.cat === 'transit') c.transit++;
      if (r.cat === 'public') c.public++;
    }
    ['all','fam','mom','shop','transit','public'].forEach(function (k) {
      var el = document.getElementById('n-' + k);
      if (el) el.textContent = c[k].toLocaleString();
    });
  }

  /* ── 시트 ── */
  function openSheet(peek) {
    sheet.classList.add('open');
    if (peek && window.innerWidth < 640) sheet.classList.add('peek'); else sheet.classList.remove('peek');
    var chev = document.getElementById('sheetChevron');
    if (chev) chev.textContent = sheet.classList.contains('peek') ? '⌃' : '⌄';
  }
  function expandSheet() {
    sheet.classList.remove('peek');
    var chev = document.getElementById('sheetChevron');
    if (chev) chev.textContent = '⌄';
  }
  function closeSheet() {
    sheet.classList.remove('open', 'detail', 'peek');
    if (selectedId != null) { selectedId = null; renderMarkers(filtered()); }
  }

  function listTitle(list) {
    if (state.nearby && userPos && !state.q && !state.zone) return '내 주변 수유실';
    if (state.q) return '‘' + state.q + '’ 검색 결과';
    if (state.city) return state.city + ' 수유실';
    if (state.zone) return (ZONE_FULL[state.zone] || state.zone) + ' 수유실';
    return '전국 수유실';
  }

  function showList(list, title, opts) {
    opts = opts || {};
    sheet.classList.remove('detail');
    sheetTitle.innerHTML = esc(title || listTitle(list)) + '<span>' + list.length.toLocaleString() + '곳</span>';
    currentList = list;
    listShown = 0;
    renderRadiusBar();
    sheetBody.innerHTML = '';
    if (!list.length) {
      sheetBody.innerHTML = '<div class="empty"><b>조건에 맞는 수유실이 없어요</b>다른 동네 이름이나 시설 종류로 찾아보세요.<br>예: 동탄, 화성, 휴게소, 백화점</div>';
      openSheet(false);
      return;
    }
    appendListItems(list);
    openSheet(opts.peek !== false);
  }

  function appendListItems(list) {
    var chunk = list.slice(listShown, listShown + 60);
    if (listShown === 0) { sheetBody.innerHTML = ''; }
    var html = '';
    for (var i = 0; i < chunk.length; i++) {
      var r = chunk[i];
      html += '<div class="item" data-id="' + r.id + '" role="button" tabindex="0">' +
        '<div class="pin-dot ' + (r.kind === '3' ? 'fam' : 'mom') + '">' + (r.kind === '3' ? '👨‍👩‍👧' : '🤱') + '</div>' +
        '<div class="it-main"><div class="it-top"><div class="it-name">' + esc(r.name) + '</div>' +
        (r._d != null ? '<div class="it-dist">' + fmtDist(r._d) + '</div>' : '') + '</div>' +
        '<div class="it-sub">' + esc(r.addr) + (r.loc ? ' · ' + esc(r.loc) : '') + '</div>' +
        '<div class="it-tags"><span class="tag ' + (r.kind === '3' ? 'fam' : 'mom') + '">' + (r.kind === '3' ? '가족수유실' : '모유수유실') + '</span>' +
        (r.kind === '3' ? '<span class="tag">아빠 OK</span>' : '') +
        '<span class="tag">' + CAT_EMOJI[r.cat] + ' ' + CAT_LABEL[r.cat] + '</span></div></div></div>';
    }
    var oldMore = sheetBody.querySelector('.more-btn');
    if (oldMore) oldMore.remove();
    sheetBody.insertAdjacentHTML('beforeend', html);
    listShown += chunk.length;
    if (listShown < list.length) {
      var btn = document.createElement('button');
      btn.className = 'more-btn';
      btn.textContent = '더 보기 (' + listShown.toLocaleString() + ' / ' + list.length.toLocaleString() + ')';
      btn.onclick = function () { appendListItems(currentList); };
      sheetBody.appendChild(btn);
    }
  }

  function renderRadiusBar() {
    if (state.nearby && userPos) {
      radiusBar.style.display = 'flex';
      var opts = [[0, '전체'], [1, '1km'], [3, '3km'], [5, '5km'], [10, '10km']];
      radiusBar.innerHTML = opts.map(function (o) {
        return '<button class="rchip' + (state.radius === o[0] ? ' active' : '') + '" data-r="' + o[0] + '">' + o[1] + '</button>';
      }).join('');
    } else {
      radiusBar.style.display = 'none';
      radiusBar.innerHTML = '';
    }
  }

  function openDetail(r, fromMap) {
    selectedId = r.id;
    document.querySelectorAll('.pin.sel').forEach(function (el) { el.classList.remove('sel'); });
    // 선택 핀 강조를 위해 마커 다시 그림
    renderMarkers(filtered());
    var dist = userPos ? haversine(userPos, r) : null;
    var tel = (r.tel || '').replace(/[^0-9]/g, '');
    var fullName = esc(r.name);
    var naver = 'https://map.naver.com/p/search/' + encodeURIComponent(r.name + ' ' + r.addr);
    var kakao = 'https://map.kakao.com/link/map/' + encodeURIComponent(r.name) + ',' + r.lat + ',' + r.lng;
    var kakaoTo = 'https://map.kakao.com/link/to/' + encodeURIComponent(r.name) + ',' + r.lat + ',' + r.lng;

    sheet.classList.add('detail');
    sheetTitle.textContent = '수유실 정보';
    radiusBar.style.display = 'none';
    var html = '';
    html += '<div class="d-name">' + fullName + '</div>';
    html += '<div class="d-tags">' +
      '<span class="tag ' + (r.kind === '3' ? 'fam' : 'mom') + '">' + (r.kind === '3' ? '👨‍👩‍👧 가족수유실' : '🤱 모유수유/착유실') + '</span>' +
      '<span class="tag">' + (r.father === '1' ? '👨 아빠 이용 가능' : '아빠 이용 불가') + '</span>' +
      '<span class="tag">' + CAT_EMOJI[r.cat] + ' ' + CAT_LABEL[r.cat] + '</span>' +
      (dist != null ? '<span class="tag">📍 ' + fmtDist(dist) + '</span>' : '') +
      '</div>';
    html += '<div class="d-row"><div class="d-k">주소</div><div class="d-v">' + esc(r.addr) +
      '<button class="copy" id="copyAddr">복사</button></div></div>';
    html += '<div class="d-row"><div class="d-k">위치</div><div class="d-v' + (r.loc ? ' highlight' : '') + '">' +
      (r.loc ? esc(r.loc) : '<span style="color:#93a29e">상세위치 정보 없음</span>') + '</div></div>';
    html += '<div class="d-row"><div class="d-k">전화</div><div class="d-v">' +
      (r.tel ? '<a href="tel:' + tel + '" style="color:var(--teal);font-weight:600">' + esc(r.tel) + '</a>' : '<span style="color:#93a29e">등록된 번호 없음</span>') +
      '</div></div>';
    html += '<div class="d-actions">';
    if (r.tel) html += '<a class="act primary" href="tel:' + tel + '">📞 전화하기</a>';
    html += '<a class="act naver" href="' + naver + '" target="_blank" rel="noopener">네이버지도</a>';
    html += '<a class="act kakao" href="' + kakao + '" target="_blank" rel="noopener">카카오맵</a>';
    html += '<a class="act" href="' + kakaoTo + '" target="_blank" rel="noopener">🚗 길찾기</a>';
    html += '</div>';
    if (r.kind === '3') {
      html += '<div class="d-note"><b>가족수유실</b>이라 아빠도 함께 들어갈 수 있어요. 이런 수유실은 <b>기저귀 교환대</b>를 함께 갖춘 경우가 많습니다. 방문 전 전화로 확인하면 더 확실해요.</div>';
    } else {
      html += '<div class="d-note">모유수유·착유를 위한 공간이에요. 기저귀 교환대가 따로 있는지는 방문 전 전화로 확인해 보세요.</div>';
    }
    sheetBody.innerHTML = html;
    var cp = $('copyAddr');
    if (cp) cp.onclick = function () {
      var txt = r.addr;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () { toast('주소를 복사했어요'); });
      } else {
        var ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); toast('주소를 복사했어요'); } catch (e) {}
        ta.remove();
      }
    };
    openSheet(false);
    sheetBody.scrollTop = 0;
    map.panInside([r.lat, r.lng], {
      paddingTopLeft: [30, 260],
      paddingBottomRight: [30, Math.min(window.innerHeight * 0.5, 380)]
    });
    if (map.getZoom() < 14) map.setView([r.lat, r.lng], 15, { animate: true });
  }

  /* ── 선택 UI ── */
  function fillZones() {
    var html = '<option value="">시/도 전체</option>';
    ZONE_ORDER.forEach(function (z) {
      if (!zoneIndex[z]) return;
      html += '<option value="' + z + '">' + (ZONE_FULL[z] || z) + '</option>';
    });
    $('zoneSel').innerHTML = html;
  }
  function fillCities(zone) {
    var sel = $('citySel');
    if (!zone) {
      sel.innerHTML = '<option value="">시/군/구 전체</option>';
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    var cities = zoneIndex[zone] || [];
    var html = '<option value="">시/군/구 전체</option>';
    cities.forEach(function (c) { html += '<option value="' + esc(c) + '">' + esc(c) + '</option>'; });
    sel.innerHTML = html;
  }

  /* ── 이벤트 ── */
  function bindEvents() {
    var q = $('q'), box = $('searchBox'), deb;
    q.addEventListener('input', function () {
      box.classList.toggle('has-q', !!q.value);
      clearTimeout(deb);
      deb = setTimeout(function () {
        state.q = q.value.trim();
        applyFilter({ openList: true, fit: state.q.length >= 2 });
      }, 160);
    });
    q.addEventListener('search', function () { if (!q.value) { state.q = ''; applyFilter({ openList: true, fit: false }); } });

    $('clearQ').onclick = function () {
      q.value = ''; box.classList.remove('has-q'); state.q = '';
      applyFilter({ openList: !!sheet.classList.contains('open'), fit: false });
    };

    $('zoneSel').onchange = function () {
      state.zone = this.value; state.city = '';
      fillCities(state.zone);
      applyFilter({ openList: true, fit: !!state.zone });
    };
    $('citySel').onchange = function () {
      state.city = this.value;
      applyFilter({ openList: true, fit: !!state.city });
    };

    document.getElementById('chips').addEventListener('click', function (e) {
      var chip = e.target.closest('.chip'); if (!chip) return;
      document.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
      chip.classList.add('active');
      state.chip = chip.dataset.chip;
      applyFilter({ openList: state.chip !== 'all' || !!state.q || !!state.zone, fit: state.chip !== 'all' });
    });

    radiusBar.addEventListener('click', function (e) {
      var b = e.target.closest('.rchip'); if (!b) return;
      state.radius = Number(b.dataset.r) || 0;
      applyFilter({ openList: true, fit: state.radius > 0 });
    });

    sheetBody.addEventListener('click', function (e) {
      var it = e.target.closest('.item');
      if (!it) return;
      var id = Number(it.dataset.id);
      var r = rooms.find(function (x) { return x.id === id; });
      if (r) openDetail(r, false);
    });

    $('sheetClose').onclick = closeSheet;
    $('sheetChevron').onclick = function () {
      if (sheet.classList.contains('peek')) expandSheet();
      else openSheet(true);
    };
    document.querySelector('.sheet-head').addEventListener('click', function (e) {
      if (e.target.closest('button')) return;
      if (sheet.classList.contains('detail')) return;
      if (sheet.classList.contains('peek')) expandSheet(); else if (sheet.classList.contains('open')) openSheet(true);
    });
    backBtn.onclick = function () {
      selectedId = null;
      renderMarkers(filtered());
      var list = (currentList && currentList.length) ? currentList : filtered();
      showList(list, listTitle(list));
    };

    $('locateBtn').onclick = locateMe;

    $('infoBtn').onclick = function () { $('infoModal').classList.add('open'); };
    $('modalClose').onclick = function () { $('infoModal').classList.remove('open'); };
    $('infoModal').addEventListener('click', function (e) { if (e.target === this) this.classList.remove('open'); });

    // 지도 빈 곳 클릭 시 상세 닫기
    map.on('click', function () {
      if (sheet.classList.contains('detail')) {
        selectedId = null; renderMarkers(filtered());
        if (currentList.length) showList(currentList, listTitle(currentList)); else closeSheet();
      }
    });
  }

  function locateMe() {
    var btn = $('locateBtn');
    if (!navigator.geolocation) { toast('이 브라우저에서는 위치를 사용할 수 없어요'); return; }
    btn.textContent = '찾는 중…';
    btn.disabled = true;
    navigator.geolocation.getCurrentPosition(function (pos) {
      btn.textContent = '📍 내 주변'; btn.disabled = false; btn.classList.add('on');
      userPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      state.nearby = true; state.radius = 0; state.sortDist = true;
      if (userMarker) map.removeLayer(userMarker);
      userMarker = L.marker([userPos.lat, userPos.lng], {
        icon: L.divIcon({
          className: '', iconSize: [16, 16], iconAnchor: [8, 8],
          html: '<div class="user-pulse"></div><div class="user-dot"></div>'
        }),
        interactive: false, zIndexOffset: 1000
      }).addTo(map);
      var list = filtered();
      renderMarkers(list);
      updateCounts();
      showList(list, '내 주변 수유실');
      map.setView([userPos.lat, userPos.lng], 14, { animate: true });
      toast('현재 위치에서 가까운 순으로 정렬했어요');
    }, function (err) {
      btn.textContent = '📍 내 주변'; btn.disabled = false;
      if (err && err.code === 1) toast('위치 권한을 허용하면 가까운 수유실을 찾아드려요');
      else toast('위치를 확인하지 못했어요. 잠시 후 다시 시도해 주세요');
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  /* ── 초기화 ── */
  function initMap() {
    map = L.map('map', {
      zoomControl: false,
      attributionControl: true,
      preferCanvas: false,
      worldCopyJump: true,
      minZoom: 6,
      maxZoom: 19,
      zoomSnap: 0.25,
      zoomDelta: 0.5
    }).setView([36.3, 127.8], 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    clusterLayer = L.markerClusterGroup({
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: 17,
      maxClusterRadius: 52,
      iconCreateFunction: clusterIcon,
      removeOutsideVisibleBounds: true,
      animate: true
    });
    map.addLayer(clusterLayer);
  }

  function loadData() {
    return fetch('data.json?v=3', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { return d; });
  }

  function boot(data) {
    var rows = data.rooms;
    var byZone = {};
    rooms = rows.map(function (a) {
      var r = {
        id: a[0], name: a[1], zone: a[2], city: a[3], addr: a[4], loc: a[5] || '',
        tel: a[6] || '', kind: String(a[7]), father: String(a[8]), lat: a[9], lng: a[10], cat: a[11] || 'etc'
      };
      r._s = (r.name + ' ' + r.addr + ' ' + r.loc + ' ' + r.city + ' ' + (ZONE_FULL[r.zone] || r.zone)).toLowerCase();
      if (!byZone[r.zone]) byZone[r.zone] = {};
      byZone[r.zone][r.city] = 1;
      return r;
    });
    zoneIndex = {};
    Object.keys(byZone).forEach(function (z) { zoneIndex[z] = Object.keys(byZone[z]).sort(); });

    $('totalCount').textContent = rooms.length.toLocaleString();
    $('modalCount').textContent = rooms.length.toLocaleString();
    if (data.meta && data.meta.collected) $('modalDate').textContent = data.meta.collected + ' 수집';

    fillZones();
    fillCities('');
    initMap();
    bindEvents();
    renderMarkers(rooms);
    updateCounts();

    // 상단 패널에 가리지 않도록 실제 패널 높이만큼 여백을 두고 전국이 한눈에 들어오게 맞춘다
    requestAnimationFrame(function () {
      map.invalidateSize();
      var panel = document.querySelector('.top-inner');
      var padTop = (panel ? panel.getBoundingClientRect().bottom : 210) + 8;
      var wide = window.innerWidth >= 640;
      // 모바일 세로 화면에서는 동해 바다·일본까지 담으면 나라가 작아 보여, 본토 폭에 맞춰 크게 보여준다
      var box = wide ? [[33.05, 124.7], [38.65, 131.7]] : [[33.15, 124.85], [38.55, 129.8]];
      map.fitBounds(box, {
        paddingTopLeft: [wide ? 30 : 6, padTop],
        paddingBottomRight: [wide ? 30 : 6, wide ? 14 : 56],
        maxZoom: wide ? 8 : 7.5,
        animate: false
      });
    });
  }

  function fail(err) {
    console.error('[수유실 지도] 데이터 로드 실패', err);
    var el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;' +
      'background:#f6f8f7;padding:28px;text-align:center;font-size:14px;line-height:1.7;color:#42544f';
    el.innerHTML = '<div><div style="font-size:34px;margin-bottom:10px">🍼</div>' +
      '<b style="font-size:16px">수유실 데이터를 불러오지 못했어요</b><br>' +
      '잠시 후 새로고침 해 주세요.<br><span style="font-size:11.5px;color:#93a29e">' + esc(err && err.message || err) + '</span></div>';
    document.body.appendChild(el);
  }

  function ensureLeaflet() {
    return new Promise(function (resolve, reject) {
      var tries = 0;
      (function check() {
        if (window.L && L.markerClusterGroup) return resolve();
        if (tries >= 20) return reject(new Error('지도 라이브러리를 불러오지 못했어요'));
        tries++;
        setTimeout(check, 250);
      })();
    });
  }

  window.addEventListener('load', function () {
    ensureLeaflet().then(loadData).then(boot).catch(fail);
  });
})();
