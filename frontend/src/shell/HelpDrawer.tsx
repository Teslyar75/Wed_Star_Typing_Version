/** Контекстная справка F1 — порт stamina/page_help.py PageHelpDialog. */
import { GAME_TABS } from "./zones";
import { st } from "../shop/catalog";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t, getLang } from "../i18n";
import { voiceLookup } from "../theme/voice";
import { ti } from "../idle/idleI18n";
import { zt } from "../zen/zenI18n";

type Tab = string;

/** Общий блок: навигация без мыши (web) — как stamina/keynav.py. */
const KEYBOARD_NAV =
  "НАВИГАЦИЯ С КЛАВИАТУРЫ\n\n" +
  "Как на десктопе: несколько способов добраться до кнопок без мыши.\n\n" +
  "• Tab — прыжок к вкладке текущей зоны (МОСТИК / …); ещё раз Tab — к кнопкам ниже (подменю, Орион, слайды…).\n" +
  "• Shift+Tab или Esc — снять фокус с кнопок (вернуться к набору / сцене).\n" +
  "• ← → ↑ ↓ — соседняя кнопка по положению на экране (вкладки, подменю, шапка, панели).\n" +
  "• Ctrl+Home / Ctrl+End — первая / последняя кнопка в группе.\n" +
  "• Enter / Пробел — нажать кнопку в фокусе.\n" +
  "• Home — Орион · Page Up — слайды · Page Down — экран.\n" +
  "• Ctrl+1…9 — зона; Ctrl+0 — Лаборатория; F6 — цикл шапка ↔ содержимое.\n" +
  "• Ctrl+K — палитра; F1 — справка; Backspace — предыдущий раздел.\n" +
  "• Ctrl+O — общий зенит (во весь экран); Esc ×2 — выйти из зенита или свернуть окно «Опытного пилота».\n\n" +
  "Tab с мостика уводит к кнопкам (полёт ставится на паузу). Стрелки во время набора остаются в прицеле — сначала Tab.\n" +
  "В гипердрайве и играх отдыха стрелки остаются за управлением режима.";

