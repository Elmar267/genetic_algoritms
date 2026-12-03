
const target = "10110101";

let population = [
  "10100101",
  "11001100",
  "00110101",
  "11100010"
];

let father = null;
let mother = null;
let child1 = null;
let child2 = null;
let mutated = false;

const $ = (id) => document.getElementById(id);

// Xromosomun uyğunluğunu hesablayır
function fitness(chromosome) {
  let score = 0;

  for (let i = 0; i < target.length; i++) {
    if (chromosome[i] === target[i]) {
      score++;
    }
  }

  return score;
}

// Xromosomu ekranda göstərir
function renderBits(chromosome) {
  return `<div class="bits">
    ${chromosome.split("").map(bit =>
      `<span class="bit">${bit}</span>`
    ).join("")}
  </div>`;
}

// Populyasiyanı göstərir
function renderPopulation() {
  $("population").innerHTML = population
    .map((chromosome, index) => `
      <div class="person">
        <div class="person-header">
          <strong>Fərd ${index + 1}</strong>
          <span>Uyğunluq: ${fitness(chromosome)}/8</span>
        </div>
        ${renderBits(chromosome)}
      </div>
    `).join("");
}

// Valideynləri seçir
function selectParents() {
  const sorted = [...population].sort(
    (a, b) => fitness(b) - fitness(a)
  );

  father = sorted[0];
  mother = sorted[1];

  child1 = null;
  child2 = null;
  mutated = false;

  $("parents").innerHTML = `
    <div class="child">
      <strong>ATA</strong>
      ${renderBits(father)}
      Uyğunluq: ${fitness(father)}/8
    </div>
    <div class="child">
      <strong>ANA</strong>
      ${renderBits(mother)}
      Uyğunluq: ${fitness(mother)}/8
    </div>
  `;

  $("children").innerHTML =
    '<div class="empty">Çarpazlama gözlənilir</div>';

  $("mutationInfo").textContent = "Mutasiya gözlənilir";
  $("generation").innerHTML = "";

  $("crossBtn").disabled = false;
  $("mutateBtn").disabled = true;
  $("nextBtn").disabled = true;

  $("message").textContent =
    "Ən yüksək uyğunluğa malik iki fərd valideyn seçildi.";
}

// Çarpazlama nöqtəsi dəyişdikdə
$("cut").addEventListener("input", () => {
  $("cutValue").textContent = $("cut").value;
});

// Çarpazlama əməliyyatı
function crossover() {
  if (!father || !mother) return;

  const cut = Number($("cut").value);

  child1 = father.slice(0, cut) + mother.slice(cut);
  child2 = mother.slice(0, cut) + father.slice(cut);

  mutated = false;

  $("children").innerHTML = `
    <div class="child">
      <strong>Övlad 1</strong>
      ${renderBits(child1)}
      Uyğunluq: ${fitness(child1)}/8
    </div>
    <div class="child">
      <strong>Övlad 2</strong>
      ${renderBits(child2)}
      Uyğunluq: ${fitness(child2)}/8
    </div>
  `;

  $("mutationInfo").textContent =
    "Çarpazlama tamamlandı. Mutasiya edə bilərsiniz.";

  $("mutateBtn").disabled = false;
  $("nextBtn").disabled = true;

  $("message").textContent =
    "Ata və ana xromosomlarının hissələri dəyişdirilərək iki yeni övlad yaradıldı.";
}

// Mutasiya əməliyyatı
function mutation() {
  if (child1 === null || mutated) return;

  const which = Math.floor(Math.random() * 2);
  const position = Math.floor(Math.random() * 8);

  let chromosome = which === 0 ? child1 : child2;

  const oldBit = chromosome[position];
  const newBit = oldBit === "0" ? "1" : "0";

  chromosome =
    chromosome.slice(0, position) +
    newBit +
    chromosome.slice(position + 1);

  if (which === 0) {
    child1 = chromosome;
  } else {
    child2 = chromosome;
  }

  mutated = true;

  $("children").innerHTML = `
    <div class="child">
      <strong>Övlad 1 ${which === 0 ? "— mutasiya olundu" : ""}</strong>
      ${renderBits(child1)}
      Uyğunluq: ${fitness(child1)}/8
    </div>
    <div class="child">
      <strong>Övlad 2 ${which === 1 ? "— mutasiya olundu" : ""}</strong>
      ${renderBits(child2)}
      Uyğunluq: ${fitness(child2)}/8
    </div>
  `;

  $("mutationInfo").textContent =
    `${which === 0 ? "Övlad 1" : "Övlad 2"}: ${position + 1}-ci gen ${oldBit}-dan ${newBit}-a dəyişdirildi.`;

  $("mutateBtn").disabled = true;
  $("nextBtn").disabled = false;

  $("message").textContent =
    "Mutasiya tamamlandı. Yeni nəslin yaradılmasına keçə bilərsiniz.";
}

// Yeni nəslin yaradılması
function nextGeneration() {
  if (!mutated) return;

  const candidates = [...population, child1, child2];

  candidates.sort((a, b) => fitness(b) - fitness(a));

  // Ən yaxşı 4 fərd yeni nəsilə keçir
  population = candidates.slice(0, 4);

  renderPopulation();

  $("generation").innerHTML = `
    <div class="message">
      Yeni nəsil yaradıldı!<br>
      Ən yüksək uyğunluq: ${fitness(population[0])}/8
    </div>
  `;

  $("message").textContent =
    fitness(population[0]) === 8
      ? "Hədəf xromosom tapıldı! Alqoritm uğurla tamamlandı."
      : "Yeni nəsil hazırdır. Növbəti təkamül mərhələsinə başlaya bilərsiniz.";

  $("selectBtn").disabled = fitness(population[0]) === 8;
  $("crossBtn").disabled = true;
  $("mutateBtn").disabled = true;
  $("nextBtn").disabled = true;

  father = null;
  mother = null;
  child1 = null;
  child2 = null;
}

// Simulyasiyanı sıfırlayır
function reset() {
  population = [
    "10100101",
    "11001100",
    "00110101",
    "11100010"
  ];

  father = null;
  mother = null;
  child1 = null;
  child2 = null;
  mutated = false;

  $("parents").innerHTML =
    '<div class="empty">Valideynlər hələ seçilməyib</div>';

  $("children").innerHTML =
    '<div class="empty">Əvvəlcə valideynləri seçin</div>';

  $("mutationInfo").textContent = "Mutasiya gözlənilir";
  $("generation").innerHTML = "";

  $("selectBtn").disabled = false;
  $("crossBtn").disabled = true;
  $("mutateBtn").disabled = true;
  $("nextBtn").disabled = true;

  $("message").textContent =
    "Simulyasiyaya başlamaq üçün valideynləri seçin.";

  renderPopulation();
}

$("target").innerHTML = renderBits(target);
$("selectBtn").addEventListener("click", selectParents);
$("crossBtn").addEventListener("click", crossover);
$("mutateBtn").addEventListener("click", mutation);
$("nextBtn").addEventListener("click", nextGeneration);
$("resetBtn").addEventListener("click", reset);

renderPopulation();
