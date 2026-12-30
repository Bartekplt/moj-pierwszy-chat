// Uruchamiaj w katalogu głównym Bogusia. Skrypt nie zapisuje plików.
import { readFileSync } from "node:fs";

const css = readFileSync("app/brand.module.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const palette = css.match(/\.palette\s*\{([^}]+)\}/)?.[1];
if (!palette) throw new Error("Brak reguły .palette w app/brand.module.css.");

const checks = [
  ["ink", "paper"], ["ink", "surface"],
  ["muted", "paper"], ["muted", "surface"], ["muted", "surface-soft"],
  ["accent", "paper"], ["accent", "surface"],
  ["accent-hover", "paper"], ["accent-hover", "surface"],
  ["on-accent", "accent"], ["on-accent", "accent-hover"],
  ["accent-ink", "surface"], ["accent-ink", "accent-soft"],
  ["error-ink", "error-bg"],
  ["control-line", "surface", 3], ["control-line", "paper", 3],
  ["bar", "surface", 3], ["bar", "surface-soft", 3],
  ["output-bar", "surface", 3], ["output-bar", "surface-soft", 3],
  ["focus", "surface", 3], ["focus", "paper", 3],
];

// Obsługujemy zapis używany w palecie projektu. Przy zmianie składni przerwij pomiar.
function colors(name, seen = new Set()) {
  if (seen.has(name)) throw new Error("Zapętlone odwołanie do --" + name);
  seen.add(name);
  const values = [...palette.matchAll(/--([\w-]+)\s*:\s*([^;]+)/g)]
    .filter(([, key]) => key === name);
  if (values.length !== 1) throw new Error("Oczekiwano jednej definicji --" + name);
  const value = values[0][2].trim();
  const alias = value.match(/^var\(\s*--([\w-]+)\s*\)$/);
  if (alias) return colors(alias[1], seen);
  const pair = value.match(/^light-dark\(\s*#([0-9a-f]{6})\s*,\s*#([0-9a-f]{6})\s*\)$/i);
  if (!pair) throw new Error("Nieobsługiwany format --" + name + ". Sprawdź zapis light-dark().");
  return pair.slice(1);
}

function luminance(hex) {
  const [r, g, b] = hex.match(/../g).map(part => {
    const c = parseInt(part, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const [mode, label] of ["jasny", "ciemny"].entries()) {
  let passed = 0;
  for (const [fg, bg, minimum = 4.5] of checks) {
    const a = luminance(colors(fg)[mode]);
    const b = luminance(colors(bg)[mode]);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio >= minimum) {
      passed++;
    } else {
      console.error(label, "--" + fg, "na --" + bg, ratio.toFixed(3) + ":1", "poniżej", minimum + ":1");
      process.exitCode = 1;
    }
  }
  console.log("Motyw", label, "·", passed + "/" + checks.length, "par spełnia próg kontrastu.");
}
