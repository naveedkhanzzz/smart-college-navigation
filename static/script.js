// Academic Block 1 Navigation - Kishkinda University
// Search -> "where are you now?" -> shortest route across floors (Dijkstra on the server)
// The map follows the step-by-step guide, so nobody has to click floor tabs.

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const FLOOR_TABS = { 0: "Ground", 1: "1st floor", 2: "2nd floor", 3: "3rd floor", 4: "4th floor" };
const norm = (t) => t.toLowerCase().replace(/\s+/g, "");

let FLOORS = {};       // floor number -> floor data
let ROOMS = {};        // room id -> room (with floor)
let viewFloor = 2;
let destination = null, startRoom = null, ROUTE = null;
let startLocked = false;   // true when the start came from a scanned QR code (?from=...)

// ---------- schematic geometry (same W shape on every floor, not to scale) ----------
const GEO = {
    left:  { pts: [[420, 520], [250, 170], [50, 470]],  ref: [250, 440] },
    right: { pts: [[580, 520], [750, 170], [950, 470]], ref: [750, 440] },
};
const MS_BOX = { x: 450, y: 508, w: 100, h: 48 };
const HUB_BOX = { x: 410, y: 566, w: 180, h: 46 };
const DES_BOX = { x: 430, y: 628, w: 140, h: 46 };      // Direct Entry Stairs, drawn below the 1st floor lounge
const ENTA_BOX = { x: 215, y: 566, w: 175, h: 46 };     // Ground floor Entrance A, left of the walkway
const ENTB_BOX = { x: 610, y: 566, w: 175, h: 46 };     // Ground floor Entrance B, right of the walkway
const MAP_H = 630, MAP_H_TALL = 692;                    // the map is taller only on a floor that has the entry stairs
const SLOT = 48, DEPTH = 52, HALF_CORR = 17;
const BEND = 6, END = 12;

function seg(wing, s) {
    const [p0, p1, p2] = GEO[wing].pts;
    return s <= BEND ? [p0, p1, s / BEND] : [p1, p2, (s - BEND) / (END - BEND)];
}
function wingPoint(wing, s) {
    const [a, b, t] = seg(wing, s);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function wingDir(wing, s) {
    const [a, b] = seg(wing, s);
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    return [dx / len, dy / len];
}
function innerNormal(wing, s) {
    const [dx, dy] = wingDir(wing, s);
    let n = [-dy, dx];
    const p = wingPoint(wing, s), r = GEO[wing].ref;
    if ((r[0] - p[0]) * n[0] + (r[1] - p[1]) * n[1] < 0) n = [-n[0], -n[1]];
    return n;
}
function isMS(room) { return room.id.endsWith("-MS"); }
function isDES(room) { return room.id.endsWith("-DES"); }
function centreBox(room) {
    if (isMS(room)) return MS_BOX;
    if (isDES(room)) return DES_BOX;
    if (room.id.endsWith("-ENTA")) return ENTA_BOX;
    if (room.id.endsWith("-ENTB")) return ENTB_BOX;
    return HUB_BOX;
}
function roomCenter(room) {
    if (room.wing === "centre") {
        const b = centreBox(room);
        return [b.x + b.w / 2, b.y + b.h / 2];
    }
    const p = wingPoint(room.wing, room.s), n = innerNormal(room.wing, room.s);
    const k = (room.side === "inner" ? 1 : -1) * (HALF_CORR + DEPTH / 2 + 1);
    return [p[0] + n[0] * k, p[1] + n[1] * k];
}
function nodePoint(id) {
    if (ROOMS[id]) return roomCenter(ROOMS[id]);
    const [wing, s] = id.split(":")[1].split("@");      // 'F2:left@6.4'
    return wingPoint(wing, parseFloat(s));
}

// ---------- svg helpers ----------
function el(name, attrs, parent) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
}
function labelLines(text) {
    const i = text.lastIndexOf(" ");
    return text.length > 7 && i > 0 ? [text.slice(0, i), text.slice(i + 1)] : [text];
}
function addLabel(g, text) {
    const t = el("text", { "text-anchor": "middle", "font-size": 9.5 }, g);
    const lines = labelLines(text);
    lines.forEach((line, i) => {
        const ts = el("tspan", { x: 0, y: (i - (lines.length - 1) / 2) * 10 + 3 }, t);
        ts.textContent = line;
    });
}

