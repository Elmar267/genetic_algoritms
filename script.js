// EVOLUTION LAB — Vanilla JavaScript genetik alqoritm simulyasiyası (optimallaşdırılmış versiya)
"use strict";

const $ = (id) => document.getElementById(id);
const canvas = $("worldCanvas");
const ctx = canvas.getContext("2d");
const fitnessCanvas = $("fitnessChart");
const populationCanvas = $("populationChart");
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Konfiqurasiya
// ---------------------------------------------------------------------------
const CONFIG = {
  generationTime: 30,   // bir nəslin müddəti (simulyasiya saniyəsi)
  maxStep: 1 / 60,      // fizika addımı: yüksək sürətdə qidanın "üstündən keçmə" problemini aradan qaldırır
  maxFrameDt: 0.05,     // bir kadrda maksimum real vaxt (tab gizlənəndə sıçrayışın qarşısını alır)
  startEnergy: 90,
  maxEnergy: 150,
  foodEnergy: 30,
  foodSpawnRate: 1.0,  // saniyədə foodTarget × rate qida yaranır (limitə qədər)
  foodLife: 8,         // qidanın orta ömrü (saniyə)
  dangerDamage: 22,     // təhlükə zonasında saniyədə enerji itkisi (böyük bədən daha az itirir)
  pixelsPerSpeed: 32,   // speed geni = 1 → 32 px/s
  minSurvivors: 3,      // bundan az canlı qalsa, nəsil vaxtından əvvəl bitir
  tournamentSize: 5,    // 3 → 5: güclü seleksiya təzyiqi, nəsillər arası fərq daha aydın görünür
  eliteCount: 2,
  parentShare: 0.5,     // yalnız ən yaxşı 50% valideyn ola bilər (zəiflər nəsil vermir)
  mutationSigma: 0.2,   // mutasiya addımı = genin diapazonunun 20%-i (əvvəl 10%) — dəyişiklik hiss olunur
  maxGenerations: 10,   // 10-cu nəsil bitəndə simulyasiya dayanır və nəticə göstərilir
  historyLength: 40,
  uiInterval: 0.1       // DOM saniyədə 10 dəfə yenilənir, hər kadrda yox
};

const GENES = {
  speed:      { min: 0.5,  max: 3.2, label: "Sürət",               fmt: (v) => v.toFixed(2) },
  vision:     { min: 25,   max: 140,  label: "Görmə məsafəsi",      fmt: (v) => `${Math.round(v)} px` },
  efficiency: { min: 0.45, max: 1.8, label: "Enerji səmərəliliyi", fmt: (v) => v.toFixed(2) },
  size:       { min: 3,    max: 8,   init: [3.5, 6.5], label: "Bədən ölçüsü",        fmt: (v) => v.toFixed(1) }
};
const GENE_KEYS = Object.keys(GENES);

const biomeColors = {
  forest: { bg: "#0a2119", grid: "#173b2b", glow: "#1c5437", food: "#f4d77e" },
  desert: { bg: "#241c12", grid: "#4a3520", glow: "#65441f", food: "#ffd18a" },
  ice:    { bg: "#10202a", grid: "#244354", glow: "#28576a", food: "#b7edff" }
};

const state = {
  running: false, generation: 1,
  creatures: [],   // canlı orqanizmlər
  fallen: [],      // bu nəsildə ölənlər — seleksiyada nəzərə alınır
  foods: [], dangers: [],
  historyAvg: [], historyBest: [], historyPop: [],
  selectedId: null,
  mutation: 15, foodTarget: 45, populationSize: 30, dangerLevel: 2,
  speed: 2, biome: "forest",
  lastTime: 0, elapsed: 0, tick: 0, nextId: 1,
  foodAcc: 0, uiTimer: 0, pulse: 0,
  width: 0, height: 0, dpr: 1,
  finished: false,     // 10 nəsil tamamlandı
  bestEver: null,      // bütün nəsillər üzrə ən ideal canlı
  prevGeneAvg: null,   // əvvəlki nəslin orta genləri (fərqi göstərmək üçün)
  firstGeneAvg: null, prevAvgFitness: null
};

// ---------------------------------------------------------------------------
// Köməkçi funksiyalar
// ---------------------------------------------------------------------------
const random = (min, max) => Math.random() * (max - min) + min;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };

function gaussian() {
  // Box–Muller: standart normal paylanma
  let u = 0;
  while (u === 0) u = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * Math.random());
}
function randomPos(margin) {
  const { width: w, height: h } = state;
  return {
    x: random(margin, Math.max(margin + 1, w - margin)),
    y: random(margin, Math.max(margin + 1, h - margin))
  };
}
function makeFood(x, y, r = random(2, 3.4)) {
  if (x === undefined) {
    // Təsadüfi qida təhlükə zonalarının içində yaranmır
    for (let tries = 0; tries < 8; tries++) {
      ({ x, y } = randomPos(12));
      if (!state.dangers.some((d) => dist2(x, y, d.x, d.y) < (d.r + 30) * (d.r + 30))) break;
    }
  }
  // Qidanın ömrü var: yeyilməyən qida çürüyür və limiti "tıxamır"
  return { x, y, r, energy: CONFIG.foodEnergy, life: random(CONFIG.foodLife * 0.6, CONFIG.foodLife * 1.4) };
}
function formatTime(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}
const pad3 = (n) => String(n).padStart(3, "0");
function setEvent(message) { $("eventText").textContent = message; }

