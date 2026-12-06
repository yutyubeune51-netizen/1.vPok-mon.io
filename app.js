/*
 * Pokémon GPS Trainer - app.js
 * 모바일 우선 Three.js + 실제 GPS 지도 프로토타입
 *
 * 사용법:
 * 1) HTML에 <div id="app"></div>를 넣습니다.
 * 2) 아래 스크립트를 <script type="module" src="./app.js"></script>로 불러옵니다.
 * 3) HTTPS 또는 localhost에서 실행하고 위치 권한을 허용합니다.
 *
 * 외부 서비스: OpenStreetMap 타일, Leaflet, Three.js, PokeAPI
 */

const CONFIG = {
  pokemonCount: 1025,
  spawnRadiusMeters: 1200,
  spawnRefreshMs: 45000,
  captureRadiusMeters: 180,
  maxVisibleSpawns: 5,
  storageKey: "gps-pokemon-trainer-v1",
};

const state = {
  position: null,
  map: null,
  playerMarker: null,
  spawnMarkers: new Map(),
  spawns: [],
  pokedex: new Map(),
  caught: loadCaught(),
  busy: false,
  lastSpawnAt: 0,
  scene: null,
  camera: null,
  renderer: null,
  animationId: null,
};

const $ = (selector) => document.querySelector(selector);

