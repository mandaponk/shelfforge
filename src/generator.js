// ShelfForge – parametrischer Schubladen-Generator
// Einheiten: mm, Z nach oben, X quer (Fachmitte = 0), Y in die Tiefe (Vorderkante Fach = 0).

export const C = {
  wand: 2,        // Plattenstärke Seitenwand
  leiste: 6,      // Leiste ragt nach innen
  rt: 2,          // Leistendicke vorne (Lauffläche), darunter 45°
  spalt: 1,       // Seitenspiel je Seite
  luft: 1.5,      // Luft über der Leiste
  sw: 1.2,        // Wandstärke Wanne
  fw: 2.5,        // Stärke Vorderwand Wanne
  sh: 25,         // Höhe Wannenwände
  anschlag: 4,    // Abstand Wanne → Seitenwand-Ende hinten (+1 mm Luft)
  steg: 4, rand: 10, mitte: 10, // Fenster in der Seitenwand
  post: 15, eck: 10,             // Kippschutz
  gf: 42, gfH: 4.65,             // Gridfinity
  unit: 7, lip: 4.4, binClear: 3.1,
  pla: 1.24,                     // g/cm³
};
const STEP = C.rt + C.leiste - C.spalt + C.luft; // 8.5: Leiste + Luft zwischen Etagen

export const PRESETS = {
  shelves: {
    kallax: { label: 'IKEA Kallax · 1 Fach', b: 335, h: 335, t: 390 },
    custom: { label: 'Eigene Maße' },
  },
  printers: {
    voron350: { label: 'Voron 2.4 · 350', x: 350, y: 350, z: 340 },
    voron300: { label: 'Voron 2.4 · 300', x: 300, y: 300, z: 280 },
    k1c: { label: 'Creality K1C', x: 220, y: 220, z: 250 },
    bambuX1: { label: 'Bambu X1 / P1S', x: 256, y: 256, z: 256 },
    prusaMk4: { label: 'Prusa MK4', x: 250, y: 210, z: 220 },
    custom: { label: 'Eigener Bauraum' },
  },
};

export const DEFAULTS = {
  shelf: 'kallax', b: 335, h: 335, t: 390,
  rear: 50,        // Seitenwand endet so weit vor der Fach-Rückwand
  recess: 8,       // Wanne sitzt so weit hinter der Fach-Vorderkante (Platz für Türen)
  printer: 'voron350', bx: 350, by: 350, bz: 340,
  mode: 'count', count: 3, units: '6, 6, 10',
  gridfinity: true, openFloor: true, label: true, antiTip: true, tipFused: false, rearStop: true, split: true,
};

// ---------- Etagen ----------
export function levels(p) {
  const ph = p.h - 2;
  const total = ph + STEP;
  let H = [];
  let error = null;
  if (p.mode === 'units') {
    const us = String(p.units).split(/[,;\s]+/).map(Number).filter((u) => u > 0);
    if (!us.length) error = 'Keine gültigen Höhen angegeben.';
    const need = us.map((u, i) => {
      const space = u * C.unit + C.lip;
      const isTop = i === us.length - 1;
      return Math.max(35, space + C.binClear + (isTop ? -(p.h - ph) + STEP : 0));
    });
    const sum = need.reduce((a, b) => a + b, 0);
    if (sum > total + 1e-6) error = `Zu hoch: benötigt ${sum.toFixed(0)} mm, verfügbar ${total.toFixed(0)} mm.`;
    const extra = Math.max(0, total - sum) / Math.max(1, need.length);
    H = need.map((n) => n + extra);
  } else {
    const n = Math.max(1, Math.round(p.count));
    H = Array(n).fill(total / n);
  }
  let z = 0;
  return {
    ph, error,
    list: H.map((h, i) => {
      const isTop = i === H.length - 1;
      const z0 = z; z += h;
      const sd = h - STEP;
      const th = Math.min(C.sh, sd - 2);
      const space = isTop ? p.h - z0 - C.binClear : h - C.binClear;
      const maxU = Math.floor((space - C.lip) / C.unit);
      return { i, z0, H: h, sd, th, space, maxU, maxUnoLip: Math.floor(space / C.unit) };
    }),
  };
}

