// Smart College Navigation - Kishkinda University
// Search -> "where are you now?" -> shortest route (Dijkstra on the server) -> map line + text steps

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";

let FLOOR = null;          // data from /api/floor
let ROOMS = {};            // id -> room
let destination = null;
let startRoom = null;

// ---------- schematic geometry (not to scale) ----------
const GEO = {
    left:  { pts: [[420, 520], [250, 170], [50, 470]],  ref: [250, 440] },
    right: { pts: [[580, 520], [750, 170], [950, 470]], ref: [750, 440] },
};
const MS_BOX = { x: 450, y: 508, w: 100, h: 48 };
const BAL_BOX = { x: 410, y: 566, w: 180, h: 46 };
const SLOT = 48, DEPTH = 52, HALF_CORR = 17;

function seg(wing, s) {
    const [p0, p1, p2] = GEO[wing].pts;
    const bend = FLOOR.bend_s, end = FLOOR.wing_end_s;
    return s <= bend ? [p0, p1, s / bend] : [p1, p2, (s - bend) / (end - bend)];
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
function roomCenter(room) {
    if (room.id === "F2-MS") return [MS_BOX.x + MS_BOX.w / 2, MS_BOX.y + MS_BOX.h / 2];
    if (room.id === "F2-BAL") return [BAL_BOX.x + BAL_BOX.w / 2, BAL_BOX.y + BAL_BOX.h / 2];
    const p = wingPoint(room.wing, room.s), n = innerNormal(room.wing, room.s);
    const k = (room.side === "inner" ? 1 : -1) * (HALF_CORR + DEPTH / 2 + 1);
    return [p[0] + n[0] * k, p[1] + n[1] * k];
}
function nodePoint(id) {
    if (ROOMS[id]) return roomCenter(ROOMS[id]);
    const [wing, s] = id.split("@");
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

// ---------- draw the floor ----------
function drawMap() {
    const svg = $("map");
    svg.replaceChildren();
    const base = el("g", {}, svg);

    ["left", "right"].forEach((wing) => {
        el("polyline", { points: GEO[wing].pts.map((p) => p.join(",")).join(" "), class: "corridor" }, base);
    });
    el("rect", { x: BAL_BOX.x, y: BAL_BOX.y, width: BAL_BOX.w, height: BAL_BOX.h, rx: 6, class: "balcony" }, base);
    const bt = el("text", { x: BAL_BOX.x + BAL_BOX.w / 2, y: BAL_BOX.y + BAL_BOX.h / 2 + 4, "text-anchor": "middle", class: "centre-label" }, base);
    bt.textContent = "Balcony";

    FLOOR.rooms.forEach((room) => {
        const [cx, cy] = roomCenter(room);
        const g = el("g", { class: "rm cat-" + room.category, "data-id": room.id, tabindex: 0, role: "button", "aria-label": room.name }, base);
        if (room.wing === "centre") {
            if (room.id === "F2-MS") {
                el("rect", { x: MS_BOX.x, y: MS_BOX.y, width: MS_BOX.w, height: MS_BOX.h, rx: 6 }, g);
                const t = el("text", { x: cx, y: cy + 4, "text-anchor": "middle", "font-size": 12 }, g);
                t.textContent = "Main Stairs";
            } else {
                el("rect", { x: BAL_BOX.x, y: BAL_BOX.y, width: BAL_BOX.w, height: BAL_BOX.h, rx: 6, class: "hit" }, g);
            }
        } else {
            let a = (Math.atan2(...wingDir(room.wing, room.s).reverse()) * 180) / Math.PI;
            if (a > 90) a -= 180;
            if (a < -90) a += 180;
            g.setAttribute("transform", `translate(${cx} ${cy}) rotate(${a})`);
            el("rect", { x: -SLOT / 2, y: -DEPTH / 2, width: SLOT, height: DEPTH, rx: 4 }, g);
            addLabel(g, room.short || room.name);
        }
        g.addEventListener("click", () => chooseDestination(room));
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); chooseDestination(room); } });
    });
    el("g", { id: "routeLayer" }, svg);
}

function markRooms() {
    document.querySelectorAll("#map .rm").forEach((g) => {
        g.classList.toggle("is-start", !!startRoom && g.dataset.id === startRoom.id);
        g.classList.toggle("is-dest", !!destination && g.dataset.id === destination.id);
    });
}

function drawRoute(path) {
    const layer = $("routeLayer");
    layer.replaceChildren();
    const pts = path.map(nodePoint);
    // keep the start/end dots near each room's door so the room label stays readable
    const toDoor = (i, j) => [pts[j][0] + (pts[i][0] - pts[j][0]) * 0.4, pts[j][1] + (pts[i][1] - pts[j][1]) * 0.4];
    pts[0] = toDoor(0, 1);
    pts[pts.length - 1] = toDoor(pts.length - 1, pts.length - 2);
    const d = pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
    el("polyline", { points: d, class: "route-under" }, layer);
    el("polyline", { points: d, class: "route-line" }, layer);
    const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1];
    el("circle", { cx: sx, cy: sy, r: 10, class: "pulse" }, layer);
    el("circle", { cx: sx, cy: sy, r: 6, class: "dot-start" }, layer);
    el("circle", { cx: ex, cy: ey, r: 7, class: "dot-end" }, layer);
}

