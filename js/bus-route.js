// SANITY CMS DATA STATE
// Populated from server-rendered window.SANITY_BUS_DATA or fetched from api/bus-routes.php
let DISTRICTS_LIST = [
    "Thiruvananthapuram", "Kollam", "Pathanamthitta", "Alappuzha",
    "Kottayam", "Idukki", "Ernakulam", "Thrissur",
    "Palakkad", "Malappuram", "Kozhikode", "Wayanad", "Kannur", "Kasaragod"
];
let DATA = {};
let ROUTE_META = {};
let DATA_ERROR = null;
let allBuses = [];

// STATE
let state = { district: null, route: null };

// HELPERS
function escapeHTML(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJSArg(value) {
    return String(value ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/\r?\n/g, ' ');
}

function sanitizeUrl(url) {
    if (!url) return '';
    const trimmed = String(url).trim();
    if (/^https?:\/\//i.test(trimmed)) {
        return trimmed;
    }
    return '';
}

function rebuildFlatList() {
    allBuses = [];
    for (const [dist, routes] of Object.entries(DATA)) {
        for (const [route, buses] of Object.entries(routes)) {
            buses.forEach(b => allBuses.push({ ...b, district: dist, route }));
        }
    }
}

function applyPayload(payload) {
    if (!payload || typeof payload !== 'object') {
        DATA = {};
        ROUTE_META = {};
        DATA_ERROR = 'Unable to load bus routes right now.';
        rebuildFlatList();
        return;
    }

    if (Array.isArray(payload.districts) && payload.districts.length > 0) {
        DISTRICTS_LIST = payload.districts;
    }

    if (payload.ok) {
        DATA = payload.data && typeof payload.data === 'object' ? payload.data : {};
        ROUTE_META = payload.routeMeta && typeof payload.routeMeta === 'object' ? payload.routeMeta : {};
        DATA_ERROR = null;
    } else {
        DATA = {};
        ROUTE_META = {};
        DATA_ERROR = payload.error || 'Bus route data is temporarily unavailable.';
    }

    rebuildFlatList();
}

async function refreshBusData(forceRefresh = false) {
    try {
        const endpoint = forceRefresh ? 'api/bus-routes.php?refresh=1' : 'api/bus-routes.php';
        const res = await fetch(endpoint, { headers: { 'Accept': 'application/json' } });
        const payload = await res.json();
        applyPayload(payload);
    } catch (err) {
        applyPayload({ ok: false, error: 'Unable to connect to the route service. Please try again.' });
    }
    renderViewFromHash();
}

// ICONS
const iconReg = `<svg width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h10M7 14h6"/></svg>`;

// VIEW HELPERS
function showView(id) {
    ['view-districts', 'view-routes', 'view-buses', 'view-bus'].forEach(v => {
        const el = document.getElementById(v);
        el.classList.remove('active');
        el.style.display = 'none';
    });
    const target = document.getElementById(id);
    target.style.display = 'block';
    target.classList.add('active');

    // Hide search wrapper on bus details view
    const searchWrap = document.querySelector('.br-search-container') || document.querySelector('.br-search-wrap');
    if (searchWrap) {
        if (id === 'view-bus') {
            searchWrap.style.display = 'none';
        } else {
            searchWrap.style.display = 'flex';
        }
    }

    // Show the district selector only in the districts part (Level 1)
    const selectWrap = document.querySelector('.br-select-wrap');
    if (selectWrap) {
        if (id === 'view-districts') {
            selectWrap.style.display = 'block';
        } else {
            selectWrap.style.display = 'none';
        }
    }

    window.scrollTo(0, 0);
}

// LEVEL 1: DISTRICTS
function showDistricts() {
    window.location.hash = '/';
}

function showDistrictsInternal() {
    state.district = null;
    state.route = null;
    document.getElementById('searchInput').value = '';
    document.getElementById('searchInput').placeholder = 'Search districts or routes\u2026';

    const select = document.getElementById('districtSelect');
    if (select) {
        if (!state.isDropdownNavigation) {
            select.value = ''; // Only clear selection if NOT navigating via dropdown
        }
        delete state.isDropdownNavigation; // Clear flag
    }

    clearSearch();
    renderDistricts();
    showView('view-districts');
}

function renderDistricts() {
    const grid = document.getElementById('districtsGrid');
    const select = document.getElementById('districtSelect');
    const selectedVal = select ? select.value : '';
    const searchVal = document.getElementById('searchInput').value.trim().toLowerCase();

    if (DATA_ERROR) {
        grid.innerHTML = `<div class="br-api-notice">
          <p>${escapeHTML(DATA_ERROR)}</p>
          <button type="button" class="br-back-btn" onclick="refreshBusData(true)">Retry</button>
        </div>`;
        const count = document.getElementById('searchCount');
        if (count) count.innerHTML = '';
        return;
    }

    // If both are empty, hide all cards and show a prompt
    if (!selectedVal && !searchVal) {
        const hasAnyData = Object.keys(DATA).length > 0;
        const promptText = hasAnyData
            ? 'Please select a district or search above.'
            : 'No bus routes are published yet. Please check back soon.';
        grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:48px 20px;color:var(--text-dim);font-size:15px;">${promptText}</div>`;
        const count = document.getElementById('searchCount');
        if (count) count.innerHTML = '';
        return;
    }

    // Filter districts list based on dropdown and search
    const matched = DISTRICTS_LIST.filter(d => {
        const matchesSelect = !selectedVal || d === selectedVal;
        const matchesSearch = !searchVal || d.toLowerCase().includes(searchVal);
        return matchesSelect && matchesSearch;
    });

    grid.innerHTML = matched.map(d => {
        const hasData = !!DATA[d] && Object.keys(DATA[d]).length > 0;
        const routes = hasData ? Object.keys(DATA[d]) : [];
        const totalBuses = hasData ? routes.reduce((sum, r) => sum + DATA[d][r].length, 0) : 0;
        const safeDist = escapeHTML(d);
        const jsDist = escapeJSArg(d);
        if (hasData) {
            return `<div class="district-card has-data" onclick="showRoutes('${jsDist}')">
        <div class="district-card-content">
          <h3>${safeDist}</h3>
          <div class="district-meta">
            <div class="district-meta-item"><span class="meta-label">Routes</span><span class="meta-value">${routes.length}</span></div>
            <div class="district-meta-item"><span class="meta-label">Buses</span><span class="meta-value">${totalBuses}</span></div>
          </div>
        </div>
        <button class="br-card-action-btn" onclick="showRoutes('${jsDist}'); event.stopPropagation();">
          View Routes
        </button>
        <span class="district-arrow">›</span>
      </div>`;
        } else {
            return `<div class="district-card" style="cursor:default;opacity:0.55">
        <span class="coming-soon">Coming Soon</span>
        <h3>${safeDist}</h3>
        <div class="district-meta">
          <div class="district-meta-item"><span class="meta-label">Routes</span><span class="meta-value dim">–</span></div>
          <div class="district-meta-item"><span class="meta-label">Buses</span><span class="meta-value dim">–</span></div>
        </div>
      </div>`;
        }
    }).join('');

    const count = document.getElementById('searchCount');
    if (count) {
        if (matched.length === 0) {
            grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:48px 20px;color:var(--text-dim);font-size:15px;">No matching districts found.</div>`;
            count.innerHTML = `No results found`;
        } else {
            count.innerHTML = `Showing <b>${matched.length}</b> district${matched.length !== 1 ? 's' : ''}`;
        }
    }
}

// LEVEL 2: ROUTES
function showRoutes(district) {
    window.location.hash = '/' + encodeURIComponent(district);
}

function showRoutesInternal(district) {
    state.district = district;
    state.route = null;
    document.getElementById('searchInput').value = '';
    document.getElementById('searchInput').placeholder = 'Search routes in ' + district + '\u2026';
    clearSearch();
    document.getElementById('bc-district-name').textContent = district;
    document.getElementById('bc-district2').textContent = district;
    document.getElementById('bc-district3').textContent = district;
    renderRoutes(district);
    showView('view-routes');
}

function routeCardHTML(district, r, busesLength, ops) {
    const meta = ROUTE_META[`${district}::${r}`] || {};
    const routeCode = meta.routeNumber ? `<span class="sl-badge">${escapeHTML(meta.routeNumber)}</span>` : '';
    const pathText = (meta.startingPoint && meta.destination)
        ? `<div class="br-route-path">${escapeHTML(meta.startingPoint)} → ${escapeHTML(meta.destination)}</div>`
        : '';

    const jsDist = escapeJSArg(district);
    const jsRoute = escapeJSArg(r);

    return `<div class="route-card" onclick="showBuses('${jsDist}','${jsRoute}')">
      <div class="route-card-content">
        <h3>${routeCode}${escapeHTML(r)}</h3>
        ${pathText}
        <div class="district-meta">
          <div class="district-meta-item"><span class="meta-label">Buses</span><span class="meta-value">${busesLength}</span></div>
          <div class="district-meta-item"><span class="meta-label">Operators</span><span class="meta-value">${ops}</span></div>
        </div>
      </div>
      <button class="br-card-action-btn" onclick="showBuses('${jsDist}','${jsRoute}'); event.stopPropagation();">
        View Buses
      </button>
      <span class="district-arrow">›</span>
    </div>`;
}

function renderRoutes(district) {
    const routes = DATA[district] || {};
    const routeNames = Object.keys(routes);
    document.getElementById('routesTitle').textContent = district + ' District';
    document.getElementById('routesCount').textContent = routeNames.length + ' routes';

    document.getElementById('routesGrid').innerHTML = routeNames.map(r => {
        const buses = routes[r];
        const ops = [...new Set(buses.map(b => b.name))].length;
        return routeCardHTML(district, r, buses.length, ops);
    }).join('');
}

function goBackToRoutes() {
    if (state.district) {
        window.location.hash = '/' + encodeURIComponent(state.district);
    }
}

// LEVEL 3: BUSES
function showBuses(district, route) {
    window.location.hash = '/' + encodeURIComponent(district) + '/' + encodeURIComponent(route);
}

function showBusesInternal(district, route) {
    state.district = district;
    state.route = route;
    document.getElementById('searchInput').value = '';
    document.getElementById('searchInput').placeholder = 'Search buses in ' + route + '\u2026';
    clearSearch();
    document.getElementById('bc-route-name').textContent = route;
    document.getElementById('bc-route2').textContent = route;
    renderBuses(district, route);
    showView('view-buses');
}

// DATA AND BINDINGS
function renderBuses(district, route) {
    const buses = (DATA[district] || {})[route] || [];
    document.getElementById('busesTitle').textContent = route;
    document.getElementById('busesCount').textContent = buses.length + ' buses';
    document.getElementById('busesGrid').innerHTML = buses.map(b => busCardHTML(b, district, route)).join('');
}

function busCardHTML(b, district, route) {
    const stops = Array.isArray(b.stops) && b.stops.length
        ? b.stops.map(s => s.stopName).filter(Boolean)
        : (b.route ? b.route.split(',').map(s => s.trim()).filter(Boolean) : []);

    const stopsHTML = stops.length
        ? `<div class="route-stops">${stops.slice(0, 4).map(s => `<span class="stop-tag">${escapeHTML(s)}</span>`).join('')}${stops.length > 4 ? `<span class="stop-tag">+${stops.length - 4} more</span>` : ''}</div>`
        : '';

    const timingParts = [b.departureTime, b.arrivalTime].filter(Boolean);
    const timingLine = timingParts.length || b.busType
        ? `<div class="br-bus-timing">${timingParts.length ? `<span>${escapeHTML(timingParts.join(' → '))}</span>` : ''}${b.busType ? `<span class="stop-tag">${escapeHTML(b.busType)}</span>` : ''}</div>`
        : '';

    const d = district || b.district;
    const r = route || b.route_area || b.district;
    const jsDist = escapeJSArg(d);
    const jsRoute = escapeJSArg(r);

    return `<div class="bus-card" onclick="showBusDetail('${jsDist}','${jsRoute}',${b.sl})">
    <div class="bus-card-content">
      <div class="bus-card-name"><span class="sl-badge">#${b.sl}</span>${escapeHTML(b.name)}</div>
      <div class="bus-card-reg">${iconReg}&nbsp;${escapeHTML(b.reg)}</div>
      ${timingLine}
      ${stopsHTML}
    </div>
    <button class="br-card-action-btn" onclick="showBusDetail('${jsDist}','${jsRoute}',${b.sl}); event.stopPropagation();">
      View More
    </button>
  </div>`;
}

function goBackToBuses() {
    if (state.district && state.route) {
        window.location.hash = '/' + encodeURIComponent(state.district) + '/' + encodeURIComponent(state.route);
    }
}

// LEVEL 4: BUS DETAIL
function showBusDetail(district, route, sl) {
    window.location.hash = '/' + encodeURIComponent(district) + '/' + encodeURIComponent(route) + '/' + sl;
}

function showBusDetailInternal(district, route, sl) {
    state.district = district;
    state.route = route;
    const bus = ((DATA[district] || {})[route] || []).find(b => b.sl === sl);
    if (!bus) {
        window.location.hash = '/' + encodeURIComponent(district) + '/' + encodeURIComponent(route);
        return;
    }

    const meta = ROUTE_META[`${district}::${route}`] || {};
    document.getElementById('bc-district3').textContent = district;
    document.getElementById('bc-route2').textContent = route;
    document.getElementById('bc-bus-name').textContent = `${bus.name} – ${bus.reg}`;

    const structuredStops = Array.isArray(bus.stops) && bus.stops.length
        ? bus.stops
        : (Array.isArray(meta.stops) ? meta.stops : []);

    let stopsHTML = '';
    if (structuredStops.length > 0) {
        stopsHTML = `<div class="br-stops-timeline">${structuredStops.map(s => {
            const times = [
                s.arrivalTime ? `Arr: ${escapeHTML(s.arrivalTime)}` : '',
                s.departureTime ? `Dep: ${escapeHTML(s.departureTime)}` : ''
            ].filter(Boolean).join(' · ');
            return `<div class="br-stop-item">
              <span class="stop-tag-full">${s.stopOrder ? `#${s.stopOrder} ` : ''}${escapeHTML(s.stopName)}</span>
              ${times ? `<span class="br-stop-time">${times}</span>` : ''}
              ${s.description ? `<span class="br-stop-desc">${escapeHTML(s.description)}</span>` : ''}
            </div>`;
        }).join('')}</div>`;
    } else {
        const stops = bus.route ? bus.route.split(',').map(s => s.trim()).filter(Boolean) : [];
        stopsHTML = stops.length
            ? `<div class="route-stops-full">${stops.map(s => `<span class="stop-tag-full">${escapeHTML(s)}</span>`).join('')}</div>`
            : '<span style="color:var(--text-faint);font-size:13px">Route info not available</span>';
    }

    const infoItems = [
        { label: 'Route Number', value: bus.routeNumber || meta.routeNumber },
        { label: 'Starting Point', value: bus.startingPoint || meta.startingPoint },
        { label: 'Destination', value: bus.destination || meta.destination },
        { label: 'Operator', value: bus.busOperator || meta.busOperator },
        { label: 'Bus Type', value: bus.busType || meta.busType },
        { label: 'Fare', value: bus.fare || meta.fare },
        { label: 'Departure', value: bus.departureTime },
        { label: 'Arrival', value: bus.arrivalTime },
        { label: 'Operating Days', value: Array.isArray(bus.operatingDays) && bus.operatingDays.length ? bus.operatingDays.join(', ') : '' },
    ].filter(item => item.value);

    const infoGridHTML = infoItems.length
        ? `<div class="detail-section">
             <div class="detail-section-label">Route &amp; Schedule Details</div>
             <div class="br-detail-info-grid">
               ${infoItems.map(item => `<div class="br-detail-info-item"><span class="meta-label">${escapeHTML(item.label)}</span><span class="br-detail-info-val">${escapeHTML(item.value)}</span></div>`).join('')}
             </div>
           </div>`
        : '';

    const description = bus.description || meta.description;
    const descHTML = description
        ? `<div class="detail-section">
             <div class="detail-section-label">Route Description</div>
             <p class="br-detail-desc">${escapeHTML(description)}</p>
           </div>`
        : '';

    const safeImgUrl = sanitizeUrl(bus.imageUrl || meta.imageUrl);
    const imgHTML = safeImgUrl
        ? `<div class="detail-section">
             <div class="detail-section-label">Route Image</div>
             <img class="br-detail-image" src="${escapeHTML(safeImgUrl)}" alt="${escapeHTML(bus.imageAlt || meta.imageAlt || route)}">
           </div>`
        : '';

    const safeMapUrl = sanitizeUrl(bus.mapLink || meta.mapLink);
    const mapHTML = safeMapUrl
        ? `<div class="detail-section">
             <a href="${escapeHTML(safeMapUrl)}" target="_blank" rel="noopener noreferrer" class="br-back-btn br-map-link">
               View Route on Google Maps &rarr;
             </a>
           </div>`
        : '';

    const jsDist = escapeJSArg(district);
    const jsRoute = escapeJSArg(route);
    const jsName = escapeJSArg(bus.name);
    const jsReg = escapeJSArg(bus.reg);

    document.getElementById('busDetailCard').innerHTML = `
    <div class="bus-detail-header">
      <div>
        <div class="bus-detail-name">${escapeHTML(bus.name)}</div>
        <div class="bus-detail-reg">${escapeHTML(bus.reg)}</div>
        <div class="bus-detail-meta">Route #${bus.sl} &nbsp;·&nbsp; ${escapeHTML(route)} &nbsp;·&nbsp; ${escapeHTML(district)}</div>
      </div>
    </div>
    ${infoGridHTML}
    ${descHTML}
    ${imgHTML}
    <div class="detail-section">
      <div class="detail-section-label">Stops on this route</div>
      ${stopsHTML}
    </div>
    ${mapHTML}
    <div class="detail-section" style="margin-top: 24px; border-top: 1px solid var(--border); padding-top: 24px;">
      <button class="btn-primary" onclick="openBusEnquiry(event, '${jsDist}', '${jsRoute}', '${jsName}', '${jsReg}')" style="padding: 12px 24px; width: 100%; justify-content: center; font-size: 14px;">
        Enquire About This Bus
      </button>
    </div>`;

    showView('view-bus');
}

// HASH ROUTER
function renderViewFromHash() {
    const hash = window.location.hash;
    if (!hash || hash === '#' || hash === '#/') {
        showDistrictsInternal();
        return;
    }

    const path = hash.startsWith('#/') ? hash.substring(2) : hash.substring(1);
    const parts = path.split('/').map(decodeURIComponent);
    const district = parts[0];
    const route = parts[1];
    const busSlStr = parts[2];

    if (!district) {
        showDistrictsInternal();
        return;
    }

    if (!DATA[district]) {
        window.location.hash = '/';
        return;
    }

    if (!route) {
        showRoutesInternal(district);
        return;
    }

    if (!DATA[district][route]) {
        window.location.hash = '/' + encodeURIComponent(district);
        return;
    }

    if (!busSlStr) {
        showBusesInternal(district, route);
        return;
    }

    const busSl = parseInt(busSlStr, 10);
    showBusDetailInternal(district, route, busSl);
}

// SEARCH
let searchTimeout;
document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => runSearch(this.value.trim()), 200);
});