// ---------------------------------------------------------------------------
// Canlılar və genlər
// ---------------------------------------------------------------------------
function randomGenes() {
  const g = {};
  for (const k of GENE_KEYS) g[k] = random(GENES[k].min, GENES[k].max); // tam diapazon — seleksiyaya iş qalır
  return g;
}
function norm(k, v) { return (v - GENES[k].min) / (GENES[k].max - GENES[k].min); }
function geneColor(g) {
  const hue = Math.round(95 + norm("speed", g.speed) * 110 + norm("vision", g.vision) * 60) % 360;
  const light = Math.round(58 + norm("efficiency", g.efficiency) * 16);
  return `hsl(${hue}, 75%, ${light}%)`;
}

/**
 * Metabolizm — genlər arasında real "trade-off" yaradır:
 *  • sürət və bədən kvadratik enerji xərcləyir, görmə xətti xərcləyir;
 *  • səmərəlilik sərfiyyatı azaldır, amma özünün də baxım xərci var.
 * Beləliklə heç bir gen sadəcə "maksimuma qalxmır", optimum seçilmə ilə tapılır.
 */
function drainRate(g) {
  const move = 1.0 * g.speed * g.speed * g.speed; // kubik: sürət yarışı özünü məhdudlaşdırır
  const sense = 0.03 * g.vision;
  const body = 0.1 * g.size * g.size;
  const upkeep = 2.0 * g.efficiency * g.efficiency;
  return (4 + move + sense + body) / g.efficiency + upkeep;
}

function makeCreature(genes = randomGenes()) {
  const p = randomPos(25);
  const g = { ...genes };
  return {
    id: state.nextId++, x: p.x, y: p.y,
    angle: random(0, TAU),
    energy: CONFIG.startEnergy * random(0.9, 1.1),
    age: 0, foodEaten: 0, fitness: 0, alive: true,
    genes: g, drain: drainRate(g), color: geneColor(g)
  };
}
function fitnessOf(c) {
  // Qida əsas meyardır; yaşam müddəti və qalan enerji əlavə xal verir.
  return c.foodEaten * 10 + c.age * 0.5 + Math.max(0, c.energy) * 0.1;
}
function createPopulation(count) {
  state.creatures = [];
  state.fallen = [];
  state.nextId = 1;
  for (let i = 0; i < count; i++) state.creatures.push(makeCreature());
}
function createFood(count) {
  state.foods = [];
  for (let i = 0; i < count; i++) state.foods.push(makeFood());
}
function createDangers() {
  // İstifadəçinin Shift+klik ilə yaratdığı təhlükələr saxlanılır.
  const userDangers = state.dangers.filter((d) => d.user);
  const auto = [];
  for (let i = 0; i < state.dangerLevel; i++) {
    const p = randomPos(35);
    auto.push({ x: p.x, y: p.y, r: random(13, 20), phase: random(0, 6), user: false });
  }
  state.dangers = auto.concat(userDangers);
}

// ---------------------------------------------------------------------------
// Simulyasiya
// ---------------------------------------------------------------------------
function moveCreature(c, dt) {
  const g = c.genes;
  const { width: w, height: h } = state;
  c.age += dt;
  c.energy -= c.drain * dt;

  // Ən yaxın qidanı tap (kvadrat məsafə — Math.hypot/sqrt yoxdur)
  const foods = state.foods;
  let target = -1, best = g.vision * g.vision;
  for (let i = 0; i < foods.length; i++) {
    const d = dist2(c.x, c.y, foods[i].x, foods[i].y);
    if (d < best) { best = d; target = i; }
  }

  // Yemək: eyni dövrədə tapılan qida istifadə olunur (ikinci axtarış yoxdur)
  if (target !== -1) {
    const f = foods[target];
    const eatR = g.size + f.r + 2;
    if (best <= eatR * eatR) {
      c.energy = Math.min(CONFIG.maxEnergy, c.energy + f.energy);
      c.foodEaten++;
      foods[target] = foods[foods.length - 1]; // O(1) silmə
      foods.pop();
      target = -1;
    }
  }

  if (target !== -1) {
    c.angle = Math.atan2(foods[target].y - c.y, foods[target].x - c.x);
  } else {
    c.angle += random(-1, 1) * 0.9 * Math.sqrt(dt); // vaxtdan asılı təsadüfi gəzinti
  }

  // Təhlükədən qaçış və zərər
  let inDanger = false;
  for (const d of state.dangers) {
    const dd = dist2(c.x, c.y, d.x, d.y);
    const flee = d.r + 28;
    if (dd < flee * flee) {
      c.angle = Math.atan2(c.y - d.y, c.x - d.x);
      const hit = d.r + g.size;
      if (dd < hit * hit) inDanger = true;
    }
  }
  if (inDanger) c.energy -= CONFIG.dangerDamage * (5 / g.size) * dt;

  const v = g.speed * CONFIG.pixelsPerSpeed * dt;
  c.x += Math.cos(c.angle) * v;
  c.y += Math.sin(c.angle) * v;
  if (c.x < 8 || c.x > w - 8) { c.angle = Math.PI - c.angle; c.x = clamp(c.x, 8, w - 8); }
  if (c.y < 8 || c.y > h - 8) { c.angle = -c.angle; c.y = clamp(c.y, 8, h - 8); }

  if (c.energy <= 0) { c.energy = 0; c.alive = false; }
}

