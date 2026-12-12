export const palettes = {
  pizarra: { label: "Pizarra", light: "#dbe1ef", dark: "#7084a7" },
  nogal: { label: "Nogal", light: "#ebd6b3", dark: "#99704e" },
  bosque: { label: "Bosque", light: "#dce8d9", dark: "#61866d" },
  lavanda: { label: "Lavanda", light: "#e6dff2", dark: "#917da5" },
  grafito: { label: "Grafito", light: "#dedfe2", dark: "#797e86" },
};
export const sets = {
  chessnut: { label: "Chessnut", path: "" },
  classic: { label: "Clásicas", path: "classic/" },
  geom: { label: "Geométricas", path: "geom/" },
};
export function defaultsAppearance() {
  return { set: "chessnut", light: palettes.pizarra.light, dark: palettes.pizarra.dark,
    white: "#ffffff", black: "#000000", size: 88, coordinates: true, last: true };
}
export function normalizeAppearance(input) {
  const a = defaultsAppearance();
  if (!input || typeof input !== "object") return a;
  for (const key of ["light", "dark", "white", "black"]) {
    if (typeof input[key] === "string" && /^#[0-9a-f]{6}$/i.test(input[key])) a[key] = input[key].toLowerCase();
  }
  if (Object.hasOwn(sets, input.set)) a.set = input.set;
  if (Number.isInteger(input.size)) a.size = Math.min(100, Math.max(68, input.size));
  for (const key of ["coordinates", "last"]) if (typeof input[key] === "boolean") a[key] = input[key];
  return a;
}
export function presetFor(a) {
  return Object.keys(palettes).find(k => palettes[k].light === a.light && palettes[k].dark === a.dark) || "custom";
}
export function sprite(color, type, set = "chessnut") {
  return new URL("../vendor/pieces/" + sets[set].path + color + type.toUpperCase() + ".svg", import.meta.url).href;
}
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
export function legibleInk(hex) {
  const [r,g,b] = channels(hex).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return r*0.2126 + g*0.7152 + b*0.0722 > 0.179 ? "#000000" : "#ffffff";
}
// Interpolate the original black and white areas while preserving alpha and antialiasing.
export function colorMatrix(low, high) {
  const a = channels(low), b = channels(high);
  return a.flatMap((offset, i) => [0.2126, 0.7152, 0.0722].map(l => l*(b[i]-offset)).concat(0,offset)).concat(0,0,0,1,0).join(" ");
}
export function applyAppearance(a) {
  const root = document.documentElement;
  for (const key of ["light","dark"]) {
    root.style.setProperty("--square-"+key, a[key]);
    root.style.setProperty("--coord-"+key, legibleInk(a[key]));
  }
  root.style.setProperty("--piece-size", a.size+"%");
  root.dataset.coordinates = String(a.coordinates);
  root.dataset.lastMove = String(a.last);
  for (const [team,key,standard] of [["w","white","#ffffff"],["b","black","#000000"]]) {
    const contrast = legibleInk(a[key]);
    document.getElementById("matrix-"+team).setAttribute("values", team === "w" ? colorMatrix(contrast,a[key]) : colorMatrix(a[key],contrast));
    root.style.setProperty("--tint-"+team, a[key] === standard ? "none" : 'url("#piece-tint-'+team+'")');
  }
}

export function setupAppearance({get, update, pause, wake}) {
  const $ = id => document.getElementById(id);
  const dialog = $("appearance");
  const palette = $("palette"), pieces = $("piece-set");
  for (const [id,p] of Object.entries(palettes)) palette.add(new Option(p.label,id));
  palette.add(new Option("Personalizada","custom"));
  for (const [id,p] of Object.entries(sets)) pieces.add(new Option(p.label,id));
  function sync(a) {
    palette.value=presetFor(a);
    pieces.value=a.set;
    for (const key of ["light","dark","white","black"]) $("color-"+key).value=a[key];
    $("piece-size").value=a.size;
    $("size-value").textContent=a.size+" %";
    $("show-coordinates").checked=a.coordinates;
    $("show-last").checked=a.last;
    for (const el of $("appearance-sample").querySelectorAll("img")) {
      const path = sprite(el.dataset.team,el.dataset.type,a.set);
      if (el.src !== path) el.src=path;
    }
  }
  function change(patch) {
    const a=normalizeAppearance({...get(), ...patch});
    update(a);
    sync(a);
  }
  palette.onchange=()=>{ const selected=palettes[palette.value]; if(selected) change({light:selected.light,dark:selected.dark}); else $("color-light").focus(); };
  pieces.onchange=()=>change({set:pieces.value});
  for (const key of ["light","dark","white","black"]) $("color-"+key).oninput=e=>change({[key]:e.target.value});
  $("piece-size").oninput=e=>change({size:Number(e.target.value)});
  $("show-coordinates").onchange=e=>change({coordinates:e.target.checked});
  $("show-last").onchange=e=>change({last:e.target.checked});
  $("appearance-reset").onclick=()=>change(defaultsAppearance());
  $("appearance-open").onclick=()=>{pause();sync(get());dialog.showModal()};
  $("appearance-close").onclick=()=>dialog.close();
  dialog.addEventListener("close",wake);
}