// Dropdown change event listener
const distSelect = document.getElementById('districtSelect');
if (distSelect) {
    distSelect.addEventListener('change', function () {
        // Clear search input on select to avoid user confusion
        const searchInput = document.getElementById('searchInput');
        if (searchInput) searchInput.value = '';

        // Go back to districts panel if we are currently looking at route or bus details
        if (state.district !== null) {
            state.isDropdownNavigation = true;
            state.district = null;
            state.route = null;
            window.location.hash = '/';
        } else {
            renderDistricts();
        }
    });
}

function getActiveView() {
    if (document.getElementById('view-buses').classList.contains('active')) return 'buses';
    if (document.getElementById('view-routes').classList.contains('active')) return 'routes';
    if (document.getElementById('view-districts').classList.contains('active')) return 'districts';
    return null;
}

function runSearch(q) {
    const activeView = getActiveView();
    if (!q) {
        clearSearch();
        if (activeView === 'districts') renderDistricts();
        else if (activeView === 'routes' && state.district) renderRoutes(state.district);
        else if (activeView === 'buses' && state.district && state.route) renderBuses(state.district, state.route);
        return;
    }

    const lower = q.toLowerCase();
    const count = document.getElementById('searchCount');
    const safeQ = escapeHTML(q);

    if (activeView === 'districts') {
        renderDistricts();

    } else if (activeView === 'routes' && state.district) {
        const routes = DATA[state.district] || {};
        const allRouteNames = Object.keys(routes);
        const matched = allRouteNames.filter(r => {
            const meta = ROUTE_META[`${state.district}::${r}`] || {};
            return (
                r.toLowerCase().includes(lower) ||
                (meta.routeNumber && meta.routeNumber.toLowerCase().includes(lower)) ||
                (meta.startingPoint && meta.startingPoint.toLowerCase().includes(lower)) ||
                (meta.destination && meta.destination.toLowerCase().includes(lower))
            );
        });
        const grid = document.getElementById('routesGrid');
        grid.innerHTML = matched.map(r => {
            const buses = routes[r];
            const ops = [...new Set(buses.map(b => b.name))].length;
            return routeCardHTML(state.district, r, buses.length, ops);
        }).join('');
        if (matched.length === 0) {
            grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:48px 20px;color:var(--text-dim)">No routes match "<b>${safeQ}</b>".</div>`;
            count.innerHTML = `No results for "<b>${safeQ}</b>"`;
        } else {
            count.innerHTML = `<b>${matched.length}</b> route${matched.length !== 1 ? 's' : ''} found`;
        }

    } else if (activeView === 'buses' && state.district && state.route) {
        const buses = (DATA[state.district] || {})[state.route] || [];
        const matched = buses.filter(b =>
            (b.name && b.name.toLowerCase().includes(lower)) ||
            (b.reg && b.reg.toLowerCase().includes(lower)) ||
            (b.route && b.route.toLowerCase().includes(lower)) ||
            (b.busType && b.busType.toLowerCase().includes(lower))
        );
        const grid = document.getElementById('busesGrid');
        grid.innerHTML = matched.map(b => busCardHTML(b, state.district, state.route)).join('');
        if (matched.length === 0) {
            grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:48px 20px;color:var(--text-dim)">No buses match "<b>${safeQ}</b>".</div>`;
            count.innerHTML = `No results for "<b>${safeQ}</b>"`;
        } else {
            count.innerHTML = `<b>${matched.length}</b> bus${matched.length !== 1 ? 'es' : ''} found`;
        }
    }
}