function step(dt) {
  if (state.finished) return;
  state.tick += dt;
  const list = state.creatures;
  let j = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    moveCreature(c, dt);
    if (c.alive) list[j++] = c;
    else { c.fitness = fitnessOf(c); state.fallen.push(c); }
  }
  list.length = j; // massivi yenidən yaratmadan ölüləri çıxarır

  // Köhnə qida çürüyür
  const foods = state.foods;
  for (let i = foods.length - 1; i >= 0; i--) {
    if ((foods[i].life -= dt) <= 0) { foods[i] = foods[foods.length - 1]; foods.pop(); }
  }
  // Qida bərpası — akkumulyator ilə, kadr sürətindən asılı deyil
  state.foodAcc += state.foodTarget * CONFIG.foodSpawnRate * dt;
  while (state.foodAcc >= 1) {
    state.foodAcc -= 1;
    if (state.foods.length < state.foodTarget) state.foods.push(makeFood());
  }

  if (list.length < CONFIG.minSurvivors || state.tick >= CONFIG.generationTime) nextGeneration();
}

function update(dt) {
  // Böyük dt kiçik addımlara bölünür → sürət 5x-də də toqquşmalar dəqiq qalır
  const n = Math.max(1, Math.ceil(dt / CONFIG.maxStep));
  const h = dt / n;
  for (let i = 0; i < n && !state.finished; i++) step(h);
}

// ---------------------------------------------------------------------------
// Genetik alqoritm
// ---------------------------------------------------------------------------
function generationPool() { return state.creatures.concat(state.fallen); }

function getStats() {
  const pool = generationPool();
  if (!pool.length) return { avg: 0, best: 0, alive: 0 };
  let sum = 0, best = 0;
  for (const c of pool) {
    const f = c.alive ? fitnessOf(c) : c.fitness;
    sum += f;
    if (f > best) best = f;
  }
  return { avg: sum / pool.length, best, alive: state.creatures.length };
}

function tournament(pool) {
  // Turnir seleksiyası: k təsadüfi canlıdan ən uyğunu seçilir
  let winner = pool[(Math.random() * pool.length) | 0];
  for (let i = 1; i < CONFIG.tournamentSize; i++) {
    const rival = pool[(Math.random() * pool.length) | 0];
    if (rival.fitness > winner.fitness) winner = rival;
  }
  return winner;
}
function crossover(a, b) {
  // Uniform crossover + bəzən iki valideyn arasında qarışıq (blend) dəyər
  const child = {};
  for (const k of GENE_KEYS) {
    const x = a.genes[k], y = b.genes[k], r = Math.random();
    child[k] = r < 0.4 ? x : r < 0.8 ? y : x + (y - x) * Math.random();
  }
  return child;
}
function mutate(genes) {
  const rate = state.mutation / 100;
  const out = {};
  for (const k of GENE_KEYS) {
    const spec = GENES[k];
    let v = genes[k];
    if (Math.random() < rate) v += gaussian() * CONFIG.mutationSigma * (spec.max - spec.min);
    out[k] = clamp(v, spec.min, spec.max);
  }
  return out;
}

function geneAverages(pool) {
  const avg = {};
  for (const k of GENE_KEYS) avg[k] = 0;
  if (!pool.length) return null;
  for (const c of pool) for (const k of GENE_KEYS) avg[k] += c.genes[k];
  for (const k of GENE_KEYS) avg[k] /= pool.length;
  return avg;
}