/** Ключ вкладки → (заголовок, тело). Текст как в desktop PAGES. */
const PAGES: Record<string, { title: string; body: string }> = {
  bridge: {
    title: "МОСТИК",
    body:
      "Главный тренажёр печати.\n\n" +
      "• Печатайте строку в иллюминаторе — корабль летит вперёд.\n" +
      "• Esc — пауза; F5 — начать упражнение заново.\n" +
      "• Ctrl+M — дзен-портал (набор как Monkeytype, текст с мостика). Esc — заново, Esc Esc — на борт.\n" +
      "• Зелёные/красные зоны на клавиатуре подсказывают пальцы.\n" +
      "• После миссии смотрите отчёт: скорость, точность, слабые клавиши.",
  },
  missions: {
    title: "МИССИИ",
    body:
      "Курс из 20 миссий на раскладку (EN / RU).\n\n" +
      "• Открывайте миссии по порядку — следующие открываются после цели.\n" +
      "• «Ремонт систем» тренирует буквы, на которых вы чаще ошибаетесь.\n" +
      "• Цель миссии: нужная скорость при точности ≥ порога.",
  },
  cargo: {
    title: "СВОЙ ТЕКСТ",
    body:
      "Доставка вашего текста в тренажёр.\n\n" +
      "• Вставьте или введите текст; опции обработки — справа.\n" +
      "• «На мостик» — старт печати.\n" +
      "• Прогресс сохраняется; тот же текст попадает в библиотеку скорочтения.",
  },
  log: {
    title: "БОРТЖУРНАЛ",
    body:
      "История полётов: миссии, свой текст, статистика.\n\n" +
      "• Смотрите скорость, точность и опыт (XP).\n" +
      "• Можно повторить недавнее упражнение.\n" +
      "• MONKEYTYPE — прогресс с monkeytype.com (только чтение): введите ник и нажмите «Обновить». " +
      "Общая таблица объединяет рекорды Star Typing и Monkeytype.",
  },
  english: {
    title: "АНГЛИЙСКИЙ",
    body:
      "Обучение английскому: звёздные карты, CEFR, наборы, склад, глаголы, книги и грамматика.\n\n" +
      "• Обзор — цель дня, повторение (SM-2) и телеметрия пилота.\n" +
      "• Карты / CEFR / Наборы — стрелки ←→↑↓ по плиткам, PgUp/PgDn — страницы, Enter — открыть.\n" +
      "• Склад — полки «На складе / В работе / Отработано / Сегодня повторить», фильтр сложности, «Открыть» ведёт в карточку качества (перевод, чтение, аудио). O — фокус, T — подсказка, Esc — назад. «В набор» возвращает слово в список набора.\n" +
      "• Глаголы — 12 времён и 5 лиц: F2 — справочник 12 времён, O — портал спряжения (вся таблица), T — перевод.\n" +
      "• Из книги — карточки предложений из ваших книг: произнесите вслух, T — подсказка, 1–4 — оценка SM-2.\n" +
      "• Грамматика — уроки A1–C2, кнопка «Экран» скрывает лишнее (Esc — вернуть).\n" +
      "• Озвучка (Настройки → Голос): HD-нейроголоса с кэшем или системный голос браузера.",
  },
  orion: {
    title: "ОРИОН",
    body:
      "Бортовой ИИ-помощник и навигатор.\n\n" +
      "• Home из любой зоны — быстрый голосовой или текстовый запрос Ориону.\n" +
      "• История бесед сохраняется; доступно переключение диалогов и поиск по сообщениям.\n" +
      "• Esc — отменить запись или закрыть подсказку.",
  },
  languages: {
    title: "ИНОСТРАННЫЕ ЯЗЫКИ",
    body:
      "Модуль изучения слов: карты, сканер, миссии, карточки.\n\n" +
      "• Подразделы — верхняя полоса вкладок.\n" +
      "• Сетка языков и наборов — стрелки ←→↑↓, PgUp/PgDn — страницы, Enter — открыть.\n" +
      "• Сканер — быстрый переход к слову и тренировка.\n" +
      "• Из книги — карточки предложений с микрофоном, удержанием T и оценкой SM-2 (1–4).\n" +
      "• F1 — справка текущего подраздела.\n\n" +
      "ГОЛОС ОЗВУЧКИ (Английский → Настройки)\n\n" +
      "• Движок HD — нейроголоса Microsoft (Aria, Jenny, Guy, Brian, Sonia, Ryan…) с сервера: " +
      "одинаково чистое произношение в Chrome, Firefox, Edge и Safari. Фразы кэшируются на диске.\n" +
      "• Движок «Браузер» — голоса самой системы; работает без сети. Авто-выбор: Microsoft Natural → Google US/UK English → прочие сетевые → любой en-*.\n" +
      "• Если HD недоступен (нет интернета), звучит лучший голос браузера автоматически.\n" +
      "• Метки: HD — нейроголос, NET — сетевой/улучшенный, STD — старый синтезатор.\n" +
      "• Язык — отдельный голос для каждого из семи языков; акцент US/UK/AU/CA/IE/IN — фильтр.\n" +
      "• Клавиши: Tab — к сетке голосов; стрелки/Home/End — по голосам; Enter — выбрать; Пробел или P — прослушать; ползунок ← → — скорость.",
  },
  speedread: {
    title: "СКОРОЧТЕНИЕ",
    body:
      "RSVP-гипердрайв, книга, тренажёры, журнал.\n\n" +
      "• Выберите книгу на полке — перевод прогревается до входа в гипердрайв.\n" +
      "• Esc / Пробел — пауза; T — перевод под словом.\n" +
      "• Gutenberg / bilinguis — свободные книги на полку.\n\n" +
      "КНИГА\n\n" +
      "• «ВСЛУХ» — плеер: живой голос по языку книги, скорость, таймер сна. Пробел — пауза.\n" +
      "• Правая кнопка по слову — перевод, чтение с этого места, выделение и заметка.\n" +
      "• Ctrl+F — поиск, Ctrl+D — закладка, ★ — все закладки и заметки. Они хранятся в этом браузере.",
  },
  shop: {
    get title() { return st("title"); },
    get body() { return st("help"); },
  },
  terraformer: {
    title: "ТЕРРАФОРМЕР",
    body:
      "Стратегия планеты: копай, строй, выполняй задания-тревоги и расти вместе с языком.\n\n" +
      "• Уровни A1…C2 — 8 сегментов шкалы языка.\n" +
      "• Ангар — терраформеры двух линеек (CEFR + частотные наборы).\n" +
      "• Тренажёр — карта с туманом войны, отряд, здания, специя, песчаный червь.\n" +
      "• Клавиши: WASD/стрелки — камера, Пробел — копать, E — блок, Q — находки, B — стройка, G — галерея, T — задания, N — стройка, X — отряд.\n" +
      "• ПКМ — рамка/приказ, СКМ — панорама, Ctrl+колесо — зум. F1 — справка этапа. F4 — Vim-ход.\n" +
      "• ⛶ / Ctrl+O — на весь экран, Esc Esc — выход.",
  },
  lounge: {
    title: "ОТДЫХ",
    body:
      "Комната отдыха делится на четыре части — кнопки сверху.\n\n" +
      "• «Игры» — тетрис, змейка, арканоид и стратегия «Терраформер», рекорды сохраняются.\n" +
      "• «Тренажёры» — VIM, Docker, Linux и PowerShell. В терминалах: Enter — выполнить, Tab — автодополнение, ↑↓ — история, Ctrl+L — очистить, F2 — учебник.\n" +
      "• «Курсы» — языки и базы данных, веб, данные и ИИ, инженерия.\n" +
      "• «Мастерская» — большие проекты по шагам: в конце у вас работающее приложение.\n" +
      "• Esc — пауза, закрыть учебник или выйти в лобби.",
  },
  radio: {
    title: "РАДИОРУБКА",
    body:
      "Радиорубка: станции и приёмник.\n\n" +
      "• Избранное, поиск станций, шкала громкости.\n" +
      "• Во время набора на мостике радио звучит тише.\n" +
      "• Плеер «Опытного пилота» перетаскивается за заголовок в любое место экрана; двойной щелчок по заголовку возвращает его на место.\n" +
      "• Подстраница «эфир» здесь — вещание станции, не чат экипажа.",
  },
  comm: {
    title: "ЭФИР",
    body:
      "Эфир — связь экипажа на разных языках.\n\n" +
      "• Общий чат — один для всех. Сообщения на чужом языке показаны на языке интерфейса; кнопка «Оригинал» вернёт исходный текст. Выключается кнопкой «Автоперевод».\n" +
      "• Комнаты — по изучаемым языкам и для вопросов. В языковых комнатах перевод только по кнопке: там практикуются.\n" +
      "• Личные — переписка двоих. Первое сообщение приходит как запрос, картинки можно слать после согласия. Перевод работает, только если его разрешили оба: тексты уходят в Google.\n" +
      "• Картинки: кнопка 📎 или Ctrl+V; до четырёх, до 8 МБ каждая. Данные о месте съёмки стираются.\n" +
      "• ⋯ у сообщения — изменить, удалить, пожаловаться, заблокировать, написать лично.\n" +
      "• ✉ в шапке — окно личной переписки. Оно остаётся на экране при переходе из отсека в отсек.",
  },
  docs: {
    title: "ДОКУМЕНТЫ",
    body:
      "Бортовой блокнот пилота: тексты, блок-схемы и макеты сайтов. Документы лежат в профиле, не в файлах браузера.\n\n" +
      "• «+ НОВЫЙ» — чистый документ, ▾ — заготовки. «+ СХЕМА ▾» — отдельная блок-схема или макет сайта.\n" +
      "• «СХЕМА ▾» в редакторе вставляет схему в текст, «ПРАВИТЬ» под текстом открывает её снова. Из списка шагов схема строится сама.\n" +
      "• Картинки: кнопка, Ctrl+V или перетащить файл в текст. В тексте картинка — короткая метка.\n" +
      "• Без мыши: Tab — по фигурам, 1–9 — новая фигура, N — следующий шаг, C — стрелка, Enter — надпись, Ctrl+Z — отменить, Esc — назад.\n" +
      "• Экспорт .stdoc открывается в программе на компьютере вместе со схемами, и наоборот. Макет выгружается и страницами HTML.\n" +
      "• Текст сохраняется сам; если документ изменили в другом сеансе, своё можно сохранить копией.\n" +
      "• Версии — снимки не чаще чем раз в 10 минут, последние 20: сначала посмотреть, потом вернуть.\n" +
      "• Поиск смотрит весь текст и надписи схем. Печать и PDF — кнопка «Печать».",
  },
  lab: {
    title: "ЛАБОРАТОРИЯ",
    body:
      "Созвездия знаний пилота — живая сущность из выученных слов, книг и печати.\n\n" +
      "ТРИ УРОВНЯ\n\n" +
      "• Визуальный (по умолчанию) — кластеры и мерцающая сущность, без отдельных слов.\n" +
      "• Рабочий — клик по фрагменту: детали выбранной звезды и прямые связи (порции по 20, «Показать ещё»).\n" +
      "• Полный слепок — отдельная кнопка; JSON чанками с прогрессом/отменой для сущности и агента.\n\n" +
      "• Ctrl+0 — открыть зону; F1 — эта справка (вкладки уровней / управления).",
  },
  "lab.controls": {
    title: "ЛАБОРАТОРИЯ · УПРАВЛЕНИЕ",
    body:
      "Жесты карты знаний\n\n" +
      "• Ctrl+колёсико — зум точно к точке под курсором (точка неподвижна).\n" +
      "• Колёсико без Ctrl — как обычно (не зум карты).\n" +
      "• ЛКМ + перетаскивание — орбита 3D (yaw/pitch с ограничением).\n" +
      "• Короткий клик — выбор (не орбита): на визуальном — фрагмент; на рабочем — звезда и связи.\n" +
      "• 1∶1 / Ctrl+Home — сброс вида (не Ctrl+0 — он занят зоной).\n" +
      "• Tab / Shift+Tab в справке — уровни ↔ управление.",
  },
  settings: {
    title: "НАСТРОЙКИ",
    body:
      "Бортовые системы всего пульта.\n\n" +
      "• Язык интерфейса, звук, звёздное поле.\n" +
      "• Экипаж, скины, библиотека, читалка.\n" +
      "• Слайды — свои фотографии с компьютера, их порядок и подписи; простой и радио.\n\n" +
      "ГИД (Настройки → Гид)\n\n" +
      "• Выбор гида или «Без гида»; частота подсказок: часто / обычно / редко / выкл (только звания и сюжет).\n" +
      "• Голос вкл/выкл и громкость (▮…▮▮▮▮), «Прослушать» — образец.\n" +
      "• «Знакомство» — повторить первый диалог; «Сбросить» — снова рассказать о зонах и вернуть подсказки, скрытые через Shift+Esc.\n" +
      "• В окне гида: Enter / Пробел — дальше, Esc — закрыть, Shift+Esc — больше не показывать, V — голос.\n" +
      "• Tab / стрелки — по кнопкам, Enter — выбрать.",
  },
};