function clearSearch() {
    document.getElementById('searchCount').innerHTML = '';
}

// INIT
// ENQUIRY MODAL FUNCTIONALITY
function openEnquiryModal(type, targetName, district = '', route = '', busName = '', busReg = '') {
    const modal = document.getElementById('enquiryModal');
    if (!modal) return;

    // Set hidden fields
    document.getElementById('enquiryTypeInput').value = type;
    document.getElementById('enquiryDistrictInput').value = district;
    document.getElementById('enquiryRouteInput').value = route;
    document.getElementById('enquiryBusInput').value = busName;
    document.getElementById('enquiryRegInput').value = busReg;

    // Set header text
    document.getElementById('enquiryTargetText').textContent = targetName;

    // Set placeholder depending on context
    const messageField = document.querySelector('#enquiry-form textarea[name="message"]');
    if (messageField) {
        if (type === 'bus') {
            messageField.placeholder = `Specify requirements for bus advertising on ${busName} (${busReg}) in ${district}...`;
        } else if (type === 'route') {
            messageField.placeholder = `Specify requirements for bus advertising on route ${route} in ${district}...`;
        } else {
            messageField.placeholder = "Specify requirements, number of buses, timing, KPIs...";
        }
    }

    // Show modal
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden'; // Disable page scrolling
}