function loadCaught() {
  try {
    const raw = localStorage.getItem(CONFIG.storageKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCaught() {
  localStorage.setItem(CONFIG.storageKey, JSON.stringify(state.caught));
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function setStatus(message, type = "info") {
  const el = $("#status");
  if (!el) return;
  el.textContent = message;
  el.dataset.type = type;
}

function injectStyles() {
  if ($("#pokemon-gps-styles")) return;
  const style = document.createElement("style");
  style.id = "pokemon-gps-styles";
  style.textContent = `
    *{box-sizing:border-box}
    body{margin:0;background:#101827;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif}
    #app{min-height:100dvh;max-width:760px;margin:0 auto;padding:14px}
    .pg-header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}
    .pg-title{font-size:21px;font-weight:900;margin:0}
    .pg-sub{font-size:12px;color:#aab7ca;margin-top:3px}
    .pg-stats{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
    .pg-stat{background:#1e293b;border:1px solid #334155;border-radius:12px;padding:8px 11px;font-size:13px}
    .pg-card{background:#1e293b;border:1px solid #334155;border-radius:16px;padding:12px;margin:10px 0}
    #map{height:42dvh;min-height:280px;border-radius:16px;overflow:hidden;background:#263449}
    .pg-actions{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
    .pg-btn{border:0;border-radius:12px;padding:12px 15px;background:#2563eb;color:white;font-weight:800;font-size:14px;cursor:pointer}
    .pg-btn:disabled{opacity:.45;cursor:not-allowed}
    .pg-btn.secondary{background:#475569}
    .pg-btn.green{background:#059669}
    #status{font-size:13px;color:#cbd5e1;min-height:20px;margin:8px 2px}
    #status[data-type="error"]{color:#fca5a5}
    #status[data-type="success"]{color:#86efac}
    .pg-section-title{font-size:17px;font-weight:900;margin:16px 0 8px}
    .pg-spawns{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
    .pg-pokemon{background:#263449;border:1px solid #475569;border-radius:14px;padding:10px;text-align:center}
    .pg-pokemon img{width:92px;height:92px;image-rendering:auto}
    .pg-pokemon strong{display:block;text-transform:capitalize}
    .pg-pokemon small{color:#b6c4d8}
    .pg-dex{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:7px;max-height:340px;overflow:auto}
    .pg-dex-item{background:#263449;border-radius:10px;padding:7px;text-align:center;font-size:11px}
    .pg-dex-item img{width:58px;height:58px;display:block;margin:auto}
    .pg-dex-item.missing{opacity:.35;filter:grayscale(1)}
    #capture-modal{position:fixed;inset:0;background:#000b;display:none;place-items:center;padding:18px;z-index:9999}
    #capture-modal.open{display:grid}
    .pg-modal{width:min(100%,360px);background:#172235;border:1px solid #475569;border-radius:20px;padding:18px;text-align:center}
    #three-capture{height:130px}
    @media(min-width:650px){#map{height:430px}}
  `;
  document.head.append(style);
}

function renderShell() {
  const root = $("#app") || document.body.appendChild(Object.assign(document.createElement("main"), { id: "app" }));
  root.innerHTML = `
    <header class="pg-header">
      <div><h1 class="pg-title">GPS 포켓몬 트레이너</h1><div class="pg-sub">현실 세계를 탐험하고 포켓몬을 포획하세요</div></div>
      <button class="pg-btn secondary" id="refresh-btn">새로고침</button>
    </header>
    <div class="pg-stats">
      <div class="pg-stat">포획 <b id="caught-count">0</b> / 1025</div>
      <div class="pg-stat">도감 완성도 <b id="dex-percent">0%</b></div>
      <div class="pg-stat">트레이너 XP <b id="xp">0</b></div>
    </div>
    <div id="map" aria-label="실제 위치 지도"></div>
    <div class="pg-actions">
      <button class="pg-btn" id="locate-btn">내 위치 찾기</button>
      <button class="pg-btn green" id="spawn-btn">주변 탐색</button>
      <button class="pg-btn secondary" id="dex-btn">도감 보기</button>
    </div>
    <div id="status" role="status">지도를 불러오는 중입니다.</div>
    <section class="pg-card">
      <div class="pg-section-title">주변에 나타난 포켓몬</div>
      <div class="pg-spawns" id="spawn-list"><div>GPS 위치를 확인하고 있습니다.</div></div>
    </section>
    <section class="pg-card" id="dex-section">
      <div class="pg-section-title">포켓몬 도감 (1–1025)</div>
      <div class="pg-dex" id="dex-list"></div>
    </section>
    <div id="capture-modal">
      <div class="pg-modal">
        <div id="three-capture"></div>
        <h2 id="capture-name">포켓몬</h2>
        <p id="capture-message">몬스터볼을 던져보세요!</p>
        <button class="pg-btn green" id="throw-ball-btn">몬스터볼 던지기</button>
        <button class="pg-btn secondary" id="close-modal-btn">닫기</button>
      </div>
    </div>
  `;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = [...document.scripts].find((s) => s.src === src);
    if (existing) {
      if (existing.dataset.loaded === "true") return resolve();
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", reject, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => { script.dataset.loaded = "true"; resolve(); };
    script.onerror = () => reject(new Error(`스크립트를 불러오지 못했습니다: ${src}`));
    document.head.append(script);
  });
}

async function loadLeaflet() {
  if (window.L) return;
  if (!$("#leaflet-css")) {
    const css = document.createElement("link");
    css.id = "leaflet-css";
    css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.append(css);
  }
  await loadScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js");
}

async function initMap() {
  await loadLeaflet();
  state.map = L.map("map", { zoomControl: false }).setView([37.5665, 126.9780], 15);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(state.map);
  L.control.zoom({ position: "bottomright" }).addTo(state.map);
}

function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("이 브라우저는 GPS 위치 기능을 지원하지 않습니다."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      (error) => {
        const messages = {
          1: "위치 권한이 거부되었습니다. 브라우저 설정에서 위치 권한을 허용해주세요.",
          2: "현재 위치를 확인할 수 없습니다. GPS를 켜고 다시 시도해주세요.",
          3: "위치 확인 시간이 초과되었습니다. 다시 시도해주세요.",
        };
        reject(new Error(messages[error.code] || "GPS 위치 확인에 실패했습니다."));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  });
}

async function locatePlayer() {
  setStatus("GPS 위치를 확인하고 있습니다…");
  try {
    const position = await getCurrentPosition();
    state.position = {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
    };
    const point = [state.position.lat, state.position.lng];
    state.map.setView(point, 17);
    if (state.playerMarker) state.map.removeLayer(state.playerMarker);
    state.playerMarker = L.circleMarker(point, {
      radius: 9, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1,
    }).addTo(state.map).bindPopup("현재 내 위치");
    setStatus(`현재 위치 확인 완료 (오차 약 ${Math.round(state.position.accuracy)}m)`, "success");
    await refreshSpawns();
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function randomPointAround(lat, lng, radiusMeters) {
  const distance = Math.sqrt(Math.random()) * radiusMeters;
  const bearing = Math.random() * Math.PI * 2;
  const north = distance * Math.cos(bearing);
  const east = distance * Math.sin(bearing);
  const newLat = lat + north / 111320;
  const newLng = lng + east / (111320 * Math.cos(lat * Math.PI / 180));
  return { lat: newLat, lng: newLng };
}

function distanceMeters(a, b) {
  const toRad = (v) => v * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

async function getPokemon(id) {
  if (state.pokedex.has(id)) return state.pokedex.get(id);
  const response = await fetch(`https://pokeapi.co/api/v2/pokemon/${id}`);
  if (!response.ok) throw new Error(`포켓몬 데이터 ${id}번을 불러오지 못했습니다.`);
  const data = await response.json();
  const pokemon = {
    id: data.id,
    name: data.name,
    image: data.sprites.other?.["official-artwork"]?.front_default
      || data.sprites.front_default
      || "",
  };
  state.pokedex.set(id, pokemon);
  return pokemon;
}

async function refreshSpawns() {
  if (!state.position) {
    setStatus("먼저 내 위치 찾기를 눌러 GPS를 확인해주세요.");
    return;
  }
  setStatus("주변 포켓몬을 탐색하고 있습니다…");
  const ids = new Set();
  while (ids.size < CONFIG.maxVisibleSpawns) {
    ids.add(1 + Math.floor(Math.random() * CONFIG.pokemonCount));
  }
  try {
    const spawns = await Promise.all([...ids].map(async (id) => ({
      ...(await getPokemon(id)),
      ...randomPointAround(state.position.lat, state.position.lng, CONFIG.spawnRadiusMeters),
    })));
    state.spawns = spawns;
    renderSpawns();
    renderSpawnMarkers();
    state.lastSpawnAt = Date.now();
    setStatus("주변 탐색 완료! 포켓몬을 선택해 포획을 시도하세요.", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function renderSpawnMarkers() {
  for (const marker of state.spawnMarkers.values()) state.map.removeLayer(marker);
  state.spawnMarkers.clear();
  state.spawns.forEach((pokemon) => {
    const marker = L.marker([pokemon.lat, pokemon.lng]).addTo(state.map);
    marker.bindPopup(`<b>#${pokemon.id} ${escapeHtml(pokemon.name)}</b><br>포켓몬 선택 후 포획`);
    marker.on("click", () => openCapture(pokemon.id));
    state.spawnMarkers.set(pokemon.id, marker);
  });
}

function renderSpawns() {
  const list = $("#spawn-list");
  if (!state.spawns.length) {
    list.innerHTML = "<div>아직 출현한 포켓몬이 없습니다.</div>";
    return;
  }
  list.innerHTML = state.spawns.map((p) => `
    <article class="pg-pokemon">
      ${p.image ? `<img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy">` : ""}
      <strong>#${p.id} ${escapeHtml(p.name)}</strong>
      <small>현재 위치 주변</small><br>
      <button class="pg-btn green" data-catch="${p.id}" style="margin-top:8px;padding:9px 12px">포획하기</button>
    </article>
  `).join("");
  list.querySelectorAll("[data-catch]").forEach((button) => {
    button.addEventListener("click", () => openCapture(Number(button.dataset.catch)));
  });
}

async function openCapture(id) {
  const pokemon = state.spawns.find((p) => p.id === id) || await getPokemon(id);
  state.activePokemon = pokemon;
  $("#capture-name").textContent = `#${pokemon.id} ${pokemon.name}`;
  $("#capture-message").textContent = "몬스터볼을 던져 포획을 시도하세요!";
  $("#capture-modal").classList.add("open");
  $("#throw-ball-btn").disabled = false;
  initThreeBall();
}

async function initThreeBall() {
  const container = $("#three-capture");
  if (!container) return;
  try {
    const THREE = await import("https://unpkg.com/three@0.160.0/build/three.module.js");
    if (state.renderer) {
      state.renderer.dispose();
      container.innerHTML = "";
    }
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, container.clientWidth / 130, 0.1, 100);
    camera.position.z = 4;
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 280, 130);
    container.appendChild(renderer.domElement);
    const ball = new THREE.Group();
    const top = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 }),
    );
    const bottom = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }),
    );
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.8, 0.075, 12, 48),
      new THREE.MeshStandardMaterial({ color: 0x1f2937 }),
    );
    const button = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.12, 32),
      new THREE.MeshStandardMaterial({ color: 0xffffff }),
    );
    button.rotation.x = Math.PI / 2;
    button.position.z = 0.78;
    ball.add(top, bottom, band, button);
    scene.add(ball, new THREE.HemisphereLight(0xffffff, 0x64748b, 2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(2, 3, 4);
    scene.add(light);
    state.scene = scene;
    state.camera = camera;
    state.renderer = renderer;
    const animate = () => {
      if (!state.renderer || !container.isConnected) return;
      ball.rotation.y += 0.012;
      renderer.render(scene, camera);
      state.animationId = requestAnimationFrame(animate);
    };
    animate();
  } catch (error) {
    container.textContent = "● 몬스터볼";
    console.warn("Three.js 연출을 불러오지 못했습니다.", error);
  }
}