// ---------- draw one floor ----------
function drawMap() {
    const svg = $("map");
    svg.replaceChildren();
    const floor = FLOORS[viewFloor];
    svg.setAttribute("viewBox", "0 0 1000 " + (floor.rooms.some(isDES) ? MAP_H_TALL : MAP_H));
    const base = el("g", {}, svg);
    ["left", "right"].forEach((wing) => {
        el("polyline", { points: GEO[wing].pts.map((p) => p.join(",")).join(" "), class: "corridor" }, base);
    });

    floor.rooms.forEach((room) => {
        const room2 = ROOMS[room.id];
        const [cx, cy] = roomCenter(room2);
        const clickable = room2.searchable !== false;
        const g = el("g", { class: "rm cat-" + room.category + (clickable ? "" : " nosearch"), "data-id": room.id }, base);
        if (clickable) { g.setAttribute("tabindex", 0); g.setAttribute("role", "button"); g.setAttribute("aria-label", room.name); }
        if (room.wing === "centre") {
            const b = centreBox(room);
            el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: 6 }, g);
            const t = el("text", { x: cx, y: cy + 4, "text-anchor": "middle", "font-size": 12 }, g);
            t.textContent = room.short || room.name;
        } else {
            let a = (Math.atan2(...wingDir(room.wing, room.s).reverse()) * 180) / Math.PI;
            if (a > 90) a -= 180;
            if (a < -90) a += 180;
            const span = room.span || 1, len = SLOT * span + 6 * (span - 1);
            g.setAttribute("transform", `translate(${cx} ${cy}) rotate(${a})`);
            el("rect", { x: -len / 2, y: -DEPTH / 2, width: len, height: DEPTH, rx: 4 }, g);
            addLabel(g, room.short || room.name);
        }
        if (clickable) {
            g.addEventListener("click", () => chooseDestination(room2));
            g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); chooseDestination(room2); } });
        }
    });
    el("g", { id: "routeLayer" }, svg);
    markRooms();
    drawRoute();
}

function markRooms() {
    const conn = new Set();
    if (ROUTE) ROUTE.legs.forEach((l, i) => {
        if (i > 0) conn.add(l.path[0]);
        if (i < ROUTE.legs.length - 1) conn.add(l.path[l.path.length - 1]);
    });
    document.querySelectorAll("#map .rm").forEach((g) => {
        g.classList.toggle("is-start", !!startRoom && g.dataset.id === startRoom.id);
        g.classList.toggle("is-dest", !!destination && g.dataset.id === destination.id);
        g.classList.toggle("is-conn", conn.has(g.dataset.id));
    });
}

function drawRoute() {
    const layer = $("routeLayer");
    if (!layer) return;
    layer.replaceChildren();
    if (!ROUTE) return;
    ROUTE.legs.forEach((leg, i) => {
        if (leg.floor !== viewFloor) return;
        const pts = leg.path.map(nodePoint);
        const door = (a, b) => [pts[b][0] + (pts[a][0] - pts[b][0]) * 0.4, pts[b][1] + (pts[a][1] - pts[b][1]) * 0.4];
        if (pts.length > 1) {
            pts[0] = door(0, 1);
            pts[pts.length - 1] = door(pts.length - 1, pts.length - 2);
        }
        const d = pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
        el("polyline", { points: d, class: "route-under" }, layer);
        el("polyline", { points: d, class: "route-line" }, layer);
        const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1];
        if (i === 0) {
            el("circle", { cx: sx, cy: sy, r: 10, class: "pulse" }, layer);
            el("circle", { cx: sx, cy: sy, r: 6, class: "dot-start" }, layer);
        } else {
            el("circle", { cx: sx, cy: sy, r: 7, class: "dot-conn" }, layer);
        }
        if (i === ROUTE.legs.length - 1) el("circle", { cx: ex, cy: ey, r: 7, class: "dot-end" }, layer);
        else el("circle", { cx: ex, cy: ey, r: 7, class: "dot-conn" }, layer);
    });
}