function closeEnquiryModal() {
    const modal = document.getElementById('enquiryModal');
    if (!modal) return;
    modal.style.display = 'none';
    document.body.style.overflow = ''; // Restore page scrolling
    document.getElementById('enquiry-form').reset();
    document.getElementById('enquiry-form-message').innerHTML = '';
}

// Add route and bus enquiry functions that route and bus cards call
window.openRouteEnquiry = function (e, district, route) {
    if (e && typeof e.stopPropagation === 'function') {
        e.stopPropagation();
        openEnquiryModal('route', `Route: ${route}`, district, route);
    } else {
        const actualDistrict = e;
        const actualRoute = district;
        openEnquiryModal('route', `Route: ${actualRoute}`, actualDistrict, actualRoute);
    }
};

window.openBusEnquiry = function (e, district, route, busName, busReg) {
    if (e && typeof e.stopPropagation === 'function') {
        e.stopPropagation();
        openEnquiryModal('bus', `Bus: ${busName} (${busReg})`, district, route, busName, busReg);
    } else {
        const actualDistrict = e;
        const actualRoute = district;
        const actualBusName = route;
        const actualBusReg = busName;
        openEnquiryModal('bus', `Bus: ${actualBusName} (${actualBusReg})`, actualDistrict, actualRoute, actualBusName, actualBusReg);
    }
};

