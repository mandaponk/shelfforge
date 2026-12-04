// Teilt Teile, die nicht aufs Druckbett passen, in druckbare Stücke.
// Verbindung: Puzzle-/Schwalbenschwanz-Laschen in der Bettebene, durch die volle Teilhöhe – zum Verkleben.
// Arbeitet auf dem Teil in Drucklage (liegt auf z = 0), daher gelten die Laschen immer in der Bettebene.

export const SPLIT = {
  // Laschengrößen: zuerst groß, in schmalen Stegen die kleine
  sizes: [
    { neck: 7, head: 11, depth: 7 },
    { neck: 4.5, head: 7, depth: 4 },
  ],
  depth: 7,     // größte Laschentiefe (für Platzreserve auf dem Bett)
  pitch: 30,    // Mindestabstand der Laschen entlang der Schnittkante
  scan: 2,      // Raster für mögliche Laschenpositionen
  clear: 0.15,  // Spiel je Seite in der Aufnahme
  keepOut: 12,  // Abstand der Laschen zu kreuzenden Schnitten
  margin: 3,    // Sicherheitsabstand zum Bettrand
};

const BIG = 5000;

export function makeSplitter(wasm) {
  const { Manifold, CrossSection } = wasm;

  // Drucklage als echte Manifold-Rotation (gleiche Abbildung wie ORIENT im Generator)
  const ORIENT_M = {
    lieLeft: (m) => m.rotate([0, -90, 0]),
    lieRight: (m) => m.rotate([0, 90, 0]),
    asIs: (m) => m,
    frontDown: (m) => m.rotate([90, 0, 0]),
  };

  const box = (x0, y0, z0, x1, y1, z1) => Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]);

  // Laschen-Querschnitt für einen Schnitt bei u = c (u = Schnittachse, v = entlang der Kante)
  // list: [{ v, t }] mit t = Index in SPLIT.sizes
  function tabs(c, list, swap, grow = 0) {
    if (!list.length) return null;
    const polys = list.map(({ v, t }) => {
      const { neck, head, depth } = SPLIT.sizes[t];
      const pts = [
        [c - 0.5, v - neck / 2], [c, v - neck / 2], [c + depth, v - head / 2],
        [c + depth, v + head / 2], [c, v + neck / 2], [c - 0.5, v + neck / 2],
      ];
      return swap ? pts.map(([u, w]) => [w, u]) : pts;
    });
    let cs = CrossSection.ofPolygons(polys, 'NonZero');
    if (grow) cs = cs.offset(grow, 'Miter', 2);
    return cs;
  }

  // Schnittpositionen so wählen, dass möglichst viel Material geschnitten wird (Stege statt Fenster/Löcher)
  function chooseCuts(secs, len, n, bedLen, axis) {
    const L = bedLen - SPLIT.sizes[0].depth - SPLIT.clear - SPLIT.margin; // max. Stücklänge ohne Laschenüberstand
    const step = 3;
    // Materialfläche in einem 8 mm breiten Streifen um den Schnitt, über mehrere Höhen (2D, schnell)
    const area = (c) => {
      const pts = axis === 0 ? [[c - 4, -BIG], [c + 4, -BIG], [c + 4, BIG], [c - 4, BIG]] : [[-BIG, c - 4], [BIG, c - 4], [BIG, c + 4], [-BIG, c + 4]];
      const strip = CrossSection.ofPolygons([pts], 'NonZero');
      return secs.reduce((a, sc) => a + sc.intersect(strip).area(), 0);
    };
    const cuts = [];
    let prev = 0;
    for (let k = 1; k < n; k++) {
      const ideal = (k * len) / n;
      const lo = Math.max(prev + 20, len - (n - k) * L);
      const hi = Math.min(prev + L, len - 20);
      let best = Math.min(Math.max(ideal, lo), hi), bestA = -1;
      for (let c = lo; c <= hi + 1e-6; c += step) {
        const a = area(c) - Math.abs(c - ideal) * 0.05; // leichte Vorliebe für gleich große Stücke
        if (a > bestA) { bestA = a; best = c; }
      }
      cuts.push(best);
      prev = best;
    }
    return cuts;
  }

  const cellsFor = (a, b) => (a <= b ? 1 : Math.ceil(a / (b - SPLIT.sizes[0].depth - SPLIT.clear - SPLIT.margin)));

  /**
   * @param man   Manifold in Einbaulage
   * @param orient Schlüssel aus ORIENT
   * @param bed   [x, y, z] Bauraum
   * @returns {{pieces: Manifold[], grid: [number, number], tooTall: boolean}}
   */
  function split(man, orient, bed) {
    const [bx, by, bz] = bed;
    let m = ORIENT_M[orient](man);
    let bb = m.boundingBox();
    m = m.translate([-bb.min[0], -bb.min[1], -bb.min[2]]);
    let sx = bb.max[0] - bb.min[0], sy = bb.max[1] - bb.min[1];
    const sz = bb.max[2] - bb.min[2];
    const tooTall = sz > bz;

    // beide Ausrichtungen auf dem Bett prüfen, die mit weniger Stücken nehmen
    const a = [cellsFor(sx, bx), cellsFor(sy, by)];
    const b = [cellsFor(sy, bx), cellsFor(sx, by)];
    if (b[0] * b[1] < a[0] * a[1]) {
      m = m.rotate([0, 0, 90]);
      bb = m.boundingBox();
      m = m.translate([-bb.min[0], -bb.min[1], 0]);
      [sx, sy] = [sy, sx];
    }
    const [nx, ny] = b[0] * b[1] < a[0] * a[1] ? b : a;
    if (nx * ny === 1) return { pieces: [m], grid: [1, 1], tooTall };

    const h = sz + 2;
    const scoreSecs = [0.3, 2.5, Math.min(sz * 0.5, 12)].filter((z) => z < sz).map((z) => m.slice(z));
    const cx = chooseCuts(scoreSecs, sx, nx, bx, 0);
    const cy = chooseCuts(scoreSecs, sy, ny, by, 1);
    const ext = (cs) => (cs ? Manifold.extrude(cs, h).translate([0, 0, -1]) : Manifold.cube([0.001, 0.001, 0.001]).translate([-BIG, -BIG, 0]));

    // L(c): alles links vom Schnitt + Laschen; R(c): alles rechts minus Aufnahmen (mit Spiel)
    // Lasche nur dort, wo auf beiden Seiten genug Material ist (keine Laschen in Fenster/Löcher)
    // Laschen nur dort, wo rund um Lasche und Aufnahme volles Material ist (unterste Lage und 1 mm Höhe),
    // sonst würde die Aufnahme Stege abtrennen. Große Laschen zuerst, Lücken mit kleinen füllen.
    const secs = [m.slice(0.3), m.slice(Math.min(1.0, sz / 2))];
    const rect = (u0, v0, u1, v1, swap) => {
      const pts = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      return CrossSection.ofPolygons([swap ? pts.map(([a, b]) => [b, a]) : pts], 'NonZero');
    };
    const fits = (c, v, t, swap) => {
      const { head, depth } = SPLIT.sizes[t];
      const r = rect(c - depth, v - head / 2 - 1, c + depth + 1.5, v + head / 2 + 1, swap);
      const a = r.area();
      return secs.every((sc) => sc.intersect(r).area() >= a * 0.99);
    };
    const place = (c, len, cross, swap) => {
      const { pitch, keepOut, scan } = SPLIT;
      const chosen = [];
      const free = (v) => chosen.every((q) => Math.abs(q.v - v) >= pitch) && cross.every((x) => Math.abs(x - v) >= keepOut);
      for (let t = 0; t < SPLIT.sizes.length; t++) {
        for (let v = 6; v <= len - 6; v += scan) if (free(v) && fits(c, v, t, swap)) chosen.push({ v, t });
      }
      return chosen.sort((a, b) => a.v - b.v);
    };
    const posX = cx.map((c) => place(c, sy, cy, false));
    const posY = cy.map((c) => place(c, sx, cx, true));
    const xL = cx.map((c, k) => box(-BIG, -BIG, -1, c, BIG, h).add(ext(tabs(c, posX[k], false))));
    const xR = cx.map((c, k) => box(c, -BIG, -1, BIG, BIG, h).subtract(ext(tabs(c, posX[k], false, SPLIT.clear))));
    const yL = cy.map((c, k) => box(-BIG, -BIG, -1, BIG, c, h).add(ext(tabs(c, posY[k], true))));
    const yR = cy.map((c, k) => box(-BIG, c, -1, BIG, BIG, h).subtract(ext(tabs(c, posY[k], true, SPLIT.clear))));

    // Zellen schneiden; pro Zelle Hauptkörper + lose Splitter getrennt sammeln
    const mains = [], loose = [];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let p = m;
        if (i > 0) p = p.intersect(xR[i - 1]);
        if (i < nx - 1) p = p.intersect(xL[i]);
        if (j > 0) p = p.intersect(yR[j - 1]);
        if (j < ny - 1) p = p.intersect(yL[j]);
        const bodies = p.decompose().filter((q) => q.volume() >= 1).sort((a, b) => b.volume() - a.volume());
        if (!bodies.length) continue;
        mains.push(bodies[0]);
        loose.push(...bodies.slice(1));
      }
    }
    // Splitter gehören eigentlich zum Nachbarstück: an das Stück hängen, das sie berührt
    const touch = (a, b) => {
      const A = a.boundingBox(), B = b.boundingBox(), e = 0.05;
      let ov = 1;
      for (let k = 0; k < 3; k++) {
        const o = Math.min(A.max[k], B.max[k]) - Math.max(A.min[k], B.min[k]) + e;
        if (o < 0) return 0;
        ov *= Math.max(o, e);
      }
      return ov;
    };
    for (const q of loose) {
      let bi = -1, bo = 0;
      for (let k = 0; k < mains.length; k++) {
        const o = touch(q, mains[k]);
        if (o > bo && mains[k].add(q).decompose().length === 1) { bo = o; bi = k; }
      }
      if (bi >= 0) mains[bi] = mains[bi].add(q);
      else if (q.volume() >= 50) mains.push(q);
    }
    const pieces = mains;
    return { pieces, grid: [nx, ny], tooTall };
  }

  return { split, ORIENT_M };
}