// ---------- floor tabs (optional: the guide switches floors by itself) ----------
function buildTabs() {
    const bar = $("floorbar");
    bar.replaceChildren();
    Object.keys(FLOOR_TABS).forEach((n) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = FLOOR_TABS[n];
        if (FLOORS[n]) b.addEventListener("click", () => switchFloor(Number(n)));
        else { b.disabled = true; b.title = "Coming soon"; }
        b.dataset.floor = n;
        bar.appendChild(b);
    });
    syncTabs();
}
function syncTabs() {
    document.querySelectorAll("#floorbar button").forEach((b) => {
        const on = Number(b.dataset.floor) === viewFloor;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
    });
}
function switchFloor(n) {
    if (!FLOORS[n]) return;
    const changed = viewFloor !== n;
    viewFloor = n;
    syncTabs();
    drawMap();
    if (changed) flashMap();
}
function flashMap() {                       // short highlight so the person notices the floor changed
    const w = $("mapWrap");
    w.classList.remove("flash");
    void w.offsetWidth;
    w.classList.add("flash");
}

// ---------- search with suggestions ----------
let timer = null, hits = [], active = -1;

function wingName(w) { return w === "left" ? "Left wing" : w === "right" ? "Right wing" : "Centre"; }

async function runSearch(q) {
    if (!q.trim()) { hideSuggestions(); return; }
    try {
        hits = await (await fetch("/api/search?q=" + encodeURIComponent(q))).json();
    } catch (e) {
        $("status").textContent = "Could not reach the server. Check your connection and try again.";
        return;
    }
    renderSuggestions();
}
function renderSuggestions() {
    const ul = $("suggestions");
    ul.replaceChildren();
    active = -1;
    if (!hits.length) {
        $("status").textContent = "No match found. Try a room number like CR 34, or words like lab, lift, washroom.";
        hideSuggestions();
        return;
    }
    $("status").textContent = "";
    hits.forEach((h, i) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.innerHTML = "<strong></strong><span></span>";
        li.firstChild.textContent = h.name;
        li.lastChild.textContent = h.floor_label + " · " + wingName(h.wing);
        li.addEventListener("mousedown", (e) => { e.preventDefault(); pick(i); });
        ul.appendChild(li);
    });
    ul.hidden = false;
    $("searchInput").setAttribute("aria-expanded", "true");
}
function hideSuggestions() {
    $("suggestions").hidden = true;
    $("searchInput").setAttribute("aria-expanded", "false");
}
function pick(i) {
    const h = hits[i];
    if (!h) return;
    hideSuggestions();
    chooseDestination(ROOMS[h.id]);
}
function moveActive(step) {
    const items = $("suggestions").children;
    if (!items.length) return;
    if (active >= 0) items[active].classList.remove("hl");
    active = (active + step + items.length) % items.length;
    items[active].classList.add("hl");
}

// ---------- scanned-QR starting point banner ----------
function updateStartBanner() {
    const on = startLocked && !!startRoom;
    $("startBanner").hidden = !on;
    if (on) $("startBannerName").textContent = startRoom.name + " (" + startRoom.floor_label + ")";
}

// ---------- destination -> start -> route ----------
function resetRoute() {
    ROUTE = null;
    GUIDE = [];
    STEP_TO_GUIDE = [];
    $("routeHead").hidden = true;
    $("guide").hidden = true;
    $("steps").replaceChildren();
    $("stepsTitle").hidden = true;
}

