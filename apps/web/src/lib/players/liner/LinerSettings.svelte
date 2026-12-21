<script lang="ts">
  import { onDestroy } from "svelte";
  import LinerAccentPicker from "./LinerAccentPicker.svelte";
  import LinerIcon from "./LinerIcon.svelte";
  import LinerPixelMascot from "./LinerPixelMascot.svelte";
  import LinerThemePicker from "./LinerThemePicker.svelte";
  import { formatShortcut } from "./themes.ts";
  import type {
    LinerLocale,
    LinerOptions,
    OverlayPosition,
    ThemeMode,
  } from "./types.ts";

  // Port of SettingsModal + AppearanceTab + OverlayTab: 940px dialog (720px
  // tall, max 90vh), 240px sidebar on canvas, rounded-14 page card, header with
  // title/description/close, interface group with Appearance and Overlay tabs.
  // Overlay tab: enable toggle, position segmented control, shortcut recorder
  // (default Alt+Shift+O, Escape cancels, reset button), auto-show on minimize
  // / always on top / auto-show on blur / remember position / show lyrics /
  // open on double click, disabled block opacity-40 grayscale, and the mascot
  // easter egg after clicking the Overlay nav five times (3px mascot).
  const SETTINGS_MASCOT_PIXEL = 3;
  const DEFAULT_SHORTCUT = "Alt+Shift+O";

  const STRINGS: Record<
    LinerLocale,
    {
      settings: string;
      interface: string;
      appearance: string;
      appearanceDesc: string;
      overlay: string;
      overlayDesc: string;
      search: string;
      appearanceTab: string;
      appearanceTabDesc: string;
      overlayTab: string;
      overlayTabDesc: string;
      language: string;
      languageDesc: string;
      theme: string;
      themeDesc: string;
      themeSystem: string;
      themeLight: string;
      themeDark: string;
      accent: string;
      accentDesc: string;
      popupMorph: string;
      popupMorphDesc: string;
      rememberBounds: string;
      rememberBoundsDesc: string;
      sidebar: string;
      showCached: string;
      showCachedDesc: string;
      showLocal: string;
      showLocalDesc: string;
      pinnedOnly: string;
      pinnedOnlyDesc: string;
      enabled: string;
      enabledDesc: string;
      position: string;
      positionDesc: string;
      topLeft: string;
      topCenter: string;
      topRight: string;
      shortcut: string;
      shortcutDesc: string;
      resetShortcut: string;
      autoMinimize: string;
      autoMinimizeDesc: string;
      alwaysOnTop: string;
      alwaysOnTopDesc: string;
      autoBlur: string;
      autoBlurDesc: string;
      rememberPosition: string;
      rememberPositionDesc: string;
      showLyrics: string;
      showLyricsDesc: string;
      openOnDoubleClick: string;
      openOnDoubleClickDesc: string;
      mascot: string;
      mascotDesc: string;
      close: string;
    }
  > = {
    en: {
      settings: "Settings",
      interface: "Interface",
      appearance: "Appearance",
      appearanceDesc: "Customize how Liner looks and behaves.",
      overlay: "Overlay",
      overlayDesc: "Configure the floating desktop mini player.",
      search: "Search settings",
      appearanceTab: "Appearance",
      appearanceTabDesc: "Theme, accent color, language and interface options.",
      overlayTab: "Overlay",
      overlayTabDesc: "Control the floating overlay player and its shortcut.",
      language: "Language",
      languageDesc: "Choose the language used across the app.",
      theme: "Theme",
      themeDesc: "Pick a theme or follow the system preference.",
      themeSystem: "System",
      themeLight: "Light",
      themeDark: "Dark",
      accent: "Accent color",
      accentDesc: "Used for controls, highlights and the like button.",
      popupMorph: "Popup morph",
      popupMorphDesc: "Popups grow out of the button that opened them.",
      rememberBounds: "Remember window bounds",
      rememberBoundsDesc: "Reopen the app at its last window position and size.",
      sidebar: "Sidebar",
      showCached: "Show cached",
      showCachedDesc: "Show cached tracks in the library sidebar.",
      showLocal: "Show local files",
      showLocalDesc: "Show local music in the library sidebar.",
      pinnedOnly: "Pinned only",
      pinnedOnlyDesc: "Only show pinned items in the sidebar.",
      enabled: "Enable overlay",
      enabledDesc: "Show a floating miniature player above other windows.",
      position: "Position",
      positionDesc: "Choose where the overlay appears on your desktop.",
      topLeft: "Top Left",
      topCenter: "Top Middle",
      topRight: "Top Right",
      shortcut: "Global shortcut",
      shortcutDesc:
        "Toggle the desktop overlay from any application across the system.",
      resetShortcut: "Reset to Alt+Shift+O",
      autoMinimize: "Auto-show on minimize",
      autoMinimizeDesc: "Automatically show the overlay when Liner is minimized.",
      alwaysOnTop: "Always on top",
      alwaysOnTopDesc: "Keep the overlay floating above other windows.",
      autoBlur: "Open when the app is not in focus",
      autoBlurDesc: "Bring the overlay up whenever the main window loses focus.",
      rememberPosition: "Remember position",
      rememberPositionDesc:
        "Reopen the overlay where you last left it instead of the chosen corner.",
      showLyrics: "Show lyrics",
      showLyricsDesc: "Show the line being sung under the overlay.",
      openOnDoubleClick: "Open the app on double click",
      openOnDoubleClickDesc: "Double click the overlay to bring up the main window.",
      mascot: "Pixel mascot",
      mascotDesc:
        "A tiny dancing mascot that hops along the overlay while music plays.",
      close: "Close",
    },
    ru: {
      settings: "Настройки",
      interface: "Интерфейс",
      appearance: "Оформление",
      appearanceDesc: "Настройте внешний вид и поведение Liner.",
      overlay: "Оверлей",
      overlayDesc: "Настройте плавающий мини-плеер на рабочем столе.",
      search: "Поиск настроек",
      appearanceTab: "Оформление",
      appearanceTabDesc: "Тема, акцентный цвет, язык и параметры интерфейса.",
      overlayTab: "Оверлей",
      overlayTabDesc: "Плавающий плеер и глобальная горячая клавиша.",
      language: "Язык",
      languageDesc: "Выберите язык приложения.",
      theme: "Тема",
      themeDesc: "Выберите тему или следуйте системной.",
      themeSystem: "Системная",
      themeLight: "Светлая",
      themeDark: "Тёмная",
      accent: "Акцентный цвет",
      accentDesc: "Используется для элементов управления, выделений и лайка.",
      popupMorph: "Морфинг попапов",
      popupMorphDesc: "Попапы раскрываются из кнопки, которая их открыла.",
      rememberBounds: "Запоминать размер окна",
      rememberBoundsDesc: "Открывать приложение в последней позиции и размере.",
      sidebar: "Боковая панель",
      showCached: "Показывать кэш",
      showCachedDesc: "Показывать кэшированные треки в боковой панели.",
      showLocal: "Показывать локальные файлы",
      showLocalDesc: "Показывать локальную музыку в боковой панели.",
      pinnedOnly: "Только закреплённые",
      pinnedOnlyDesc: "Показывать в панели только закреплённые элементы.",
      enabled: "Включить оверлей",
      enabledDesc: "Показывать плавающий мини-плеер поверх других окон.",
      position: "Позиция",
      positionDesc: "Где оверлей появляется на рабочем столе.",
      topLeft: "Сверху слева",
      topCenter: "Сверху по центру",
      topRight: "Сверху справа",
      shortcut: "Глобальная горячая клавиша",
      shortcutDesc: "Переключать оверлей из любого приложения.",
      resetShortcut: "Сбросить на Alt+Shift+O",
      autoMinimize: "Показывать при сворачивании",
      autoMinimizeDesc: "Автоматически показывать оверлей при сворачивании Liner.",
      alwaysOnTop: "Поверх всех окон",
      alwaysOnTopDesc: "Оставлять оверлей поверх других окон.",
      autoBlur: "Открывать без фокуса",
      autoBlurDesc: "Показывать оверлей, когда главное окно теряет фокус.",
      rememberPosition: "Запоминать позицию",
      rememberPositionDesc:
        "Открывать оверлей там, где вы его оставили, а не в выбранном углу.",
      showLyrics: "Показывать текст",
      showLyricsDesc: "Показывать поющуюся строку под оверлеем.",
      openOnDoubleClick: "Открывать приложение двойным кликом",
      openOnDoubleClickDesc: "Двойной клик по оверлею открывает главное окно.",
      mascot: "Пиксельный маскот",
      mascotDesc:
        "Маленький танцующий маскот, который прыгает по оверлею под музыку.",
      close: "Закрыть",
    },
    uk: {
      settings: "Налаштування",
      interface: "Інтерфейс",
      appearance: "Оформлення",
      appearanceDesc: "Налаштуйте вигляд і поведінку Liner.",
      overlay: "Оверлей",
      overlayDesc: "Налаштуйте плаваючий міні-плеєр на робочому столі.",
      search: "Пошук налаштувань",
      appearanceTab: "Оформлення",
      appearanceTabDesc: "Тема, акцентний колір, мова та параметри інтерфейсу.",
      overlayTab: "Оверлей",
      overlayTabDesc: "Плаваючий плеєр і глобальна гаряча клавіша.",
      language: "Мова",
      languageDesc: "Виберіть мову застосунку.",
      theme: "Тема",
      themeDesc: "Виберіть тему або дотримуйтеся системної.",
      themeSystem: "Системна",
      themeLight: "Світла",
      themeDark: "Темна",
      accent: "Акцентний колір",
      accentDesc: "Використовується для елементів керування, виділень і лайка.",
      popupMorph: "Морфінг попапів",
      popupMorphDesc: "Попапи розкриваються з кнопки, що їх відкрила.",
      rememberBounds: "Запам'ятовувати розмір вікна",
      rememberBoundsDesc: "Відкривати застосунок у останній позиції та розмірі.",
      sidebar: "Бічна панель",
      showCached: "Показувати кеш",
      showCachedDesc: "Показувати кешовані треки в бічній панелі.",
      showLocal: "Показувати локальні файли",
      showLocalDesc: "Показувати локальну музику в бічній панелі.",
      pinnedOnly: "Лише закріплені",
      pinnedOnlyDesc: "Показувати в панелі лише закріплені елементи.",
      enabled: "Увімкнути оверлей",
      enabledDesc: "Показувати плаваючий міні-плеєр поверх інших вікон.",
      position: "Позиція",
      positionDesc: "Де оверлей з'являється на робочому столі.",
      topLeft: "Зверху ліворуч",
      topCenter: "Зверху по центру",
      topRight: "Зверху праворуч",
      shortcut: "Глобальна гаряча клавіша",
      shortcutDesc: "Перемикати оверлей з будь-якого застосунку.",
      resetShortcut: "Скинути на Alt+Shift+O",
      autoMinimize: "Показувати при згортанні",
      autoMinimizeDesc: "Автоматично показувати оверлей при згортанні Liner.",
      alwaysOnTop: "Поверх усіх вікон",
      alwaysOnTopDesc: "Залишати оверлей поверх інших вікон.",
      autoBlur: "Відкривати без фокусу",
      autoBlurDesc: "Показувати оверлей, коли головне вікно втрачає фокус.",
      rememberPosition: "Запам'ятовувати позицію",
      rememberPositionDesc:
        "Відкривати оверлей там, де ви його залишили, а не в обраному кутку.",
      showLyrics: "Показувати текст",
      showLyricsDesc: "Показувати рядок, що співається, під оверлеєм.",
      openOnDoubleClick: "Відкривати застосунок подвійним кліком",
      openOnDoubleClickDesc: "Подвійний клік по оверлею відкриває головне вікно.",
      mascot: "Піксельний маскот",
      mascotDesc:
        "Маленький танцюючий маскот, що стрибає по оверлею під музику.",
      close: "Закрити",
    },
  };

  let {
    open = false,
    options,
    playing = false,
    themeDark = true,
    onUpdate,
    onClose,
    onResetOverlayShortcut,
  }: {
    open?: boolean;
    options: LinerOptions;
    playing?: boolean;
    themeDark?: boolean;
    onUpdate?: (patch: Partial<LinerOptions>) => void;
    onClose?: () => void;
    onResetOverlayShortcut?: (shortcut: string) => void;
  } = $props();

  let activeTab = $state<"Appearance" | "Overlay">("Appearance");
  let searchQuery = $state("");
  let overlayTabClicks = 0;
  let mascotUnlocked = $state(options.overlay.mascotUnlocked);
  let recording = $state(false);
  let heldModifiers = $state<string[]>([]);
  let recordButtonEl = $state<HTMLButtonElement | null>(null);

  const locale = $derived(options.locale ?? "en");
  const t = $derived(STRINGS[locale] ?? STRINGS.en);

  $effect(() => {
    if (options.overlay.mascotUnlocked) mascotUnlocked = true;
  });

  const themeOptions = $derived([
    { value: "system" as ThemeMode, label: t.themeSystem },
    { value: "light" as ThemeMode, label: t.themeLight },
    { value: "dark" as ThemeMode, label: t.themeDark },
  ]);

  const positionOptions = $derived([
    { value: "top-left" as OverlayPosition, label: t.topLeft },
    { value: "top-center" as OverlayPosition, label: t.topCenter },
    { value: "top-right" as OverlayPosition, label: t.topRight },
  ]);

  function updateOverlay(patch: Partial<LinerOptions["overlay"]>) {
    onUpdate?.({ overlay: { ...options.overlay, ...patch } });
  }

  function selectTab(tab: "Appearance" | "Overlay") {
    activeTab = tab;
    if (tab === "Overlay") {
      overlayTabClicks += 1;
      if (overlayTabClicks >= 5 && !mascotUnlocked) {
        mascotUnlocked = true;
        updateOverlay({ mascotUnlocked: true });
      }
    }
  }

  function displayShortcut(accelerator: string): string {
    if (!accelerator) return "None";
    return formatShortcut(
      accelerator
        .split("+")
        .map((part) => {
          if (part === "Control" || part === "CommandOrControl") return "Ctrl";
          if (part === "Command") return "Cmd";
          return part;
        })
        .join("+"),
    );
  }

  function normalizeKeyFromEvent(event: KeyboardEvent): string | null {
    const key = event.key;
    if (["Control", "Shift", "Alt", "Meta", "AltGraph"].includes(key)) return null;
    if (key === " ") return "Space";
    if (key.length === 1) return key.toUpperCase();
    return key; // F1..F24, arrows, etc.
  }

  function startRecording() {
    heldModifiers = [];
    recording = !recording;
  }

  function handleRecorderKeyDown(event: KeyboardEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      heldModifiers = [];
      recording = false;
      return;
    }
    const parts: string[] = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Cmd");
    heldModifiers = parts;
    const name = normalizeKeyFromEvent(event);
    if (!name) return;
    const hasModifier = event.ctrlKey || event.altKey || event.shiftKey || event.metaKey;
    const isFKey = /^F\d{1,2}$/i.test(name);
    if (!hasModifier && !isFKey) return;
    const accelerator = [...parts, name].join("+");
    updateOverlay({ shortcut: accelerator });
    heldModifiers = [];
    recording = false;
  }

  let docMouseListener: ((event: MouseEvent) => void) | null = null;

  $effect(() => {
    if (!recording) {
      heldModifiers = [];
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => handleRecorderKeyDown(event);
    const handleKeyUp = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const parts: string[] = [];
      if (event.ctrlKey) parts.push("Ctrl");
      if (event.altKey) parts.push("Alt");
      if (event.shiftKey) parts.push("Shift");
      if (event.metaKey) parts.push("Cmd");
      heldModifiers = parts;
    };
    const handleMouseDown = (event: MouseEvent) => {
      if (recordButtonEl && !recordButtonEl.contains(event.target as Node)) {
        heldModifiers = [];
        recording = false;
      }
    };
    const handleBlur = () => {
      heldModifiers = [];
      recording = false;
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("blur", handleBlur);
    docMouseListener = handleMouseDown;
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("blur", handleBlur);
      if (docMouseListener === handleMouseDown) docMouseListener = null;
    };
  });

  $effect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !recording) {
        event.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  onDestroy(() => {
    if (recording) recording = false;
  });

  function matchesSearch(title: string, description?: string): boolean {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      title.toLowerCase().includes(q) ||
      (description ? description.toLowerCase().includes(q) : false)
    );
  }
