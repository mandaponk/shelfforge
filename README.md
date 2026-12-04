# ShelfForge – parametrischer Schubladen-Generator

Prototyp v0.1. Rechnet Seitenwände, Schubladenwannen (Gridfinity), Kippschutz und Schilder
für ein beliebiges Regalfach direkt im Browser (Manifold/WASM) und exportiert STLs in Drucklage.

## Lokal mit Docker
    docker compose up -d --build
    -> http://localhost:8080

## Entwicklung ohne Docker
    npm install
    npm run dev

## Aufbau
- `src/generator.js` – komplette Geometrie (Parameter, Etagen, Teile). Geprüft gegen das SolidCraft-Modell.
- `src/viewer.js`    – three.js-Vorschau
- `src/export.js`    – STL/ZIP
- `src/main.js`      – Oberfläche
- Konfiguration steckt im URL-Hash (Link teilen = Konfiguration teilen).

## Später auf einen Server
Image bauen und pushen oder Repo auf den Server klonen, dann `docker compose up -d --build`.
Für Traefik die Labels in `docker-compose.yml` einkommentieren und das Port-Mapping entfernen.

## Deployment im Homelab (Komodo)

Stack `shelfforge` auf Server **Local**, Quelle: Git-Repo `mandaponk/shelfforge` (Branch `main`),
Compose-Datei `docker-compose.yml`, „Run Build“ aktiv. Im Environment:

```
TS_AUTHKEY=[[SHELFFORGE_TS_AUTHKEY]]
```

Erreichbar unter `https://shelfforge.<tailnet>.ts.net` – nur im Tailnet bzw. für Leute,
denen das Gerät `shelfforge` in der Tailscale-Konsole freigegeben wurde.