function chooseDestination(room) {
    destination = room;
    $("searchInput").value = room.name;
    $("status").textContent = "";
    resetRoute();
    if (startLocked && startRoom) {            // start already known from the QR code: no popup needed
        if (viewFloor !== startRoom.floor) switchFloor(startRoom.floor); else drawMap();
        getRoute();
        return;
    }
    startRoom = null;
    updateStartBanner();
    if (viewFloor !== room.floor) switchFloor(room.floor); else drawMap();
    openStartDialog();
}

// The start dialog lists landmarks from ALL floors, each tagged with its floor, so a new
// visitor does not have to know which floor they are on. Floor chips only narrow the list.
let dlgFloor = null;    // null = all floors (0 is the Ground floor)
function openStartDialog() {
    $("dlgSub").textContent = destination
        ? "Not sure which floor you are on? No problem. Type a room number you can see near you (like CR 34) or pick a landmark. We will show the shortest route to " + destination.name + "."
        : "Type a room number you can see near you (like CR 34) or pick a landmark. Then search where you want to go.";
    $("startFilter").value = "";
    dlgFloor = null;
    buildDlgTabs();
    renderStartOptions();
    const dlg = $("startDialog");
    if (!dlg.open) dlg.showModal();
    $("startFilter").focus();
}
function buildDlgTabs() {
    const bar = $("dlgFloors");
    bar.replaceChildren();
    const chips = [[null, "All floors"]].concat(Object.keys(FLOORS).map((n) => [Number(n), FLOOR_TABS[n]]));
    chips.forEach(([n, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.classList.toggle("on", n === dlgFloor);
        b.addEventListener("click", () => { dlgFloor = n; buildDlgTabs(); renderStartOptions(); });
        bar.appendChild(b);
    });
}

function landmarkButton(r) {
    const b = document.createElement("button");
    b.type = "button";
    const name = document.createElement("span");
    name.textContent = r.name;
    const tag = document.createElement("small");
    tag.className = "fl";
    tag.textContent = r.floor_label;
    b.append(name, tag);
    b.addEventListener("click", () => setStart(r));
    return b;
}

function renderStartOptions() {
    const f = norm($("startFilter").value.trim());
    const options = Object.values(ROOMS).filter((r) =>
        (dlgFloor === null || r.floor === dlgFloor) && !(destination && r.id === destination.id) && r.searchable !== false &&
        (!f || norm([r.name, r.category, r.floor_label].join("|")).includes(f)));

    const quick = $("quick");
    quick.replaceChildren();
    if (!f) {
        options.filter((r) => isMS(r) || (dlgFloor !== null && r.category === "lift")).sort((a, b) => a.floor - b.floor)
            .forEach((r) => quick.appendChild(landmarkButton(r)));
    }

    const list = $("startList");
    list.replaceChildren();
    Object.keys(FLOORS).map(Number).sort((a, b) => a - b).forEach((fl) => {
        [["centre", "Centre"], ["left", "Left wing"], ["right", "Right wing"]].forEach(([wing, title]) => {
            const group = options.filter((r) => r.floor === fl && r.wing === wing).sort((a, b) => (a.s || 0) - (b.s || 0));
            if (!group.length) return;
            const h = document.createElement("h4");
            h.textContent = FLOORS[fl].floor_label + " · " + title;
            list.appendChild(h);
            group.forEach((r) => list.appendChild(landmarkButton(r)));
        });
    });
    if (!options.length) list.textContent = "No landmark matches. Try another word, or choose All floors.";
}

function setStart(room) {
    startRoom = room;
    $("startDialog").close();
    if (!destination) {                        // picked from the banner before choosing a destination
        startLocked = true;
        updateStartBanner();
        switchFloor(room.floor);
        return;
    }
    startLocked = false;                       // a hand-picked start is asked again for the next search
    updateStartBanner();
    getRoute();
}

async function getRoute() {
    if (!startRoom || !destination) return;
    try {
        const r = await fetch("/api/route?from=" + encodeURIComponent(startRoom.id) + "&to=" + encodeURIComponent(destination.id));
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "route failed");
        showRoute(data);
    } catch (e) {
        $("status").textContent = "Could not find a route. Please pick another starting point.";
    }
}

