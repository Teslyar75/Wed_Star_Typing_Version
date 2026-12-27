# Скины на сайте

Эталон — My_Stamina 3.9.44 (`16d23e0`), узел карты `core-themes` (в узле описан 3.9.26, новых файлов там нет — сверено по коду).

| Узел → файл десктопа | Файл сайта | Сверка |
|---|---|---|
| `core-themes` → `stamina/themes/*.json` | `packages/themes/*.json` | цвета, `kit`, `idea`, звания, слова — `backend/tools/sync_skins.py <My_Stamina> [--check]` |
| `core-themes` → `stamina/skinkit.py` | `theme/kit.ts`, `theme/kit.css`, `bridge/SpeedGauge.tsx`, `bridge/AccRing.tsx` | формы те же; `gauge: meter` не нарисован: в «Неоне» показания идут строкой |
| `ship-bridge` → `stamina/bridge_layouts.py` | `bridge/BridgeScreen.tsx`, `bridge/StatLine.tsx`, `kit.css` (`.bl-*`) | семь компоновок те же; в узком окне колонки уже, на телефоне — одна под другой |
| `core-screens` → `cockpit.py` `_build_classic_chrome` | `App.tsx` (`zonesNav`) | место меню то же; на сайте оно всегда с подписями |
| `core-screens` → `ui/timeline.py` `_draw_dash` | `kit.css` (`data-kit-dash`) | формы чёрточек те же |
| `core-themes` → `reskin.py`, `live.py` | `theme/skinStore.ts` | на сайте не нужны: стили меняются сразу, полёт остаётся |

Слова мира есть на русском, украинском, английском и немецком, как в программе; на испанском, французском и итальянском — обычные подписи.