function nextGeneration() {
  const pool = generationPool();
  for (const c of pool) if (c.alive) c.fitness = fitnessOf(c);
  const stats = getStats();
  const size = state.populationSize;
  const next = [];
  const finishedGen = state.generation;

  // Bu nəslin orta genləri və əvvəlki nəsillə fərq
  const geneAvg = geneAverages(pool);
  if (geneAvg && !state.firstGeneAvg) state.firstGeneAvg = geneAvg;
  let diffText = "";
  if (geneAvg && state.prevGeneAvg) {
    diffText = " Gen dəyişikliyi: " + GENE_KEYS.map((k) => {
      const d = geneAvg[k] - state.prevGeneAvg[k];
      const pct = d / (GENES[k].max - GENES[k].min) * 100;
      return `${GENES[k].label} ${pct >= 0 ? "+" : ""}${pct.toFixed(0)}%`;
    }).join(" · ") + ".";
  }
  const fitDelta = state.prevAvgFitness == null ? "" :
    ` (${stats.avg - state.prevAvgFitness >= 0 ? "+" : ""}${(stats.avg - state.prevAvgFitness).toFixed(1)})`;
  if (geneAvg) state.prevGeneAvg = geneAvg;
  state.prevAvgFitness = stats.avg;

  if (!pool.length) {
    for (let i = 0; i < size; i++) next.push(makeCreature());
  } else {
    pool.sort((a, b) => b.fitness - a.fitness);

    // Bütün nəsillər üzrə ən ideal canlını yadda saxla
    const top = pool[0];
    if (!state.bestEver || top.fitness > state.bestEver.fitness) {
      state.bestEver = {
        id: top.id, genes: { ...top.genes }, color: top.color, fitness: top.fitness,
        foodEaten: top.foodEaten, age: top.age, survived: top.alive, generation: finishedGen
      };
    }

    // Elitizm: ən yaxşı canlıların genləri dəyişmədən keçir
    const elites = Math.min(CONFIG.eliteCount, pool.length, size);
    for (let i = 0; i < elites; i++) next.push(makeCreature(pool[i].genes));
    // Yalnız ən yaxşı hissə valideyn olur → orta göstəricilər nəsildən-nəslə nəzərəçarpacaq dəyişir
    const parents = pool.slice(0, Math.max(2, Math.ceil(pool.length * CONFIG.parentShare)));
    while (next.length < size) {
      const p1 = tournament(parents);
      let p2 = tournament(parents);
      for (let t = 0; t < 4 && p2 === p1 && parents.length > 1; t++) p2 = tournament(parents);
      next.push(makeCreature(mutate(crossover(p1, p2))));
    }
  }

  // 10-cu nəsil bitdi → simulyasiya dayanır, nəticə göstərilir
  if (finishedGen >= CONFIG.maxGenerations) {
    state.historyAvg.push(stats.avg);
    state.historyBest.push(stats.best);
    state.historyPop.push(stats.alive);
    state.finished = true;
    state.generation = finishedGen + 1; // qrafikdə "GEN 10" görünsün
    setRunning(false, true);
    setEvent(`Təkamül tamamlandı: ${CONFIG.maxGenerations} nəsil keçdi. Ən ideal canlı ${state.bestEver ? state.bestEver.generation + "-ci nəsildən" : "tapılmadı"}.`);
    drawCharts();
    state.generation = finishedGen;
    updateMetrics();
    showResult();
    return;
  }

  state.creatures = next;
  state.fallen = [];
  state.generation++;
  state.tick = 0;
  state.foodAcc = 0;

  // Qidanın bir hissəsi qalır, qalanı təzələnir
  state.foods.length = Math.min(state.foods.length, Math.max(8, Math.floor(state.foodTarget * 0.45)));
  while (state.foods.length < state.foodTarget) state.foods.push(makeFood());

  state.historyAvg.push(stats.avg);
  state.historyBest.push(stats.best);
  state.historyPop.push(stats.alive);
  if (state.historyAvg.length > CONFIG.historyLength) {
    state.historyAvg.shift(); state.historyBest.shift(); state.historyPop.shift();
  }

  setEvent(`Nəsil ${state.generation}/${CONFIG.maxGenerations}: seleksiya, crossover və ${state.mutation}% mutasiya tətbiq edildi. Əvvəlki nəsil — orta ${stats.avg.toFixed(1)}${fitDelta}, ən yaxşı ${stats.best.toFixed(1)}, sağ qalan ${stats.alive}.${diffText}`);
  updateMetrics();
  renderSelected();
  drawCharts();
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
const bgCanvas = document.createElement("canvas");
const bgCtx = bgCanvas.getContext("2d");
const foodSprite = document.createElement("canvas");
const FOOD_SPRITE = 28; // CSS piksel

function buildBackground() {
  // Şəbəkə və biom ləkələri hər kadrda yox, yalnız ölçü/biom dəyişəndə çəkilir
  const { width: w, height: h, dpr } = state;
  const colors = biomeColors[state.biome];
  bgCanvas.width = Math.max(1, Math.floor(w * dpr));
  bgCanvas.height = Math.max(1, Math.floor(h * dpr));
  bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  bgCtx.fillStyle = colors.bg;
  bgCtx.fillRect(0, 0, w, h);
  bgCtx.strokeStyle = colors.grid;
  bgCtx.lineWidth = 1;
  bgCtx.beginPath();
  for (let x = 0.5; x < w; x += 28) { bgCtx.moveTo(x, 0); bgCtx.lineTo(x, h); }
  for (let y = 0.5; y < h; y += 28) { bgCtx.moveTo(0, y); bgCtx.lineTo(w, y); }
  bgCtx.stroke(); // bir stroke çağırışı (əvvəl hər xətt üçün ayrı idi)
  for (let i = 0; i < 7; i++) {
    const x = (i * 173 + 70) % w, y = (i * 97 + 45) % h;
    const grad = bgCtx.createRadialGradient(x, y, 2, x, y, 65);
    grad.addColorStop(0, colors.glow + "55");
    grad.addColorStop(1, colors.glow + "00");
    bgCtx.fillStyle = grad;
    bgCtx.beginPath(); bgCtx.arc(x, y, 65, 0, TAU); bgCtx.fill();
  }

  // Qida sprite-ı: shadowBlur bir dəfə çəkilir, sonra drawImage ilə təkrarlanır
  foodSprite.width = foodSprite.height = Math.ceil(FOOD_SPRITE * dpr);
  const f = foodSprite.getContext("2d");
  f.setTransform(dpr, 0, 0, dpr, 0, 0);
  f.fillStyle = colors.food; f.shadowColor = colors.food; f.shadowBlur = 9;
  f.beginPath(); f.arc(FOOD_SPRITE / 2, FOOD_SPRITE / 2, 3, 0, TAU); f.fill();
}

function drawWorld() {
  const { width: w, height: h, dpr } = state;
  if (w < 2 || h < 2) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.drawImage(bgCanvas, 0, 0, w, h);

  for (const f of state.foods) {
    const s = FOOD_SPRITE * (f.r / 3);
    ctx.drawImage(foodSprite, f.x - s / 2, f.y - s / 2, s, s);
  }

  ctx.font = "10px monospace";
  ctx.textAlign = "center";
  for (const d of state.dangers) {
    ctx.beginPath(); ctx.strokeStyle = "rgba(251,113,133,.25)"; ctx.lineWidth = 1;
    ctx.arc(d.x, d.y, d.r + Math.sin(state.pulse + d.phase) * 3, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.fillStyle = "rgba(251,113,133,.09)"; ctx.arc(d.x, d.y, d.r, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fb7185"; ctx.fillText("!", d.x, d.y + 3);
  }

  let selected = null;
  for (const c of state.creatures) {
    if (c.id === state.selectedId) { selected = c; continue; }
    drawCreature(c, false);
  }
  if (selected) {
    drawCreature(selected, true); // seçilmiş canlı ən üstdə
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.beginPath(); ctx.strokeStyle = "#d7ffe8"; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.arc(selected.x, selected.y, selected.genes.vision, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawCreature(c, selected) {
  const s = c.genes.size, dpr = state.dpr;
  const cos = Math.cos(c.angle) * dpr, sin = Math.sin(c.angle) * dpr;
  ctx.setTransform(cos, sin, -sin, cos, c.x * dpr, c.y * dpr); // save/restore-dan sürətli
  ctx.fillStyle = c.color;
  if (selected) { ctx.shadowColor = c.color; ctx.shadowBlur = 19; }
  else {
    // Ucuz "halo" — hər canlı üçün shadowBlur əvəzinə
    ctx.globalAlpha = 0.18;
    ctx.beginPath(); ctx.ellipse(0, 0, s * 2.2, s * 1.6, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.beginPath(); ctx.ellipse(0, 0, s * 1.5, s, 0, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#eafff2";
  ctx.beginPath(); ctx.arc(s * 0.45, -1.3, 1.1, 0, TAU); ctx.fill();
}

function drawChart(el, series, emptyText) {
  const rect = el.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.max(1, Math.round(rect.width * dpr)), H = Math.max(1, Math.round(rect.height * dpr));
  if (el.width !== W) el.width = W;
  if (el.height !== H) el.height = H;
  const c = el.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = rect.width, h = rect.height, pad = { l: 30, r: 8, t: 12, b: 22 };
  c.clearRect(0, 0, w, h);

  let max = 10;
  for (const s of series) for (const v of s.values) if (v > max) max = v;
  max *= 1.15;

  c.strokeStyle = "#254034"; c.lineWidth = 1; c.setLineDash([3, 5]);
  c.beginPath();
  for (let i = 0; i < 4; i++) {
    const y = pad.t + (h - pad.t - pad.b) * i / 3;
    c.moveTo(pad.l, y); c.lineTo(w - pad.r, y);
  }
  c.stroke(); c.setLineDash([]);
  c.fillStyle = "#71877b"; c.font = "9px 'DM Mono', monospace"; c.textAlign = "left";
  c.fillText(max.toFixed(0), 1, pad.t + 3);
  c.fillText("0", 12, h - pad.b + 3);

  const n = series[0].values.length;
  if (n < 2) { c.fillText(emptyText, pad.l + 4, h / 2); return; }

  const xAt = (i) => pad.l + i * (w - pad.l - pad.r) / (n - 1);
  const yAt = (v) => pad.t + (1 - v / max) * (h - pad.t - pad.b);

  for (const s of series) {
    if (s.fill) {
      const grad = c.createLinearGradient(0, pad.t, 0, h - pad.b);
      grad.addColorStop(0, s.fill); grad.addColorStop(1, "rgba(0,0,0,0)");
      c.beginPath(); c.moveTo(xAt(0), h - pad.b);
      s.values.forEach((v, i) => c.lineTo(xAt(i), yAt(v)));
      c.lineTo(xAt(n - 1), h - pad.b); c.closePath();
      c.fillStyle = grad; c.fill();
    }
    c.beginPath();
    s.values.forEach((v, i) => (i ? c.lineTo(xAt(i), yAt(v)) : c.moveTo(xAt(i), yAt(v))));
    c.strokeStyle = s.color; c.lineWidth = s.width || 2.2; c.lineJoin = "round";
    c.setLineDash(s.dash || []); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.arc(xAt(n - 1), yAt(s.values[n - 1]), 3, 0, TAU);
    c.fillStyle = s.color; c.fill();
  }

  // Legend (bir neçə xətt olduqda)
  if (series.length > 1) {
    c.textAlign = "right";
    let x = w - pad.r;
    for (let i = series.length - 1; i >= 0; i--) {
      const s = series[i];
      c.fillStyle = s.color; c.fillText(s.name, x, 9);
      x -= c.measureText(s.name).width + 8;
      c.fillRect(x + 1, 5, 5, 2);
      x -= 6;
    }
    c.textAlign = "left";
  }
  c.fillStyle = "#71877b"; c.textAlign = "right";
  c.fillText(`GEN ${state.generation - 1}`, w - pad.r, h - 4);
  c.textAlign = "left";
}

function drawCharts() {
  drawChart(fitnessCanvas, [
    { name: "ORTA", values: state.historyAvg, color: "#66e3a5", fill: "rgba(91,224,158,.24)" },
    { name: "ƏN YAXŞI", values: state.historyBest, color: "#f4d77e", width: 1.5, dash: [4, 3] }
  ], "Nəsillər yarandıqca qrafik formalaşacaq");
  drawChart(populationCanvas, [
    { name: "SAĞ QALAN", values: state.historyPop, color: "#62c9d9", fill: "rgba(98,201,217,.22)" }
  ], "Nəsillər yarandıqca qrafik formalaşacaq");
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
const ui = {
  generation: $("generation"), population: $("population"),
  avgFitness: $("avgFitness"), bestFitness: $("bestFitness"),
  worldCount: $("worldCount"), elapsed: $("elapsed"), genes: {}
};

function updateMetrics() {
  const s = getStats();
  ui.generation.textContent = `${String(state.generation).padStart(2, "0")}/${CONFIG.maxGenerations}`;
  ui.population.textContent = s.alive;
  ui.avgFitness.textContent = s.avg.toFixed(1);
  ui.bestFitness.textContent = s.best.toFixed(1);
  ui.worldCount.textContent = `${s.alive} ORGANISMS`;
  ui.elapsed.textContent = formatTime(state.elapsed);
}

function buildGeneRows() {
  // Gen sətirləri bir dəfə yaradılır, sonra yalnız mətn və en yenilənir (əvvəl hər kadrda innerHTML idi)
  const root = $("geneRows");
  root.textContent = "";
  for (const k of GENE_KEYS) {
    const row = document.createElement("div");
    const label = document.createElement("div"); label.className = "gene-label";
    const name = document.createElement("span"); name.textContent = GENES[k].label;
    const value = document.createElement("b");
    label.append(name, value);
    const track = document.createElement("div"); track.className = "gene-track";
    const fill = document.createElement("div"); fill.className = "gene-fill";
    track.append(fill);
    row.append(label, track);
    root.append(row);
    ui.genes[k] = { value, fill };
  }
}

function findSelected() {
  if (state.selectedId == null) return null;
  return state.creatures.find((c) => c.id === state.selectedId)
      || state.fallen.find((c) => c.id === state.selectedId) || null;
}

function renderSelected() {
  const c = findSelected();
  if (!c) state.selectedId = null;
  $("noSelection").classList.toggle("hidden", !!c);
  $("organismDetails").classList.toggle("hidden", !c);
  if (!c) { $("organismId").textContent = "NONE"; return; }
  $("organismId").textContent = `#${pad3(c.id)}`;
  $("organismName").textContent = `Organism #${pad3(c.id)}`;
  const status = !c.alive ? "Həlak oldu" : c.energy > 35 ? "Aktiv · sağlam" : "Enerjisi azalır";
  $("organismStatus").textContent = `${status} · enerji ${Math.round(c.energy)} · qida ${c.foodEaten}`;
  $("organismSwatch").style.background = c.color;
  $("organismFitness").textContent = (c.alive ? fitnessOf(c) : c.fitness).toFixed(1);
  for (const k of GENE_KEYS) {
    const v = c.genes[k];
    ui.genes[k].value.textContent = GENES[k].fmt(v);
    ui.genes[k].fill.style.width = `${clamp(v / GENES[k].max * 100, 0, 100)}%`;
  }
}

// ---------------------------------------------------------------------------
// Yekun nəticə: 10 nəsildən sonra ən ideal canlı
// ---------------------------------------------------------------------------
function levelWord(k, v) {
  const n = norm(k, v);
  return n > 0.66 ? "yüksək" : n < 0.33 ? "aşağı" : "orta";
}

function showResult() {
  const b = state.bestEver;
  const body = $("resultBody");
  if (!b) {
    body.innerHTML = `<p class="text-sm text-slate-400">Heç bir canlı qiymətləndirilə bilmədi.</p>`;
  } else {
    const first = state.firstGeneAvg, last = state.prevGeneAvg;
    const rows = GENE_KEYS.map((k) => {
      const v = b.genes[k];
      const w = clamp(norm(k, v) * 100, 0, 100);
      const evo = first && last
        ? `<span class="text-slate-500">ort: ${GENES[k].fmt(first[k])} → ${GENES[k].fmt(last[k])}</span>` : "";
      return `<div>
        <div class="flex justify-between text-xs mb-1"><span>${GENES[k].label} <span class="text-slate-500">(${levelWord(k, v)})</span></span><b class="mono">${GENES[k].fmt(v)}</b></div>
        <div class="h-1.5 rounded bg-white/10 overflow-hidden"><div class="h-full rounded" style="width:${w}%;background:${b.color}"></div></div>
        <div class="text-[10px] mt-1 text-right mono">${evo}</div>
      </div>`;
    }).join("");
    const avg = state.historyAvg;
    const growth = avg.length > 1 ? avg[avg.length - 1] - avg[0] : 0;
    body.innerHTML = `
      <div class="flex items-center gap-3 mb-4">
        <div style="width:42px;height:42px;border-radius:50%;background:${b.color};box-shadow:0 0 18px ${b.color}"></div>
        <div>
          <p class="font-bold">Organism #${pad3(b.id)} <span class="text-emerald-300">· ${b.generation}-ci nəsil</span></p>
          <p class="text-xs text-slate-400">Fitness <b class="text-emerald-300 mono">${b.fitness.toFixed(1)}</b> · qida ${b.foodEaten} · yaşadı ${b.age.toFixed(1)} s · ${b.survived ? "nəsil sonuna qədər sağ qaldı" : "həlak oldu"}</p>
        </div>
      </div>
      <div class="space-y-2">${rows}</div>
      <p class="text-xs text-slate-400 mt-4 leading-relaxed">
        ${CONFIG.maxGenerations} nəsil ərzində orta fitness <b class="mono">${avg[0] ? avg[0].toFixed(1) : "0"}</b> →
        <b class="mono">${avg.length ? avg[avg.length - 1].toFixed(1) : "0"}</b>
        (<span class="${growth >= 0 ? "text-emerald-300" : "text-rose-300"}">${growth >= 0 ? "+" : ""}${growth.toFixed(1)}</span>).
        "ort" sətirləri populyasiyanın 1-ci və ${CONFIG.maxGenerations}-cu nəsildəki orta genlərini göstərir.
      </p>`;
  }
  $("resultOverlay").style.display = "flex";
}
function hideResult() { $("resultOverlay").style.display = "none"; }

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const oldW = state.width, oldH = state.height;
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);
  state.width = Math.max(1, rect.width);
  state.height = Math.max(1, rect.height);
  canvas.width = Math.max(1, Math.floor(state.width * state.dpr));
  canvas.height = Math.max(1, Math.floor(state.height * state.dpr));
  // Ölçü dəyişəndə obyektlər yeni sahəyə miqyaslanır (əvvəl kənarda qalırdılar)
  if (oldW > 1 && oldH > 1 && (oldW !== state.width || oldH !== state.height)) {
    const sx = state.width / oldW, sy = state.height / oldH;
    for (const list of [state.creatures, state.foods, state.dangers]) {
      for (const o of list) { o.x *= sx; o.y *= sy; }
    }
  }
  buildBackground();
  drawWorld();
}

function animate(time) {
  const realDt = state.lastTime ? Math.min((time - state.lastTime) / 1000, 0.25) : 0;
  state.lastTime = time;
  state.pulse += realDt * 2.1;
  if (state.running) {
    state.elapsed += realDt; // real sessiya vaxtı (sürət vurğusu olmadan)
    update(Math.min(realDt, CONFIG.maxFrameDt) * state.speed);
  }
  drawWorld();
  state.uiTimer += realDt;
  if (state.uiTimer >= CONFIG.uiInterval) {
    state.uiTimer = 0;
    updateMetrics();
    if (state.selectedId != null) renderSelected();
  }
  requestAnimationFrame(animate);
}

function setRunning(value, silent = false) {
  if (value && state.finished) {
    setEvent(`${CONFIG.maxGenerations} nəsil artıq tamamlanıb. Yeni təcrübə üçün "Sıfırla" düyməsini bas.`);
    showResult();
    return;
  }
  state.running = value;
  $("startBtn").innerHTML = value ? "<span>Ⅱ</span> Dayandır" : "<span>▶</span> Başlat";
  $("statusText").textContent = value ? "RUNNING" : "PAUSED";
  $("liveDot").classList.toggle("active", value);
  $("liveDot").style.background = value ? "" : "#64756d";
  if (!silent) setEvent(value ? "Ekosistem işləyir. Canlılar qida axtarır və enerji toplayır." : "Simulyasiya dayandırıldı.");
}

function readSettings() {
  state.mutation = Number($("mutationRange").value);
  state.foodTarget = Number($("foodRange").value);
  state.populationSize = Number($("populationRange").value);
  state.dangerLevel = Number($("dangerRange").value);
}

function resetSimulation() {
  setRunning(false, true);
  readSettings();
  state.generation = 1; state.tick = 0; state.elapsed = 0; state.foodAcc = 0;
  state.historyAvg = []; state.historyBest = []; state.historyPop = [];
  state.selectedId = null;
  state.finished = false; state.bestEver = null;
  state.prevGeneAvg = null; state.firstGeneAvg = null; state.prevAvgFitness = null;
  hideResult();
  state.dangers = [];
  createPopulation(state.populationSize);
  createFood(state.foodTarget);
  createDangers();
  renderSelected(); updateMetrics(); drawCharts(); drawWorld();
  setEvent("Yeni ekosistem yaradıldı. Simulyasiyanı başlada bilərsən.");
}

function applySettings() {
  const oldDanger = state.dangerLevel;
  readSettings();
  if (state.foods.length > state.foodTarget) state.foods.length = state.foodTarget;
  if (oldDanger !== state.dangerLevel) createDangers();
  setEvent("Parametrlər yeniləndi. Mutasiya və qida dərhal, populyasiya ölçüsü növbəti nəsildən tətbiq olunur.");
}

function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

let hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  const hint = $("worldHint");
  hint.style.transition = "opacity .4s";
  hint.style.opacity = "0";
  hint.style.pointerEvents = "none";
}

// Hadisələr
// ---------------------------------------------------------------------------
$("startBtn").addEventListener("click", () => setRunning(!state.running));
$("stepBtn").addEventListener("click", () => {
  // Cari nəslin qalan hissəsini dərhal (render etmədən) simulyasiya edir.
  // Əvvəl nəsil dərhal kəsilirdi və canlılar heç yaşamadan qiymətləndirilirdi (fitness ≈ 0).
  if (state.finished) { showResult(); return; }
  if (state.running) setRunning(false, true);
  const gen = state.generation;
  for (let i = 0; i < 20000 && state.generation === gen && !state.finished; i++) step(CONFIG.maxStep);
  if (state.generation === gen && !state.finished) nextGeneration();
  drawWorld();
});
$("resetBtn").addEventListener("click", resetSimulation);
$("resultClose").addEventListener("click", hideResult);
$("resultRestart").addEventListener("click", resetSimulation);
$("applyBtn").addEventListener("click", applySettings);
$("mutationRange").addEventListener("input", (e) => { $("mutationValue").textContent = `${e.target.value}%`; });
$("foodRange").addEventListener("input", (e) => { $("foodValue").textContent = e.target.value; });
$("populationRange").addEventListener("input", (e) => { $("populationValue").textContent = e.target.value; });
$("dangerRange").addEventListener("input", (e) => { $("dangerValue").textContent = e.target.value; });
$("speedRange").addEventListener("input", (e) => {
  state.speed = Number(e.target.value);
  $("speedValue").textContent = `${state.speed}x`;
});
$("biomeSelect").addEventListener("change", (e) => {
  state.biome = e.target.value;
  buildBackground(); drawWorld();
  setEvent(`Mühit dəyişdirildi: ${e.target.options[e.target.selectedIndex].text}.`);
});

canvas.addEventListener("mousemove", (e) => {
  const p = canvasPoint(e);
  $("worldCoords").textContent = `X: ${pad3(Math.round(p.x))} · Y: ${pad3(Math.round(p.y))}`;
});

// Tək klik handler-i: əvvəl iki ayrı handler var idi və canlını seçəndə eyni zamanda qida da əlavə olunurdu
canvas.addEventListener("click", (e) => {
  const { x, y } = canvasPoint(e);
  hideHint();

  if (!e.shiftKey) {
    let found = null, best = Infinity;
    for (const c of state.creatures) {
      const d = dist2(c.x, c.y, x, y);
      if (d < best) { best = d; found = c; }
    }
    const pickR = found ? Math.max(14, found.genes.size * 1.5 + 6) : 0;
    if (found && best <= pickR * pickR) {
      state.selectedId = found.id;
      renderSelected(); drawWorld();
      return;
    }
    state.foods.push(makeFood(x, y, 3.5));
    setEvent("Xəritəyə qida əlavə edildi. Canlılar onu görmə məsafəsində olduqda axtaracaq.");
  } else {
    state.dangers.push({ x, y, r: 17, phase: 0, user: true });
    setEvent("Yeni təhlükə zonası yaradıldı. Yaxınlaşan canlılar enerji itirəcək.");
  }
  drawWorld();
});

// Boşluq düyməsi: başlat / dayandır
document.addEventListener("keydown", (e) => {
  if (e.code !== "Space") return;
  const tag = (e.target.tagName || "").toLowerCase();
  if (["input", "select", "textarea", "button"].includes(tag)) return;
  e.preventDefault();
  setRunning(!state.running);
});

let resizeQueued = false;
window.addEventListener("resize", () => {
  if (resizeQueued) return;
  resizeQueued = true;
  requestAnimationFrame(() => { resizeQueued = false; resizeCanvas(); drawCharts(); });
});

// ---------------------------------------------------------------------------
// Başlanğıc
// ---------------------------------------------------------------------------
buildGeneRows();
resizeCanvas();
resetSimulation();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawCharts);
requestAnimationFrame(animate);