export function derived(p) {
  const T = p.t - p.rear;
  const W = p.b - 2 * C.wand - 2 * C.spalt;
  const yf = p.recess, yb = T - C.anschlag - 1;
  const inX = W - 2 * C.sw, inY = yb - C.sw - (yf + C.fw);
  const nx = Math.max(0, Math.floor((inX - 6) / C.gf));
  const ny = Math.max(0, Math.floor((inY - 6) / C.gf));
  const labelL = Math.min(105, W / 2 - 54);
  return { T, W, yf, yb, nx, ny, labelL, hasLabel: p.label && labelL >= 40, hasGrip: W >= 120 };
}

// ---------- Geometrie ----------
export function makeGenerator(wasm) {
  const { Manifold, CrossSection } = wasm;
  wasm.setCircularSegments?.(48);

  const box = (x0, y0, z0, x1, y1, z1) =>
    Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]);
  // Profil (x,z) entlang +Y extrudieren
  const extXZ = (pts, y0, len) =>
    Manifold.extrude(CrossSection.ofPolygons([pts], "NonZero"), len).rotate([90, 0, 0]).translate([0, y0 + len, 0]);
  // Profil (y,z) entlang +X extrudieren
  const extYZ = (pts, x0, len) =>
    Manifold.extrude(CrossSection.ofPolygons([pts], "NonZero"), len).rotate([90, 0, 90]).translate([x0, 0, 0]);
  // Profil (x,y) entlang +Z extrudieren
  const extXY = (pts, z0, len) => Manifold.extrude(CrossSection.ofPolygons([pts], "NonZero"), len).translate([0, 0, z0]);
  const rrect = (s, r) => CrossSection.square([s - 2 * r, s - 2 * r], true).offset(r, 'Round', 2, 64);
  const slice = (s, r, z) => Manifold.extrude(rrect(s, r), 0.001).translate([0, 0, z]);

  function sideWallLeft(p, lv, d) {
    const x0 = -p.b / 2;
    const parts = [box(x0, 0, 0, x0 + C.wand, d.T, lv.ph)];
    const xi = x0 + C.wand;
    for (const L of lv.list) {
      if (L.i > 0) {
        const z = L.z0;
        parts.push(extXZ([[xi, z], [xi + C.leiste, z], [xi + C.leiste, z - C.rt], [xi, z - C.rt - C.leiste]], 0, d.T));
      }
      if (p.rearStop) {
        parts.push(box(x0 + 1.5, d.T - 4, L.i === 0 ? 0 : L.z0 - 0.5, x0 + 5, d.T, L.z0 + 8));
      }
    }
    let wall = Manifold.union(parts);
    // Fenster
    const cuts = [];
    for (const L of lv.list) {
      const fh = L.H - 16;
      if (fh < 12) continue;
      const zb = L.z0 + C.steg, zt = zb + fh;
      const mid = d.T / 2;
      const spans = [[C.rand, mid - C.mitte / 2], [mid + C.mitte / 2, d.T - C.anschlag - C.rand]];
      for (const [ya, yz] of spans) {
        const w = yz - ya;
        if (w < 20) continue;
        const g = Math.min(fh / 2, w - 10);
        const pts = g >= fh / 2 - 1e-9
          ? [[yz, zb], [yz, zt], [ya + g, zt], [ya, zb + g], [ya + g, zb]]
          : [[yz, zb], [yz, zt], [ya + g, zt], [ya, zt - g], [ya, zb + g], [ya + g, zb]];
        cuts.push(extYZ(pts, x0 - 1, C.wand + 1));
      }
    }
    if (cuts.length) wall = wall.subtract(Manifold.union(cuts));
    return wall;
  }

  function pocketTool(top, openFloor) {
    const s = [];
    s.push(Manifold.extrude(rrect(42, 4), 1).translate([0, 0, top]));
    s.push(Manifold.hull([slice(42, 4, top), slice(37.7, 1.85, top - 2.15)]));
    s.push(Manifold.extrude(rrect(37.7, 1.85), 1.84).translate([0, 0, top - 3.97])); // leicht überlappend, sonst bleibt eine Null-Membran
    s.push(Manifold.hull([slice(37.7, 1.85, top - 3.95), slice(36.3, 1.15, top - 4.65)]));
    if (openFloor) s.push(Manifold.extrude(rrect(36.3, 1.15), top - 4.65 + 1.02).translate([0, 0, -1]));
    return Manifold.union(s);
  }

  function tray(p, L, d) {
    const { W, yf, yb } = d;
    const th = L.th, sw = C.sw;
    let t = box(-W / 2, yf, 0, W / 2, yb, th)
      .subtract(box(-W / 2 + sw, yf + C.fw, sw, W / 2 - sw, yb - sw, th + 1));
    if (p.gridfinity && d.nx > 0 && d.ny > 0) {
      const gx = d.nx * C.gf, gy = d.ny * C.gf;
      const cx = 0, cy = (yf + C.fw + yb - sw) / 2;
      const slab = box(cx - gx / 2 - 3, cy - gy / 2 - 3, sw, cx + gx / 2 + 3, cy + gy / 2 + 3, sw + C.gfH);
      t = t.add(slab);
      const top = sw + C.gfH;
      const tool = pocketTool(top, p.openFloor);
      const tools = [];
      for (let i = 0; i < d.nx; i++) for (let j = 0; j < d.ny; j++)
        tools.push(tool.translate([cx - gx / 2 + 21 + i * 42, cy - gy / 2 + 21 + j * 42, 0]));
      t = t.subtract(Manifold.union(tools));
    }
    if (d.hasLabel) {
      const xa = -W / 2 + 9, xb = xa + d.labelL;
      t = t.add(box(xa, yf - 2.7, 0, xb, yf + 0.5, th));
      t = t.subtract(box(xa + 2.25, yf - 1.5, 2.5, xb - 2.25, yf, th + 5));
      t = t.subtract(box(xa + 4.5, yf - 3, 5, xb - 4.5, yf - 1.4, th + 5));
    }
    if (d.hasGrip) {
      const R = (40 * 40 + 15 * 15) / 30;
      const cyl = Manifold.cylinder(C.fw + 4, R, R, 128, true).rotate([90, 0, 0])
        .translate([0, yf + C.fw / 2, th - 15 + R]);
      t = t.subtract(cyl);
    }
    return t;
  }

  // fused = direkt an Boden + Seitenwand der Wanne angedruckt (kein Kleben, etwas dicker)
  function antiTipLeft(p, L, d, fused = false) {
    const th = L.th, sd = L.sd;
    if (!p.antiTip || sd - th < 4) return null;
    const gap = fused ? -0.01 : 0.2;            // angedruckt: leicht in Wand/Boden überlappen
    const ts = fused ? 2 : C.sw;                // angedruckt: 2 mm statt 1,2 mm (steht frei hoch)
    const xo = -(p.b / 2 - C.wand - C.spalt - C.sw - gap);
    const yb = d.yb - C.sw - gap;
    const z0 = fused ? C.sw - 0.5 : C.sw + 0.1;
    const run = sd - th;
    const plate = extYZ([[yb - C.post - run, z0], [yb, z0], [yb, sd], [yb - C.post, sd], [yb - C.post - run, th]], xo, ts);
    const xi = xo + ts;
    const tri = extXY([[xi, yb], [xi + C.eck, yb], [xi, yb - C.eck]], z0, sd - z0);
    return plate.add(tri);
  }

  function label(d, th) {
    const L = d.labelL - 5, h = th - 3;
    return box(0, 0, 0, L, 1.2, h);
  }

  function build(p) {
    const lv = levels(p);
    const d = derived(p);
    const wallL = sideWallLeft(p, lv, d);
    const wallR = wallL.mirror([1, 0, 0]);
    const fused = p.antiTip && p.tipFused;
    const trayByKey = new Map();
    const tipByLevel = [];
    const trays = lv.list.map((L) => {
      const tip = fused ? antiTipLeft(p, L, d, true) : null;
      const key = L.th.toFixed(3) + (tip ? '/' + L.sd.toFixed(3) : '');
      if (!trayByKey.has(key)) {
        let t = tray(p, L, d);
        if (tip) t = t.add(tip).add(tip.mirror([1, 0, 0]));
        trayByKey.set(key, t);
      }
      return trayByKey.get(key);
    });
    for (const L of lv.list) tipByLevel.push(fused ? null : antiTipLeft(p, L, d));
    return { p, lv, d, wallL, wallR, trays, tips: tipByLevel };
  }

  return { build, tray, sideWallLeft, antiTipLeft, label, box };
}

// ---------- Teileliste in Drucklage ----------
// Rotationen: Funktion (x,y,z) -> (x,y,z) für die Drucklage
export const ORIENT = {
  lieLeft: (v) => [-v[2], v[1], v[0]],   // Außenseite (-X) nach unten
  lieRight: (v) => [v[2], v[1], -v[0]],  // Außenseite (+X) nach unten
  asIs: (v) => v,
  frontDown: (v) => [v[0], -v[2], v[1]], // -Y-Seite nach unten
};