type Props = {
  tab: Tab;
  open: boolean;
  onClose: () => void;
  /** ПОЛНАЯ ИНСТРУКЦИЯ — как desktop PageHelpDialog._full_help */
  onFullHelp?: () => void;
};

/** «Ангар» и «Лаборатория» — вкладки игры, но справка у них своя, как на десктопе. */
function helpTab(tab: Tab): Tab {
  const inside = tab === "lounge" ? document.querySelector<HTMLElement>('.pl-tabs [aria-pressed="true"]')?.dataset.tab : undefined;
  return Object.entries(GAME_TABS).find(([, id]) => id === inside)?.[0] as Tab ?? tab;
}

export default function HelpDrawer({ tab, open, onClose, onFullHelp }: Props) {
  /** Зафиксировать вкладку в момент открытия — смена раздела не подменяет текст. */
  const lockedTab = useRef(tab);
  const wasOpen = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [labHelpPage, setLabHelpPage] = useState<"lab" | "lab.controls">("lab");
  if (open && !wasOpen.current) lockedTab.current = helpTab(tab);
  wasOpen.current = open;

  useEffect(() => {
    if (open) setLabHelpPage("lab");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "F1") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (lockedTab.current === "lab" && e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        setLabHelpPage((p) => (e.shiftKey ? (p === "lab" ? "lab.controls" : "lab") : p === "lab" ? "lab.controls" : "lab"));
        return;
      }
      const box = bodyRef.current;
      if (box && ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "ArrowDown") box.scrollBy({ top: 64 });
        else if (e.key === "ArrowUp") box.scrollBy({ top: -64 });
        else if (e.key === "PageDown") box.scrollBy({ top: Math.max(160, box.clientHeight - 40) });
        else if (e.key === "PageUp") box.scrollBy({ top: -Math.max(160, box.clientHeight - 40) });
        else if (e.key === "Home") box.scrollTo({ top: 0 });
        else if (e.key === "End") box.scrollTo({ top: box.scrollHeight });
      }
    };
    /* capture: закрыть до App.toggle, чтобы F1 не открыл снова */
    window.addEventListener("keydown", onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;
  const helpKey = lockedTab.current === "lab" ? labHelpPage : lockedTab.current;
  const page = PAGES[helpKey] || PAGES.bridge!;
  /* Скин-мир: что значат слова оболочки в текущем скине (voice pack `skin.help`). */
  const skinHelp = t("skin.help") !== "skin.help" ? t("skin.help") : "";

  /* Portal в body: иначе .cockpit > * { position:relative } ломает fixed — справка уезжает вниз страницы. */
  return createPortal(
    <div
      className="help-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("help")}
      onClick={onClose}
    >
      <aside className="help-modal inst-panel" onClick={(e) => e.stopPropagation()}>
        <header className="help-modal-h">
          <div className="help-modal-h-left">
            <span className="help-q" aria-hidden>
              ?
            </span>
            <div>
              <h2 className="route-title">{voiceLookup(`help.${lockedTab.current}`, getLang()) ?? page.title}</h2>
              <span className="muted help-how">{t("help_how")}</span>
            </div>
          </div>
          <button type="button" className="hud-btn amber" onClick={onClose}>
            {t("close")} Esc
          </button>
        </header>
        {lockedTab.current === "lab" ? (
          <div className="help-lab-tabs" data-nav-group="help-lab">
            <button
              type="button"
              className={`hud-btn ${labHelpPage === "lab" ? "amber" : ""}`}
              onClick={() => setLabHelpPage("lab")}
            >
              Уровни
            </button>
            <button
              type="button"
              className={`hud-btn ${labHelpPage === "lab.controls" ? "amber" : ""}`}
              onClick={() => setLabHelpPage("lab.controls")}
            >
              Управление
            </button>
          </div>
        ) : null}
        <div className="help-modal-body" ref={bodyRef}>
          {(t(page.body) || page.body).split("\n").map((line, i) =>
            line.trim() === "" ? <br key={i} /> : <p key={i}>{line}</p>,
          )}
          {lockedTab.current === "languages" ? <p>{t("Удерживайте слово в предложении: откроются перевод и отметки «Знаю» и «Не знаю».")}</p> : null}
          {lockedTab.current === "bridge" ? (
            <>
              <hr className="help-sep" />
              <p className="help-zen">{zt("help")}</p>
            </>
          ) : null}
          {lockedTab.current === "settings" ? (
            <>
              <hr className="help-sep" />
              <p className="help-idle">{ti("help")}</p>
            </>
          ) : null}
          {skinHelp ? (
            <>
              <hr className="help-sep" />
              <p className="help-skin">{skinHelp}</p>
            </>
          ) : null}
          <hr className="help-sep" />
          {KEYBOARD_NAV.split("\n").map((line, i) =>
            line.trim() === "" ? <br key={`k${i}`} /> : <p key={`k${i}`}>{line}</p>,
          )}
        </div>
        <footer className="help-modal-actions">
          {onFullHelp ? (
            <button
              type="button"
              className="hud-btn"
              onClick={() => {
                onClose();
                onFullHelp();
              }}
            >
              {t("help_full")}
            </button>
          ) : (
            <span className="muted help-modal-foot">F1 · Esc</span>
          )}
          <button type="button" className="hud-btn amber" onClick={onClose}>
            {t("close")} Esc
          </button>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