</script>

{#if open}
  <div class="liner-settings-backdrop" role="presentation" onclick={() => !recording && onClose?.()}>
    <div
      role="dialog"
      aria-label={t.settings}
      aria-modal="true"
      class="liner-settings"
      data-theme={themeDark ? "dark" : "light"}
      onclick={(event) => event.stopPropagation()}
    >
      <aside class="liner-settings__sidebar">
        <div class="liner-settings__search">
          <input
            type="search"
            value={searchQuery}
            oninput={(event) => (searchQuery = event.currentTarget.value)}
            placeholder={t.search}
            aria-label={t.search}
            class="liner-settings__search-input"
          />
        </div>
        <nav role="tablist" aria-label={t.settings} class="liner-settings__nav">
          <span class="liner-settings__group-label">{t.interface}</span>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "Appearance"}
            class="liner-settings__nav-item"
            class:liner-settings__nav-item--active={activeTab === "Appearance"}
            onclick={() => selectTab("Appearance")}
          >
            <LinerIcon name="refresh" size={16} />
            <span>{t.appearance}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "Overlay"}
            class="liner-settings__nav-item"
            class:liner-settings__nav-item--active={activeTab === "Overlay"}
            onclick={() => selectTab("Overlay")}
          >
            <LinerIcon name="music" size={16} />
            <span>{t.overlay}</span>
          </button>
        </nav>
      </aside>

      <div class="liner-settings__page">
        <header class="liner-settings__header">
          <div class="liner-settings__header-text">
            <h3>{activeTab === "Appearance" ? t.appearanceTab : t.overlayTab}</h3>
            <p>
              {activeTab === "Appearance" ? t.appearanceTabDesc : t.overlayTabDesc}
            </p>
          </div>
          <button
            type="button"
            class="liner-settings__close"
            aria-label={t.close}
            onclick={() => onClose?.()}
          >
            <LinerIcon name="close" size={17} />
          </button>
        </header>

        <div class="liner-settings__content">
          {#if activeTab === "Appearance"}
            <div class="liner-settings__body">
              {#if matchesSearch(t.interface, t.appearanceDesc)}
                <section class="liner-settings__section">
                  <div class="liner-settings__card">
                    {#if matchesSearch(t.language, t.languageDesc)}
                      <div class="liner-settings__row">
                        <div class="liner-settings__row-text">
                          <span class="liner-settings__row-title">{t.language}</span>
                          <span class="liner-settings__row-desc">{t.languageDesc}</span>
                        </div>
                        <div class="liner-settings__control">
                          <select
                            class="liner-settings__select"
                            aria-label={t.language}
                            value={options.locale}
                            onchange={(event) =>
                              onUpdate?.({
                                locale: event.currentTarget.value as LinerLocale,
                              })}
                          >
                            <option value="en">English</option>
                            <option value="ru">Русский</option>
                            <option value="uk">Українська</option>
                          </select>
                        </div>
                      </div>
                    {/if}

                    {#if matchesSearch(t.theme, t.themeDesc)}
                      <div class="liner-settings__block">
                        <div class="liner-settings__row-text">
                          <span class="liner-settings__row-title">{t.theme}</span>
                          <span class="liner-settings__row-desc">{t.themeDesc}</span>
                        </div>
                        <LinerThemePicker
                          value={options.theme}
                          options={themeOptions}
                          label={t.theme}
                          onChange={(mode) => onUpdate?.({ theme: mode })}
                        />
                      </div>
                    {/if}

                    {#if matchesSearch(t.accent, t.accentDesc)}
                      <div class="liner-settings__row">
                        <div class="liner-settings__row-text">
                          <span class="liner-settings__row-title">{t.accent}</span>
                          <span class="liner-settings__row-desc">{t.accentDesc}</span>
                        </div>
                        <div class="liner-settings__control">
                          <LinerAccentPicker
                            value={options.accent}
                            dark={themeDark}
                            label={t.accent}
                            onChange={(accent) => onUpdate?.({ accent })}
                          />
                        </div>
                      </div>
                    {/if}

                    {#if matchesSearch(t.popupMorph, t.popupMorphDesc)}
                      <div class="liner-settings__row">
                        <div class="liner-settings__row-text">
                          <span class="liner-settings__row-title">{t.popupMorph}</span>
                          <span class="liner-settings__row-desc">{t.popupMorphDesc}</span>
                        </div>
                        <div class="liner-settings__control">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={options.popupMorph}
                            aria-label={t.popupMorph}
                            class="liner-toggle"
                            class:liner-toggle--on={options.popupMorph}
                            onclick={() =>
                              onUpdate?.({ popupMorph: !options.popupMorph })}
                          >
                            <span class="liner-toggle__knob"></span>
                          </button>
                        </div>
                      </div>
                    {/if}

                    {#if matchesSearch(t.rememberBounds, t.rememberBoundsDesc)}
                      <div class="liner-settings__row">
                        <div class="liner-settings__row-text">
                          <span class="liner-settings__row-title">{t.rememberBounds}</span>
                          <span class="liner-settings__row-desc">{t.rememberBoundsDesc}</span>
                        </div>
                        <div class="liner-settings__control">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={options.rememberWindowBounds}
                            aria-label={t.rememberBounds}
                            class="liner-toggle"
                            class:liner-toggle--on={options.rememberWindowBounds}
                            onclick={() =>
                              onUpdate?.({
                                rememberWindowBounds: !options.rememberWindowBounds,
                              })}
                          >
                            <span class="liner-toggle__knob"></span>
                          </button>
                        </div>
                      </div>
                    {/if}
                  </div>
                </section>
              {/if}

              {#if matchesSearch(t.sidebar, t.sidebar)}
                <section class="liner-settings__section">
                  <h4 class="liner-settings__section-label">{t.sidebar}</h4>
                  <div class="liner-settings__card">
                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.showCached}</span>
                        <span class="liner-settings__row-desc">{t.showCachedDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.sidebarShowCached}
                          aria-label={t.showCached}
                          class="liner-toggle"
                          class:liner-toggle--on={options.sidebarShowCached}
                          onclick={() =>
                            onUpdate?.({
                              sidebarShowCached: !options.sidebarShowCached,
                            })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>
                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.showLocal}</span>
                        <span class="liner-settings__row-desc">{t.showLocalDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.sidebarShowLocal}
                          aria-label={t.showLocal}
                          class="liner-toggle"
                          class:liner-toggle--on={options.sidebarShowLocal}
                          onclick={() =>
                            onUpdate?.({
                              sidebarShowLocal: !options.sidebarShowLocal,
                            })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>
                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.pinnedOnly}</span>
                        <span class="liner-settings__row-desc">{t.pinnedOnlyDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.sidebarPinnedOnly}
                          aria-label={t.pinnedOnly}
                          class="liner-toggle"
                          class:liner-toggle--on={options.sidebarPinnedOnly}
                          onclick={() =>
                            onUpdate?.({
                              sidebarPinnedOnly: !options.sidebarPinnedOnly,
                            })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              {/if}
            </div>
          {:else}
            <div class="liner-settings__body">
              <section class="liner-settings__section">
                <div class="liner-settings__card">
                  <div class="liner-settings__row">
                    <div class="liner-settings__row-text">
                      <span class="liner-settings__row-title">{t.enabled}</span>
                      <span class="liner-settings__row-desc">{t.enabledDesc}</span>
                    </div>
                    <div class="liner-settings__control">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={options.overlay.enabled}
                        aria-label={t.enabled}
                        class="liner-toggle"
                        class:liner-toggle--on={options.overlay.enabled}
                        onclick={() =>
                          updateOverlay({ enabled: !options.overlay.enabled })}
                      >
                        <span class="liner-toggle__knob"></span>
                      </button>
                    </div>
                  </div>

                  <div
                    class="liner-settings__overlay-block"
                    class:liner-settings__overlay-block--disabled={!options.overlay.enabled}
                    aria-disabled={!options.overlay.enabled}
                  >
                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.position}</span>
                        <span class="liner-settings__row-desc">{t.positionDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <div
                          role="group"
                          aria-label={t.position}
                          class="liner-segmented"
                          class:liner-segmented--disabled={!options.overlay.enabled}
                        >
                          {#each positionOptions as opt (opt.value)}
                            {@const isActive = opt.value === options.overlay.position}
                            <button
                              type="button"
                              class="liner-segmented__item"
                              class:liner-segmented__item--active={isActive}
                              aria-pressed={isActive}
                              disabled={!options.overlay.enabled}
                              onclick={() =>
                                updateOverlay({ position: opt.value })}
                            >
                              {#if isActive}
                                <span class="liner-segmented__pill"></span>
                              {/if}
                              <span class="liner-segmented__label">{opt.label}</span>
                            </button>
                          {/each}
                        </div>
                      </div>
                    </div>

                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.shortcut}</span>
                        <span class="liner-settings__row-desc">{t.shortcutDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <div class="liner-recorder">
                          {#if options.overlay.shortcut !== DEFAULT_SHORTCUT && options.overlay.enabled}
                            <button
                              type="button"
                              class="liner-recorder__reset"
                              aria-label={t.resetShortcut}
                              title={t.resetShortcut}
                              onclick={() => {
                                heldModifiers = [];
                                recording = false;
                                updateOverlay({ shortcut: DEFAULT_SHORTCUT });
                                onResetOverlayShortcut?.(DEFAULT_SHORTCUT);
                              }}
                            >
                              <LinerIcon name="refresh" size={15} />
                            </button>
                          {/if}
                          <button
                            bind:this={recordButtonEl}
                            type="button"
                            disabled={!options.overlay.enabled}
                            class="liner-recorder__button"
                            class:liner-recorder__button--recording={recording}
                            class:liner-recorder__button--disabled={!options.overlay.enabled}
                            aria-label={t.shortcut}
                            onclick={() => options.overlay.enabled && startRecording()}
                          >
                            {#if recording}
                              <span
                                class:liner-recorder__waiting={heldModifiers.length === 0}
                              >
                                {heldModifiers.length > 0
                                  ? `${heldModifiers.join(" + ")} + ...`
                                  : "···"}
                              </span>
                            {:else}
                              <span>{displayShortcut(options.overlay.shortcut)}</span>
                            {/if}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.autoMinimize}</span>
                        <span class="liner-settings__row-desc">{t.autoMinimizeDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.overlay.autoShowOnMinimize}
                          aria-label={t.autoMinimize}
                          class="liner-toggle"
                          class:liner-toggle--on={options.overlay.autoShowOnMinimize}
                          disabled={!options.overlay.enabled}
                          onclick={() =>
                            updateOverlay({
                              autoShowOnMinimize: !options.overlay.autoShowOnMinimize,
                            })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>

                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.alwaysOnTop}</span>
                        <span class="liner-settings__row-desc">{t.alwaysOnTopDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.overlay.alwaysOnTop}
                          aria-label={t.alwaysOnTop}
                          class="liner-toggle"
                          class:liner-toggle--on={options.overlay.alwaysOnTop}
                          disabled={!options.overlay.enabled}
                          onclick={() =>
                            updateOverlay({
                              alwaysOnTop: !options.overlay.alwaysOnTop,
                            })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>

                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.autoBlur}</span>
                        <span class="liner-settings__row-desc">{t.autoBlurDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.overlay.autoShowOnBlur}
                          aria-label={t.autoBlur}
                          class="liner-toggle"
                          class:liner-toggle--on={options.overlay.autoShowOnBlur}
                          disabled={!options.overlay.enabled}
                          onclick={() =>
                            updateOverlay({
                              autoShowOnBlur: !options.overlay.autoShowOnBlur,
                            })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>

                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.rememberPosition}</span>
                        <span class="liner-settings__row-desc">{t.rememberPositionDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.overlay.rememberPosition}
                          aria-label={t.rememberPosition}
                          class="liner-toggle"
                          class:liner-toggle--on={options.overlay.rememberPosition}
                          disabled={!options.overlay.enabled}
                          onclick={() =>
                            updateOverlay({
                              rememberPosition: !options.overlay.rememberPosition,
                            })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>

                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.showLyrics}</span>
                        <span class="liner-settings__row-desc">{t.showLyricsDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.overlay.showLyrics}
                          aria-label={t.showLyrics}
                          class="liner-toggle"
                          class:liner-toggle--on={options.overlay.showLyrics}
                          disabled={!options.overlay.enabled}
                          onclick={() =>
                            updateOverlay({ showLyrics: !options.overlay.showLyrics })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>

                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.openOnDoubleClick}</span>
                        <span class="liner-settings__row-desc">{t.openOnDoubleClickDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.overlay.openMainOnDoubleClick}
                          aria-label={t.openOnDoubleClick}
                          class="liner-toggle"
                          class:liner-toggle--on={options.overlay.openMainOnDoubleClick}
                          disabled={!options.overlay.enabled}
                          onclick={() =>
                            updateOverlay({
                              openMainOnDoubleClick: !options.overlay.openMainOnDoubleClick,
                            })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {#if mascotUnlocked}
                <section class="liner-settings__mascot-section">
                  <LinerPixelMascot
                    hopKey={String(options.overlay.mascot)}
                    dancing={options.overlay.mascot && playing}
                    pixel={SETTINGS_MASCOT_PIXEL}
                    class="liner-settings__mascot"
                  />
                  <div class="liner-settings__card">
                    <div class="liner-settings__row">
                      <div class="liner-settings__row-text">
                        <span class="liner-settings__row-title">{t.mascot}</span>
                        <span class="liner-settings__row-desc">{t.mascotDesc}</span>
                      </div>
                      <div class="liner-settings__control">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={options.overlay.mascot}
                          aria-label={t.mascot}
                          class="liner-toggle"
                          class:liner-toggle--on={options.overlay.mascot}
                          onclick={() =>
                            updateOverlay({ mascot: !options.overlay.mascot })}
                        >
                          <span class="liner-toggle__knob"></span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