// ---------- search with suggestions ----------
let timer = null, hits = [], active = -1;

function wingName(w) { return w === "left" ? "Left wing" : w === "right" ? "Right wing" : "Centre"; }

async function runSearch(q) {
    if (!q.trim()) { hideSuggestions(); return; }
    try {
        const r = await fetch("/api/search?q=" + encodeURIComponent(q));
        hits = await r.json();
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
        li.lastChild.textContent = wingName(h.wing);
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

// ---------- destination -> start -> route ----------
function chooseDestination(room) {
    destination = room;
    startRoom = null;
    $("searchInput").value = room.name;
    $("status").textContent = "";
    $("steps").replaceChildren();
    $("stepsTitle").hidden = true;
    $("routeLayer").replaceChildren();
    markRooms();
    openStartDialog();
}

function openStartDialog() {
    $("dlgSub").textContent = "Pick the landmark closest to you. We will show the shortest route to " + destination.name + ".";
    $("startFilter").value = "";
    renderStartOptions("");
    const dlg = $("startDialog");
    if (!dlg.open) dlg.showModal();
    $("startFilter").focus();
}

function renderStartOptions(filter) {
    const f = filter.trim().toLowerCase().replace(/\s+/g, "");
    const options = FLOOR.rooms.filter((r) => r.id !== destination.id &&
        (!f || (r.name + r.category).toLowerCase().replace(/\s+/g, "").includes(f)));

    const quick = $("quick");
    quick.replaceChildren();
    if (!f) {
        ["F2-MS", "F2-L-LIFT1", "F2-R-LIFT2", "F2-L-LIFT3", "F2-R-LIFT4"].forEach((id) => {
            if (id === destination.id) return;
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = ROOMS[id].name;
            b.addEventListener("click", () => setStart(ROOMS[id]));
            quick.appendChild(b);
        });
    }

    const list = $("startList");
    list.replaceChildren();
    [["centre", "Centre"], ["left", "Left wing"], ["right", "Right wing"]].forEach(([wing, title]) => {
        const group = options.filter((r) => r.wing === wing).sort((a, b) => (a.s || 0) - (b.s || 0));
        if (!group.length) return;
        const h = document.createElement("h4");
        h.textContent = title;
        list.appendChild(h);
        group.forEach((r) => {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = r.name;
            b.addEventListener("click", () => setStart(r));
            list.appendChild(b);
        });
    });
    if (!options.length) list.textContent = "No landmark matches. Try another word.";
}

function setStart(room) {
    startRoom = room;
    $("startDialog").close();
    getRoute();
}

async function getRoute() {
    if (!startRoom || !destination) return;
    markRooms();
    try {
        const r = await fetch("/api/route?from=" + encodeURIComponent(startRoom.id) + "&to=" + encodeURIComponent(destination.id));
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "route failed");
        showRoute(data);
    } catch (e) {
        $("status").textContent = "Could not find a route. Please pick another starting point.";
    }
}

function showRoute(data) {
    $("fromName").textContent = startRoom.name;
    $("toName").textContent = destination.name;
    $("routeHead").hidden = false;
    drawRoute(data.path);

    const ol = $("steps");
    ol.replaceChildren();
    data.steps.forEach((text, i) => {
        const li = document.createElement("li");
        li.textContent = text;
        if (i === 0) li.className = "first";
        else if (i === data.steps.length - 1) li.className = "last";
        else if (/^(You will pass|The corridor bends)/.test(text)) li.className = "note";
        ol.appendChild(li);
    });
    $("stepsTitle").hidden = false;
    $("map").scrollIntoView({ behavior: "smooth", block: "center" });
}

function clearAll() {
    destination = startRoom = null;
    $("searchInput").value = "";
    $("status").textContent = "";
    $("routeHead").hidden = true;
    $("steps").replaceChildren();
    $("stepsTitle").hidden = true;
    $("routeLayer").replaceChildren();
    markRooms();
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
        FLOOR = await (await fetch("/api/floor")).json();
    } catch (e) {
        $("status").textContent = "Could not load the floor data. Refresh the page.";
        return;
    }
    FLOOR.rooms.forEach((r) => (ROOMS[r.id] = r));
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
    $("startFilter").addEventListener("input", (e) => renderStartOptions(e.target.value));
    $("changeStart").addEventListener("click", () => destination && openStartDialog());
    $("clearRoute").addEventListener("click", clearAll);

    // Room/door QR codes can open e.g.  /?to=F2-L-EEE1  or  /?from=F2-MS&to=F2-L-EEE1
    const params = new URLSearchParams(location.search);
    const to = ROOMS[params.get("to")], from = ROOMS[params.get("from")];
    if (to) {
        destination = to;
        $("searchInput").value = to.name;
        markRooms();
        if (from) { startRoom = from; getRoute(); } else openStartDialog();
    }
});