async function throwBall() {
  const pokemon = state.activePokemon;
  if (!pokemon || state.busy) return;
  state.busy = true;
  $("#throw-ball-btn").disabled = true;
  $("#capture-message").textContent = "몬스터볼을 던졌습니다…";
  if (state.scene) {
    const ball = state.scene.children.find((child) => child.type === "Group");
    if (ball) ball.rotation.x += Math.PI * 2;
  }
  await new Promise((resolve) => setTimeout(resolve, 900));
  const chance = Math.min(0.92, 0.58 + (pokemon.id % 7) * 0.045);
  if (Math.random() < chance) {
    const alreadyCaught = Boolean(state.caught[pokemon.id]);
    state.caught[pokemon.id] = {
      id: pokemon.id,
      name: pokemon.name,
      image: pokemon.image,
      caughtAt: new Date().toISOString(),
    };
    saveCaught();
    $("#capture-message").textContent = alreadyCaught
      ? `${pokemon.name}을(를) 다시 만났습니다! 도감 기록을 확인하세요.`
      : `${pokemon.name} 포획 성공! XP를 획득했습니다.`;
    if (!alreadyCaught) {
      state.caught.xp = (state.caught.xp || 0) + 25;
    }
    saveCaught();
    state.spawns = state.spawns.filter((p) => p.id !== pokemon.id);
    renderSpawns();
    renderSpawnMarkers();
    renderStats();
    renderDex();
  } else {
    $("#capture-message").textContent = `${pokemon.name}이(가) 몬스터볼에서 빠져나왔습니다. 다시 시도해보세요!`;
  }
  $("#throw-ball-btn").disabled = false;
  state.busy = false;
}