// ---------- step-by-step guide: the map follows the steps ----------
const LABELS = { start: "Start", arrive: "New floor", change: "Change floor", end: "Arrived" };
let GUIDE = [], STEP_TO_GUIDE = [], gi = 0;

// One guide card per real action. "You will pass..." notes ride along as small hints, and the
// "you arrive on the 3rd floor" line is joined to the "climb the stairs" card.
function buildGuide(steps) {
    GUIDE = [];
    STEP_TO_GUIDE = [];
    steps.forEach((s) => {
        const last = GUIDE[GUIDE.length - 1];
        if (s.kind === "note" && last) last.hints.push(s.text);
        else if (s.kind === "arrive" && last && last.kind === "change") last.hints.push(s.text);
        else GUIDE.push({ kind: s.kind, text: s.text, floor: s.kind === "change" ? s.to_floor : s.floor, hints: [] });
        STEP_TO_GUIDE.push(GUIDE.length - 1);
    });
}

function renderJourney() {
    const box = $("journey");
    box.replaceChildren();
    const legs = ROUTE && ROUTE.legs ? ROUTE.legs : [];
    box.hidden = legs.length < 2;
    if (legs.length < 2) return;
    legs.forEach((leg, i) => {
        if (i > 0) {
            const a = document.createElement("span");
            a.className = "jn-arrow";
            a.textContent = leg.floor > legs[i - 1].floor ? "↑" : "↓";
            box.appendChild(a);
        }
        const first = ROOMS[leg.path[0]], last = ROOMS[leg.path[leg.path.length - 1]];
        const b = document.createElement("button");
        b.type = "button";
        b.className = "jn";
        b.dataset.floor = leg.floor;
        const t = document.createElement("strong");
        t.textContent = FLOORS[leg.floor].floor_label;
        const s = document.createElement("span");
        s.textContent = (first.short || first.name) + " → " + (last.short || last.name);
        b.append(t, s);
        b.addEventListener("click", () => {
            const k = GUIDE.findIndex((g) => g.floor === leg.floor);
            if (k >= 0) gotoStep(k);
        });
        box.appendChild(b);
    });
}

function renderGuide() {
    const g = GUIDE[gi];
    $("guideLabel").textContent = "Step " + (gi + 1) + " of " + GUIDE.length;
    $("guideFloor").textContent = FLOORS[g.floor].floor_label;
    $("guideText").textContent = g.text;
    const hints = $("guideHints");
    hints.replaceChildren();
    g.hints.forEach((h) => {
        const p = document.createElement("p");
        p.textContent = h;
        hints.appendChild(p);
    });
    $("guideCard").className = "guide-card " + g.kind;
    $("guidePrev").disabled = gi === 0;
    $("guideNext").disabled = gi === GUIDE.length - 1;
    document.querySelectorAll("#journey .jn").forEach((b) => b.classList.toggle("on", Number(b.dataset.floor) === g.floor));
    document.querySelectorAll("#steps li").forEach((li, i) => li.classList.toggle("now", STEP_TO_GUIDE[i] === gi));
}

function gotoStep(i) {
    if (!GUIDE.length) return;
    gi = Math.max(0, Math.min(GUIDE.length - 1, i));
    const g = GUIDE[gi];
    if (FLOORS[g.floor] && viewFloor !== g.floor) switchFloor(g.floor);   // the map follows the step
    renderGuide();
}