// Setup Modal event listeners
document.addEventListener('DOMContentLoaded', () => {
    const modal = document.getElementById('enquiryModal');
    const closeBtn = document.getElementById('modalCloseBtn');

    if (closeBtn) {
        closeBtn.addEventListener('click', closeEnquiryModal);
    }

    // Close modal when clicking outside container
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                closeEnquiryModal();
            }
        });
    }

    // Handle form submission
    const enquiryForm = document.getElementById('enquiry-form');
    if (enquiryForm) {
        enquiryForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            const form = this;
            const submitBtn = document.getElementById('enquiry-submit-btn');
            const messageBox = document.getElementById('enquiry-form-message');

            submitBtn.disabled = true;
            const originalText = submitBtn.innerHTML;
            submitBtn.innerText = 'Submitting...';

            try {
                const response = await fetch('submit.php', {
                    method: 'POST',
                    body: new FormData(form)
                });
                const data = await response.json();

                if (data.status === 'success') {
                    messageBox.innerHTML = '<div class="success-message" style="margin-top:15px;">' + escapeHTML(data.message) + '</div>';
                    form.reset();
                    setTimeout(() => {
                        closeEnquiryModal();
                    }, 2500);
                } else {
                    messageBox.innerHTML = '<div class="error-message" style="margin-top:15px;">' + escapeHTML(data.message) + '</div>';
                }
            } catch (error) {
                messageBox.innerHTML = '<div class="error-message" style="margin-top:15px;">Something went wrong. Please try again.</div>';
            }

            submitBtn.disabled = false;
            submitBtn.innerHTML = originalText;
        });
    }
});

window.addEventListener('hashchange', renderViewFromHash);

if (window.SANITY_BUS_DATA && typeof window.SANITY_BUS_DATA === 'object') {
    applyPayload(window.SANITY_BUS_DATA);
    renderViewFromHash();
} else {
    refreshBusData(false);
}