function renderStats() {
  const caughtCount = Object.keys(state.caught).filter((key) => /^\d+$/.test(key)).length;
  $("#caught-count").textContent = caughtCount;
  $("#dex-percent").textContent = `${(caughtCount / CONFIG.pokemonCount * 100).toFixed(1)}%`;
  $("#xp").textContent = state.caught.xp || 0;
}

async function renderDex() {
  const dex = $("#dex-list");
  if (!dex) return;
  dex.innerHTML = "<div>도감 데이터를 불러오는 중…</div>";
  // 전체 1,025종의 이름과 이미지는 필요할 때 API에서 가져옵니다.
  const entries = [];
  for (let id = 1; id <= CONFIG.pokemonCount; id++) {
    const caught = state.caught[id];
    entries.push(caught
      ? `<div class="pg-dex-item"><img src="${escapeHtml(caught.image || "")}" alt=""><b>#${id}</b><br>${escapeHtml(caught.name)}</div>`
      : `<div class="pg-dex-item missing"><b>#${id}</b><br>미발견</div>`);
  }
  dex.innerHTML = entries.join("");
}

function bindEvents() {
  $("#locate-btn").addEventListener("click", locatePlayer);
  $("#spawn-btn").addEventListener("click", refreshSpawns);
  $("#refresh-btn").addEventListener("click", refreshSpawns);
  $("#dex-btn").addEventListener("click", () => $("#dex-section").scrollIntoView({ behavior: "smooth" }));
  $("#throw-ball-btn").addEventListener("click", throwBall);
  $("#close-modal-btn").addEventListener("click", () => {
    $("#capture-modal").classList.remove("open");
    if (state.animationId) cancelAnimationFrame(state.animationId);
    state.animationId = null;
  });
}

async function start() {
  injectStyles();
  renderShell();
  bindEvents();
  renderStats();
  await renderDex();
  try {
    await initMap();
    await locatePlayer();
  } catch (error) {
    setStatus(`지도 초기화 실패: ${error.message}`, "error");
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