function showRoute(data) {
    ROUTE = data;
    $("fromName").textContent = startRoom.name + " (" + startRoom.floor_label + ")";
    $("toName").textContent = destination.name + " (" + destination.floor_label + ")";
    const via = $("via");
    if (data.via.length) {
        via.hidden = false;
        via.textContent = "Fastest: " + data.via.map((v) => v.name + (v.mode === "lift" ? " (lift)" : " (stairs)")).join(" then ");
    } else via.hidden = true;
    $("routeHead").hidden = false;

    buildGuide(data.steps);

    const ol = $("steps");
    ol.replaceChildren();
    data.steps.forEach((s, idx) => {
        const li = document.createElement("li");
        li.className = s.kind;
        if (LABELS[s.kind]) li.dataset.label = LABELS[s.kind] + " · " + FLOORS[s.kind === "change" ? s.to_floor : s.floor].floor_label;
        li.textContent = s.text;
        li.tabIndex = 0;
        li.title = "Show this step on the map";
        const go = () => { gotoStep(STEP_TO_GUIDE[idx]); $("guide").scrollIntoView({ behavior: "smooth", block: "start" }); };
        li.addEventListener("click", go);
        li.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
        ol.appendChild(li);
    });
    $("stepsTitle").hidden = false;

    $("guide").hidden = false;
    renderJourney();
    gi = 0;
    const firstFloor = GUIDE[0].floor;
    viewFloor = firstFloor;
    syncTabs();
    drawMap();
    renderGuide();
    $("guide").scrollIntoView({ behavior: "smooth", block: "start" });
}

function clearAll() {
    destination = null;
    if (!startLocked) startRoom = null;        // a QR start stays until the person changes it
    $("searchInput").value = "";
    $("status").textContent = "";
    resetRoute();
    updateStartBanner();
    drawMap();
    $("searchInput").focus();
}

// ---------- voice search ----------
function voiceSearch() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { $("status").textContent = "Voice search is not supported in this browser. Please type."; return; }
    const rec = new SR();
    rec.lang = "en-IN";
    rec.onresult = (e) => { $("searchInput").value = e.results[0][0].transcript; runSearch($("searchInput").value); };
    rec.onerror = () => { $("status").textContent = "Voice search failed. Please type instead."; };
    rec.start();
}

// ---------- start ----------
document.addEventListener("DOMContentLoaded", async () => {
    try {
        const data = await (await fetch("/api/floors")).json();
        data.floors.forEach((f) => {
            FLOORS[f.floor] = f;
            f.rooms.forEach((r) => (ROOMS[r.id] = Object.assign({}, r, { floor: f.floor, floor_label: f.floor_label })));
        });
    } catch (e) {
        $("status").textContent = "Could not load the floor data. Refresh the page.";
        return;
    }
    buildTabs();
    drawMap();

    const input = $("searchInput");
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => runSearch(input.value), 150); });
    input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); moveActive(1); }
        else if (e.key === "ArrowUp") { e.preventDefault(); moveActive(-1); }
        else if (e.key === "Enter") { e.preventDefault(); pick(active >= 0 ? active : 0); }
        else if (e.key === "Escape") hideSuggestions();
    });
    input.addEventListener("blur", hideSuggestions);
    $("voiceBtn").addEventListener("click", voiceSearch);
    $("chips").addEventListener("click", (e) => {
        const q = e.target.dataset && e.target.dataset.q;
        if (q) { input.value = q; runSearch(q); input.focus(); }
    });
    $("startFilter").addEventListener("input", renderStartOptions);
    $("changeStart").addEventListener("click", () => destination && openStartDialog());
    $("startBannerChange").addEventListener("click", openStartDialog);
    $("clearRoute").addEventListener("click", clearAll);
    $("guidePrev").addEventListener("click", () => gotoStep(gi - 1));
    $("guideNext").addEventListener("click", () => gotoStep(gi + 1));

    // QR links:  /?from=F2-MS                     (a QR at the stairs: start is known, ask only for the destination)
    //            /?to=F3-L-CL08                   (a room QR: destination is known, ask where you are)
    //            /?from=F2-MS&to=F3-L-CL08        (both known: show the route at once)
    const params = new URLSearchParams(location.search);
    const to = ROOMS[params.get("to")], from = ROOMS[params.get("from")];
    if (from) {
        startRoom = from;
        startLocked = true;
        updateStartBanner();
        switchFloor(from.floor);
    }
    if (to) {
        destination = to;
        input.value = to.name;
        if (!from) { switchFloor(to.floor); openStartDialog(); }
        else getRoute();
    }
});
