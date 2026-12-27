# Скины на сайте

Эталон — My_Stamina 3.9.44 (`16d23e0`), узел карты `core-themes` (в узле описан 3.9.26, новых файлов там нет — сверено по коду).

| Узел → файл десктопа | Файл сайта | Сверка |
|---|---|---|
| `core-themes` → `stamina/themes/*.json` | `packages/themes/*.json` | цвета, `kit`, `idea`, звания, слова — `backend/tools/sync_skins.py <My_Stamina> [--check]` |
| `core-themes` → `stamina/skinkit.py` | `theme/kit.ts`, `theme/kit.css`, `bridge/SpeedGauge.tsx`, `bridge/AccRing.tsx` | формы те же; `gauge: meter` не нарисован: в «Неоне» показания идут строкой |
| `ship-bridge` → `stamina/bridge_layouts.py` | `bridge/BridgeScreen.tsx`, `bridge/StatLine.tsx`, `kit.css` (`.bl-*`) | семь компоновок те же; в узком окне колонки уже, на телефоне — одна под другой |
| `core-screens` → `cockpit.py` `_build_classic_chrome` | `shell/ClassicHeader.tsx`, `shell/classicHeader.css` | шапка одной строкой, меню значками сверху, слева или снизу; ☰ и F8 раскрывают подписи |
| `core-screens` → `ui/timeline.py` `_draw_dash` | `kit.css` (`data-kit-dash`) | формы чёрточек те же |
| `core-themes` → `reskin.py`, `live.py` | `theme/skinStore.ts` | на сайте не нужны: стили меняются сразу, полёт остаётся |

Слова мира есть на русском, украинском, английском и немецком, как в программе; на испанском, французском и итальянском — обычные подписи.

## Сверка вида с десктопом

Снимки обеих программ: «Батискаф» — 14 экранов; остальные шесть скинов — Мостик, «Задания» и «Языки». «Мобильный модуль» не сверялся.

| Узел → файл десктопа | Файл сайта | Сверка |
|---|---|---|
| `core-screens` → `cockpit.py` `_build_body` | `ClassicHeader.tsx` (`StatusBar`) | строка состояния внизу; «На связи Орион» не показано |
| `ship-bridge` → `bridge.py`, `hud.py` | `bridge/BridgeScreen.tsx`, `kit.css` | совпало: заголовок с прогрессом, строка набора, название пальца, подсказка, приборы, клавиатура. Переводчик — своя панель |
| `missions` → `screens.py` | `missions/MissionsPanel.tsx` | совпало: новые клавиши в карточке. «Открыть все уроки» есть только на сайте; полосы «0 / 10» нет |
| `lang-hub-overview` → `languages/screen.py` | `languages/LanguagesOverview.tsx` | совпало: порядок карточек, проценты. Уровень подписан «A1», а не «Начальный» |
| `media-speedread` → `speedread/screen.py` | `speedread/SpeedOverview.tsx` | все тренажёры на обзоре; вкладки «Все книги» нет |
| `media-radio` | `index.css`, `kit.css` | панель фильтров та же; список станций разбит на страницы. «Волны скина» нет |
| `ship-comm-screen` | `comm/comm.css`, `kit.css` | лента в панели; вкладки «Этот компьютер» нет |
| `docs-system` → `docs_screen.py` | `docs/DocsPanel.tsx`, `docs.css` | список и редактор рядом от 1101 точки; до выбора документа редактор пуст, на десктопе он уже открыт |
| `ship-lounge-terraformer` | `terraformer/TerraformerBay.tsx` | панель та же; на сайте остаются полоска роботов и «Высадка на планету» |
| узла нет → «Лаборатория» | `lab/LabCanvas.tsx`, `LabPanel.tsx` | панель и пустая карта те же, фон цвета скина |

Значки меню те же, но рисует их шрифт браузера, поэтому начертание местами другое. Фон-фото («Живой космос») по умолчанию выключен, включается в «Настройках».
