<script lang="ts">
  import { tick } from "svelte";
  import { fade, fly } from "svelte/transition";
  import { appState, onStateChange } from "../state.ts";
  import { getListeningStats, getDayPlays } from "../api.ts";
  import type {
    ListeningStats,
    DailyPlayStat,
    DayDetail,
    TrackPlayStat,
  } from "../api.ts";
  import Icon from "./Icon.svelte";

  let {
    open = false,
    onClose,
  }: {
    open?: boolean;
    onClose: () => void;
  } = $props();

  const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const WEEKDAY_LONG = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ];
  const MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const numberFormat = new Intl.NumberFormat();

  interface CalendarCell {
    key: string;
    blank: boolean;
    date?: string;
    dayNum?: number;
    stat?: DailyPlayStat;
    level?: number;
    isToday?: boolean;
    isFuture?: boolean;
  }

  let stats = $state<ListeningStats | null>(null);
  let loading = $state(false);
  let loadedOnce = $state(false);
  let error = $state("");
  let failedArtistImages = $state<Record<string, boolean>>({});

  let monthCursor = $state(startOfMonth(new Date()));
  let selectedDate = $state<string | null>(null);
  let dayDetail = $state<DayDetail | null>(null);
  let dayLoading = $state(false);
  let dayError = $state("");

  let reducedMotion = $state(appState.reducedMotion);
  let isLandscape = $state(appState.isLandscape);
  let viewportW = $state(typeof window === "undefined" ? 1200 : window.innerWidth);
  let viewportH = $state(typeof window === "undefined" ? 800 : window.innerHeight);

  let sheetEl: HTMLElement | undefined = $state();
  let scrollEl: HTMLElement | undefined = $state();
  let dayPanelEl: HTMLElement | undefined = $state();
  let dragY = $state(0);
  let dragActive = $state(false);
  let touchStartY: number | null = null;
  let touchLastY = 0;
  let touchStartTime = 0;
  let statsToken = 0;
  let dayToken = 0;
  let todayKey = todayString();

  const accountName = $derived(
    appState.youtubeAccountName || appState.spotifyAccountName || "Guest",
  );
  const accountHandle = $derived(
    appState.youtubeAccountChannelHandle ||
      appState.youtubeAccountEmail ||
      appState.spotifyAccountName ||
      "",
  );
  const accountThumb = $derived(
    appState.youtubeAccountThumbnail || appState.spotifyAccountThumbnail || "",
  );
  const accountInitial = $derived(
    (accountName || "G").trim().charAt(0).toUpperCase() || "G",
  );

  const portraitMobile = $derived(viewportW <= 520 && viewportH >= viewportW);
  const landscapeMobile = $derived(
    viewportW > viewportH && Math.min(viewportW, viewportH) <= 520,
  );
  const compact = $derived(portraitMobile || landscapeMobile);
  const desktopPortrait = $derived(!compact && viewportH >= viewportW);
  const desktopLandscape = $derived(!compact && viewportW > viewportH);
  const dayPanelOpen = $derived(selectedDate !== null);

  function startOfMonth(d: Date) {
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }

  function todayString() {
    return dateKey(new Date());
  }

  function dateKey(d: Date) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function parseDateKey(key: string) {
    const [y, m, d] = key.split("-").map((n) => parseInt(n, 10));
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function formatDateLong(key: string) {
    const d = parseDateKey(key);
    if (!d) return key;
    return `${WEEKDAY_LONG[(d.getDay() + 6) % 7]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  }

  function formatDateShort(key: string) {
    const d = parseDateKey(key);
    if (!d) return key;
    return `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}, ${d.getFullYear()}`;
  }

  function formatNumber(n: number | null | undefined) {
    return numberFormat.format(Math.max(0, Math.round(Number(n) || 0)));
  }

  function formatDuration(ms: number | null | undefined) {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    if (total < 60) return `${total}s`;
    const minutes = Math.floor(total / 60);
    const hours = Math.floor(minutes / 60);
    const remMinutes = minutes % 60;
    if (hours >= 24) {
      const days = Math.floor(hours / 24);
      const remHours = hours % 24;
      return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
    }
    if (hours > 0) return remHoursLabel(hours, remMinutes);
    return `${minutes}m`;
  }

  function remHoursLabel(hours: number, minutes: number) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }

  function formatClock(iso: string | null | undefined) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function formatDateTime(iso: string | null | undefined) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}, ${d.getFullYear()}`;
  }

  function formatRelative(iso: string | null | undefined) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    const diff = Date.now() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d ago`;
    return formatDateShort(dateKey(d));
  }

  function formatMsShort(ms: number | null | undefined) {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  const dailyByDate = $derived.by(() => {
    const map = new Map<string, DailyPlayStat>();
    for (const d of stats?.daily ?? []) map.set(d.date, d);
    return map;
  });

  const maxDayPlays = $derived.by(() => {
    let max = 0;
    for (const d of stats?.daily ?? []) if (d.plays > max) max = d.plays;
    return max;
  });

  const calendarCells = $derived.by<CalendarCell[]>(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7; // Monday-first grid
    const totalDays = new Date(year, month + 1, 0).getDate();
    const cells: CalendarCell[] = [];
    for (let i = 0; i < offset; i++) {
      cells.push({ key: `blank-start-${i}`, blank: true });
    }
    for (let day = 1; day <= totalDays; day++) {
      const d = new Date(year, month, day);
      const key = dateKey(d);
      const stat = dailyByDate.get(key);
      const plays = stat?.plays ?? 0;
      let level = 0;
      if (plays > 0 && maxDayPlays > 0) {
        const ratio = plays / maxDayPlays;
        level = ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
      }
      cells.push({
        key,
        blank: false,
        date: key,
        dayNum: day,
        stat,
        level,
        isToday: key === todayKey,
        isFuture: d.getTime() > new Date().setHours(23, 59, 59, 999),
      });
    }
    const tail = (7 - (cells.length % 7)) % 7;
    for (let i = 0; i < tail; i++) {
      cells.push({ key: `blank-end-${i}`, blank: true });
    }
    return cells;
  });

  const monthLabel = $derived(
    `${MONTHS[monthCursor.getMonth()]} ${monthCursor.getFullYear()}`,
  );

  const maxHourly = $derived.by(() => {
    let max = 0;
    for (const v of stats?.hourly ?? []) if (v > max) max = v;
    return max;
  });

  const maxWeekday = $derived.by(() => {
    let max = 0;
    for (const v of stats?.weekday ?? []) if (v > max) max = v;
    return max;
  });

  const repeatPlays = $derived(
    Math.max(0, (stats?.total_plays ?? 0) - (stats?.unique_tracks ?? 0)),
  );

  const hasAnyPlays = $derived((stats?.total_plays ?? 0) > 0);

  const selectedDayStat = $derived(
    selectedDate ? dailyByDate.get(selectedDate) : undefined,
  );

  const peakHour = $derived.by(() => {
    const hourly = stats?.hourly ?? [];
    let idx = -1;
    let best = 0;
    hourly.forEach((v, i) => {
      if (v > best) {
        best = v;
        idx = i;
      }
    });
    return idx;
  });

  function hourLabel(hour: number) {
    if (hour === 0) return "12 AM";
    if (hour < 12) return `${hour} AM`;
    if (hour === 12) return "12 PM";
    return `${hour - 12} PM`;
  }

  function dayAriaLabel(cell: CalendarCell) {
    if (!cell.date) return "";
    const stat = cell.stat;
    const plays = stat?.plays ?? 0;
    const duration = formatDuration(stat?.listened_ms ?? 0);
    const top = stat?.top_title
      ? ` Top song: ${stat.top_title}${stat.top_artist ? ` by ${stat.top_artist}` : ""}.`
      : "";
    if (plays <= 0) {
      return `${formatDateLong(cell.date)}: no plays.`;
    }
    return `${formatDateLong(cell.date)}: ${plays} ${plays === 1 ? "play" : "plays"}, ${duration} listened.${top}`;
  }

  function dayTitle(cell: CalendarCell) {
    if (!cell.date) return "";
    const stat = cell.stat;
    if (!stat || stat.plays <= 0) return `${formatDateLong(cell.date)} — No plays`;
    const top = stat.top_title
      ? ` · ${stat.top_title}${stat.top_artist ? ` — ${stat.top_artist}` : ""}`
      : "";
    return `${formatDateLong(cell.date)} — ${stat.plays} ${stat.plays === 1 ? "play" : "plays"} · ${formatDuration(stat.listened_ms)}${top}`;
  }

  function dayBackground(cell: CalendarCell) {
    const thumb = cell.stat?.top_thumbnail;
    if (!thumb) return "";
    return `linear-gradient(180deg, rgba(8,8,8,0.52), rgba(8,8,8,0.82)), url("${thumb.replace(/"/g, '\\"')}")`;
  }

  function artistImageFailed(name: string) {
    return failedArtistImages[`img:${name}`] === true;
  }

  async function loadStats() {
    const token = ++statsToken;
    loading = true;
    error = "";
    try {
      const result = await getListeningStats();
      if (token !== statsToken) return;
      stats = result;
      loadedOnce = true;
      if (selectedDate) void loadDay(selectedDate);
    } catch (err) {
      if (token !== statsToken) return;
      error = err instanceof Error ? err.message : String(err || "Unable to load listening stats");
    } finally {
      if (token === statsToken) loading = false;
    }
  }

  async function loadDay(date: string) {
    const token = ++dayToken;
    dayLoading = true;
    dayError = "";
    dayDetail = null;
    try {
      const detail = await getDayPlays(date);
      if (token !== dayToken) return;
      dayDetail = detail;
    } catch (err) {
      if (token !== dayToken) return;
      dayError = err instanceof Error ? err.message : String(err || "Unable to load this day");
    } finally {
      if (token === dayToken) dayLoading = false;
    }
  }

  async function selectDay(cell: CalendarCell) {
    if (!cell.date) return;
    selectedDate = cell.date;
    void loadDay(cell.date);
    if (compact) {
      await tick();
      dayPanelEl?.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "start",
      });
    }
  }

  function closeDay() {
    dayToken++;
    selectedDate = null;
    dayDetail = null;
    dayError = "";
    dayLoading = false;
  }

  function changeMonth(delta: number) {
    const next = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + delta, 1);
    monthCursor = next;
  }

  function goToday() {
    const now = new Date();
    monthCursor = startOfMonth(now);
  }

  function requestClose() {
    if (dragActive) return;
    onClose?.();
  }

  function handleBackdropClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (e.target === e.currentTarget || target?.classList.contains("profile-backdrop")) {
      requestClose();
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      requestClose();
    }
  }

  function onTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const scrollTop = scrollEl?.scrollTop ?? 0;
    const onGrab = (e.target as HTMLElement | null)?.closest?.("[data-sheet-drag]");
    if (!onGrab && scrollTop > 2) return;
    touchStartY = t.clientY;
    touchLastY = t.clientY;
    touchStartTime = performance.now();
  }

  function onTouchMove(e: TouchEvent) {
    if (touchStartY === null || e.touches.length !== 1) return;
    const t = e.touches[0];
    const scrollTop = scrollEl?.scrollTop ?? 0;
    if (scrollTop > 2 && !dragActive) {
      touchStartY = null;
      return;
    }
    const delta = t.clientY - touchStartY;
    touchLastY = t.clientY;
    if (delta <= 0 && scrollTop <= 0) {
      dragY = 0;
      return;
    }
    if (delta > 0) {
      dragActive = true;
      dragY = Math.max(0, delta);
      if (e.cancelable) e.preventDefault();
    }
  }

  function onTouchEnd() {
    if (touchStartY === null) return;
    const elapsed = Math.max(1, performance.now() - touchStartTime);
    const velocity = (touchLastY - touchStartY) / elapsed;
    const shouldClose = dragY > 110 || (dragY > 36 && velocity > 0.65);
    touchStartY = null;
    if (shouldClose) {
      dragActive = false;
      dragY = 0;
      requestClose();
      return;
    }
    dragActive = false;
    dragY = 0;
  }

  function triggerCloseFromGrab() {
    requestClose();
  }

  $effect(() => {
    const off = onStateChange(() => {
      reducedMotion = appState.reducedMotion;
      isLandscape = appState.isLandscape;
    });
    return off;
  });

  $effect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
      todayKey = todayString();
    };
    onResize();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  });

  $effect(() => {
    if (typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => handleKeydown(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  let wasOpen = false;
  let prevOverflow = "";

  $effect(() => {
    if (open) {
      if (!wasOpen) {
        wasOpen = true;
        todayKey = todayString();
        selectedDate = null;
        dayDetail = null;
        dayError = "";
        dragY = 0;
        dragActive = false;
        loading = !loadedOnce;
        void loadStats();
        const now = startOfMonth(new Date());
        if (!loadedOnce) monthCursor = now;
        const previousFocus =
          typeof document !== "undefined" && document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        let disposed = false;
        void tick().then(() => {
          if (!disposed) sheetEl?.focus({ preventScroll: true });
        });
        if (typeof document !== "undefined") {
          prevOverflow = document.body.style.overflow;
          document.body.style.overflow = "hidden";
        }
        return () => {
          disposed = true;
          if (typeof document !== "undefined") {
            document.body.style.overflow = prevOverflow;
            previousFocus?.focus({ preventScroll: true });
          }
        };
      }
    } else if (wasOpen) {
      wasOpen = false;
      statsToken++;
      dayToken++;
      window.setTimeout(() => {
        if (!open) {
          loading = false;
          dayLoading = false;
          dragY = 0;
          dragActive = false;
          selectedDate = null;
          dayDetail = null;
        }
      }, 0);
    }
  });
</script>

{#if open}
  <div
    class="profile-overlay"
    class:portrait-mobile={portraitMobile}
    class:landscape-mobile={landscapeMobile}
    class:desktop-portrait={desktopPortrait}
    class:desktop-landscape={desktopLandscape}
    class:reduced-motion={reducedMotion}
    role="presentation"
    onclick={handleBackdropClick}
  >
    <div
      class="profile-backdrop"
      aria-hidden="true"
      transition:fade={{ duration: reducedMotion ? 0 : 200 }}
    ></div>
    <div
      class="profile-sheet"
      class:dragging={dragActive}
      class:portrait-mobile={portraitMobile}
      class:landscape-mobile={landscapeMobile}
      class:desktop-portrait={desktopPortrait}
      class:desktop-landscape={desktopLandscape}
      bind:this={sheetEl}
      style={dragY > 0 ? `transform: translateY(${dragY}px); transition: none;` : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="Listening profile"
      tabindex="-1"
      in:fly={{ y: "100%", duration: reducedMotion ? 0 : 320 }}
      out:fly={{ y: "100%", duration: reducedMotion ? 0 : 240 }}
      ontouchstart={onTouchStart}
      ontouchmove={onTouchMove}
      ontouchend={onTouchEnd}
      ontouchcancel={onTouchEnd}
    >
      <button
        class="sheet-grab"
        type="button"
        data-sheet-drag
        aria-label="Close profile"
        onclick={triggerCloseFromGrab}
      >
        <span class="grab-bar" aria-hidden="true"></span>
      </button>

      <header class="profile-head">
        <div class="head-identity">
          <span class="head-avatar">
            {#if accountThumb}
              <img src={accountThumb} alt="" draggable="false" />
            {:else}
              <span>{accountInitial}</span>
            {/if}
          </span>
          <div class="head-copy">
            <h2>{accountName}</h2>
            <p>{accountHandle || "Listening profile"}</p>
          </div>
        </div>
        <div class="head-actions">
          {#if stats}
            <span class="head-pill">{formatNumber(stats.total_plays)} plays</span>
          {/if}
          <button class="icon-btn close-btn" type="button" aria-label="Close profile" onclick={requestClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
      </header>

      <div class="profile-scroll" bind:this={scrollEl}>
        {#if loading && !stats}
          <div class="profile-loading" aria-live="polite" aria-label="Loading listening stats">
            <div class="skeleton hero-skeleton"></div>
            <div class="skeleton-grid">
              {#each Array(4) as _, i}
                <div class="skeleton card-skeleton" style="animation-delay:{i * 80}ms"></div>
              {/each}
            </div>
            <div class="skeleton block-skeleton"></div>
            <div class="skeleton block-skeleton short"></div>
          </div>
        {:else if error && !stats}
          <div class="state-panel error-panel" role="alert">
            <div class="state-icon"><Icon name="headset" size={26} /></div>
            <h3>Could not load listening stats</h3>
            <p>{error}</p>
            <button class="pill-btn" type="button" onclick={() => void loadStats()}>Try again</button>
          </div>
        {:else if stats}
          <div class="profile-layout">
            <div class="pane pane-main">
              <section class="summary-section" aria-label="Listening overview">
                <div class="stat-grid">
                  <div class="stat-card accent">
                    <span class="stat-label">Total plays</span>
                    <span class="stat-value">{formatNumber(stats.total_plays)}</span>
                    <span class="stat-hint">All-time plays</span>
                  </div>
                  <div class="stat-card">
                    <span class="stat-label">Unique songs</span>
                    <span class="stat-value">{formatNumber(stats.unique_tracks)}</span>
                    <span class="stat-hint">Different tracks</span>
                  </div>
                  <div class="stat-card">
                    <span class="stat-label">Listening time</span>
                    <span class="stat-value">{formatDuration(stats.listened_ms)}</span>
                    <span class="stat-hint">Total duration</span>
                  </div>
                  <div class="stat-card">
                    <span class="stat-label">Repeat plays</span>
                    <span class="stat-value">{formatNumber(repeatPlays)}</span>
                    <span class="stat-hint">Plays beyond first</span>
                  </div>
                </div>
                <div class="date-strip">
                  <div class="date-item">
                    <span class="date-label">First played</span>
                    <span class="date-value">{formatDateTime(stats.first_played_at)}</span>
                  </div>
                  <span class="date-sep" aria-hidden="true"></span>
                  <div class="date-item">
                    <span class="date-label">Last played</span>
                    <span class="date-value">{formatDateTime(stats.last_played_at)}</span>
                  </div>
                </div>
              </section>

              <section class="panel calendar-panel" aria-label="Listening calendar">
                <div class="calendar-top">
                  <div class="calendar-title">
                    <h3>{monthLabel}</h3>
                    <p>{stats.daily.length ? "Tap a day for details" : "No listening days recorded"}</p>
                  </div>
                  <div class="calendar-nav">
                    <button class="icon-btn" type="button" aria-label="Previous month" onclick={() => changeMonth(-1)}>
                      <Icon name="chevron-left" size={17} />
                    </button>
                    <button class="today-btn" type="button" onclick={goToday}>Today</button>
                    <button class="icon-btn" type="button" aria-label="Next month" onclick={() => changeMonth(1)}>
                      <Icon name="chevron-right" size={17} />
                    </button>
                  </div>
                </div>
                <div class="weekday-head" aria-hidden="true">
                  {#each WEEKDAY_SHORT as day (day)}
                    <span>{day.slice(0, compact ? 1 : 3)}</span>
                  {/each}
                </div>
                <div class="calendar-grid" role="group" aria-label={`${monthLabel} listening calendar`}>
                  {#each calendarCells as cell (cell.key)}
                    {#if cell.blank}
                      <span class="cal-blank" aria-hidden="true"></span>
                    {:else}
                      <button
                        class="cal-day"
                        class:today={cell.isToday}
                        class:selected={cell.date === selectedDate}
                        class:future={cell.isFuture}
                        class:no-plays={!cell.stat || cell.stat.plays === 0}
                        class:heat-1={cell.level === 1}
                        class:heat-2={cell.level === 2}
                        class:heat-3={cell.level === 3}
                        class:heat-4={cell.level === 4}
                        type="button"
                        aria-label={dayAriaLabel(cell)}
                        aria-pressed={cell.date === selectedDate}
                        title={dayTitle(cell)}
                        style={dayBackground(cell) ? `background-image:${dayBackground(cell)};` : undefined}
                        onclick={() => selectDay(cell)}
                      >
                        <span class="cal-overlay" aria-hidden="true"></span>
                        <span class="cal-num">{cell.dayNum}</span>
                        {#if cell.stat && cell.stat.plays > 0}
                          <span class="cal-plays">{cell.stat.plays}</span>
                        {/if}
                      </button>
                    {/if}
                  {/each}
                </div>
                <div class="calendar-legend" aria-hidden="true">
                  <span>Less</span>
                  <span class="legend-dot l0"></span>
                  <span class="legend-dot l1"></span>
                  <span class="legend-dot l2"></span>
                  <span class="legend-dot l3"></span>
                  <span class="legend-dot l4"></span>
                  <span>More</span>
                </div>
              </section>

              {#if dayPanelOpen && selectedDate}
                <section class="panel day-panel" bind:this={dayPanelEl} aria-label="Day detail">
                  <div class="day-head">
                    <div>
                      <h3>{formatDateLong(selectedDate)}</h3>
                      <p class="day-sub">
                        {#if dayDetail}
                          {formatNumber(dayDetail.plays)} {dayDetail.plays === 1 ? "play" : "plays"} · {formatDuration(dayDetail.listened_ms)} listened
                        {:else if selectedDayStat}
                          {formatNumber(selectedDayStat.plays)} {selectedDayStat.plays === 1 ? "play" : "plays"} · {formatDuration(selectedDayStat.listened_ms)} listened
                        {:else}
                          No activity
                        {/if}
                      </p>
                    </div>
                    <button class="icon-btn" type="button" aria-label="Close day details" onclick={closeDay}>
                      <Icon name="close" size={16} />
                    </button>
                  </div>

                  {#if dayLoading}
                    <div class="day-loading" aria-live="polite" aria-label="Loading day details">
                      <div class="skeleton line-skeleton"></div>
                      <div class="skeleton line-skeleton short"></div>
                      <div class="skeleton line-skeleton"></div>
                    </div>
                  {:else if dayError}
                    <div class="day-state error" role="alert">
                      <p>{dayError}</p>
                      <button class="pill-btn small" type="button" onclick={() => selectedDate && void loadDay(selectedDate)}>Retry</button>
                    </div>
                  {:else if !dayDetail || dayDetail.plays === 0}
                    <div class="day-state empty">
                      <div class="state-icon small"><Icon name="moon" size={20} /></div>
                      <p>No plays recorded on this day.</p>
                      {#if selectedDayStat?.top_title}
                        <span class="day-empty-hint">Top song: {selectedDayStat.top_title}</span>
                      {/if}
                    </div>
                  {:else}
                    {#if dayDetail.tracks.length > 0}
                      {@const topTrack = dayDetail.tracks[0]}
                      <div class="day-top-song">
                        <span class="day-top-badge">Top song</span>
                        <span class="track-thumb">
                          {#if topTrack.thumbnail}
                            <img src={topTrack.thumbnail} alt="" loading="lazy" draggable="false" />
                          {:else}
                            <Icon name="music" size={16} />
                          {/if}
                        </span>
                        <span class="rank-copy">
                          <span class="rank-title">{topTrack.title}</span>
                          <span class="rank-artist">{topTrack.artist}</span>
                        </span>
                        <span class="rank-meta">
                          <span class="rank-plays">{formatNumber(topTrack.plays)} {topTrack.plays === 1 ? "play" : "plays"}</span>
                          <span class="rank-time">{formatDuration(topTrack.listened_ms)}</span>
                        </span>
                      </div>
                    {/if}

                    {#if dayDetail.tracks.length > 0}
                      <div class="day-section">
                        <h4>Tracks</h4>
                        <ol class="rank-list compact-list">
                          {#each dayDetail.tracks as track, i (track.id)}
                            <li class="rank-row">
                              <span class="rank-num">{i + 1}</span>
                              <span class="track-thumb small">
                                {#if track.thumbnail}
                                  <img src={track.thumbnail} alt="" loading="lazy" draggable="false" />
                                {:else}
                                  <Icon name="music" size={14} />
                                {/if}
                              </span>
                              <span class="rank-copy">
                                <span class="rank-title">{track.title}</span>
                                <span class="rank-artist">{track.artist}</span>
                              </span>
                              <span class="rank-meta">
                                <span class="rank-plays">{formatNumber(track.plays)}x</span>
                                <span class="rank-time">{formatDuration(track.listened_ms)}</span>
                              </span>
                            </li>
                          {/each}
                        </ol>
                      </div>
                    {/if}

                    {#if dayDetail.events.length > 0}
                      <div class="day-section">
                        <h4>Timeline</h4>
                        <ol class="timeline">
                          {#each dayDetail.events.slice().reverse() as ev, i (`${ev.track_id}-${ev.played_at}-${i}`)}
                            <li class="timeline-row">
                              <span class="timeline-time">{formatClock(ev.played_at)}</span>
                              <span class="timeline-dot" aria-hidden="true"></span>
                              <span class="timeline-copy">
                                <span class="rank-title">{ev.title}</span>
                                <span class="rank-artist">{ev.artist}</span>
                              </span>
                            </li>
                          {/each}
                        </ol>
                      </div>
                    {/if}
                  {/if}
                </section>
              {/if}
            </div>

            <div class="pane pane-side">
              <section class="panel library-panel" aria-label="Library totals">
                <div class="panel-head">
                  <h3>Library</h3>
                  <span class="panel-sub">Collection totals</span>
                </div>
                <div class="library-grid">
                  <div class="library-cell"><span class="lib-value">{formatNumber(stats.library.tracks)}</span><span class="lib-label">Tracks</span></div>
                  <div class="library-cell"><span class="lib-value">{formatNumber(stats.library.playlists)}</span><span class="lib-label">Playlists</span></div>
                  <div class="library-cell"><span class="lib-value">{formatNumber(stats.library.albums)}</span><span class="lib-label">Albums</span></div>
                  <div class="library-cell"><span class="lib-value">{formatNumber(stats.library.artists)}</span><span class="lib-label">Artists</span></div>
                  <div class="library-cell"><span class="lib-value">{formatNumber(stats.library.liked)}</span><span class="lib-label">Liked</span></div>
                </div>
              </section>

              {#if !hasAnyPlays}
                <section class="panel empty-panel" aria-label="No listening history">
                  <div class="state-icon"><Icon name="music" size={24} /></div>
                  <h3>No listening history yet</h3>
                  <p>Play a song and your activity will appear here, including your daily calendar.</p>
                </section>
              {/if}

              <div class="charts-pair">
              <section class="panel chart-panel" aria-label="Plays by hour">
                <div class="panel-head">
                  <h3>Listening by hour</h3>
                  <span class="panel-sub">{peakHour >= 0 ? `Peak ${hourLabel(peakHour)}` : "24-hour activity"}</span>
                </div>
                <div class="hour-chart" role="img" aria-label="Bar chart of plays by hour of day">
                  {#each stats.hourly as count, hour (hour)}
                    <div class="hour-col" title={`${hourLabel(hour)} — ${formatNumber(count)} ${count === 1 ? "play" : "plays"}`}>
                      <span class="hour-value">{count > 0 ? formatNumber(count) : ""}</span>
                      <span class="hour-track">
                        <span
                          class="hour-bar"
                          class:zero={count === 0}
                          class:peak={hour === peakHour && count > 0}
                          style={`height:${maxHourly > 0 && count > 0 ? Math.max(6, Math.round((count / maxHourly) * 100)) : 0}%`}
                        ></span>
                      </span>
                      {#if hour % 3 === 0}
                        <span class="hour-label">{hour === 0 ? "12a" : hour < 12 ? `${hour}a` : hour === 12 ? "12p" : `${hour - 12}p`}</span>
                      {:else}
                        <span class="hour-label" aria-hidden="true"></span>
                      {/if}
                    </div>
                  {/each}
                </div>
              </section>

              <section class="panel chart-panel" aria-label="Plays by weekday">
                <div class="panel-head">
                  <h3>Listening by weekday</h3>
                  <span class="panel-sub">Mon to Sun</span>
                </div>
                <div class="week-chart" role="img" aria-label="Bar chart of plays by weekday">
                  {#each stats.weekday as count, idx (idx)}
                    <div class="week-row" title={`${WEEKDAY_LONG[idx]} — ${formatNumber(count)} ${count === 1 ? "play" : "plays"}`}>
                      <span class="week-label">{WEEKDAY_SHORT[idx]}</span>
                      <span class="week-track">
                        <span
                          class="week-bar"
                          style={`width:${maxWeekday > 0 && count > 0 ? Math.max(3, Math.round((count / maxWeekday) * 100)) : 0}%`}
                        ></span>
                      </span>
                      <span class="week-value">{formatNumber(count)}</span>
                    </div>
                  {/each}
                </div>
              </section>

              </div>

              <div class="rank-grid">
              <section class="panel top-tracks-panel" aria-label="Top tracks">
                <div class="panel-head">
                  <h3>Top tracks</h3>
                  <span class="panel-sub">{stats.top_tracks.length ? `${stats.top_tracks.length} ranked` : "No plays yet"}</span>
                </div>
                {#if stats.top_tracks.length === 0}
                  <p class="panel-empty">No tracks played yet.</p>
                {:else}
                  <ol class="rank-list">
                    {#each stats.top_tracks.slice(0, 12) as track, i (track.id)}
                      <li class="rank-row">
                        <span class="rank-num">{i + 1}</span>
                        <span class="track-thumb">
                          {#if track.thumbnail}
                            <img src={track.thumbnail} alt="" loading="lazy" draggable="false" />
                          {:else}
                            <Icon name="music" size={16} />
                          {/if}
                        </span>
                        <span class="rank-copy">
                          <span class="rank-title">{track.title}</span>
                          <span class="rank-artist">{track.artist}</span>
                        </span>
                        <span class="rank-meta">
                          <span class="rank-plays">{formatNumber(track.plays)} {track.plays === 1 ? "play" : "plays"}</span>
                          <span class="rank-time">{formatDuration(track.listened_ms)}</span>
                        </span>
                      </li>
                    {/each}
                  </ol>
                {/if}
              </section>

              <section class="panel top-artists-panel" aria-label="Top artists">
                <div class="panel-head">
                  <h3>Top artists</h3>
                  <span class="panel-sub">{stats.top_artists.length ? `${stats.top_artists.length} ranked` : "No plays yet"}</span>
                </div>
                {#if stats.top_artists.length === 0}
                  <p class="panel-empty">No artists played yet.</p>
                {:else}
                  <ol class="rank-list">
                    {#each stats.top_artists.slice(0, 10) as artist, i (artist.name)}
                      <li class="rank-row artist-row">
                        <span class="rank-num">{i + 1}</span>
                        <span class="artist-avatar" aria-hidden="true">
                          <span class="artist-fallback">{artist.name.trim().charAt(0).toUpperCase() || "?"}</span>
                          {#if artist.thumbnail && !artistImageFailed(artist.name)}
                            <img
                              src={artist.thumbnail}
                              alt=""
                              loading="lazy"
                              draggable="false"
                              onerror={() => (failedArtistImages[`img:${artist.name}`] = true)}
                            />
                          {/if}
                        </span>
                        <span class="rank-copy">
                          <span class="rank-title">{artist.name}</span>
                          <span class="rank-artist">{formatDuration(artist.listened_ms)} listened</span>
                        </span>
                        <span class="rank-meta">
                          <span class="rank-plays">{formatNumber(artist.plays)} {artist.plays === 1 ? "play" : "plays"}</span>
                        </span>
                      </li>
                    {/each}
                  </ol>
                {/if}
              </section>

              </div>

              <section class="panel recent-panel" aria-label="Recent plays">
                <div class="panel-head">
                  <h3>Recent plays</h3>
                  <span class="panel-sub">Latest first</span>
                </div>
                {#if stats.recent.length === 0}
                  <p class="panel-empty">No recent plays.</p>
                {:else}
                  <ul class="recent-list">
                    {#each stats.recent.slice(0, 14) as play, i (`${play.track_id}-${play.played_at}-${i}`)}
                      <li class="recent-row">
                        <span class="track-thumb small">
                          {#if play.thumbnail}
                            <img src={play.thumbnail} alt="" loading="lazy" draggable="false" />
                          {:else}
                            <Icon name="music" size={14} />
                          {/if}
                        </span>
                        <span class="recent-copy">
                          <span class="rank-title">{play.title}</span>
                          <span class="rank-artist">{play.artist}</span>
                        </span>
                        <span class="recent-time" title={play.played_at}>{formatRelative(play.played_at)}</span>
                      </li>
                    {/each}
                  </ul>
                {/if}
              </section>
            </div>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .profile-overlay {
    position: fixed;
    inset: 0;
    z-index: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: max(18px, env(safe-area-inset-top, 0px)) max(18px, env(safe-area-inset-right, 0px)) max(18px, env(safe-area-inset-bottom, 0px)) max(18px, env(safe-area-inset-left, 0px));
    box-sizing: border-box;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
    --drawer-text: var(--text, #f2f2ee);
    --drawer-muted: var(--text-2, #8c8c87);
    --drawer-recessed: rgba(255, 255, 255, 0.035);
    --drawer-border: rgba(255, 255, 255, 0.08);
    --drawer-panel: rgba(255, 255, 255, 0.04);
    --drawer-red: #ff453a;
    --drawer-ease: cubic-bezier(0.16, 1, 0.3, 1);
  }

  .profile-overlay *,
  .profile-overlay *::before,
  .profile-overlay *::after {
    box-sizing: border-box;
  }

  .profile-backdrop {
    position: absolute;
    inset: 0;
    background: radial-gradient(120% 100% at 50% 0%, rgba(10, 10, 10, 0.52), rgba(2, 2, 2, 0.74));
    backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1))) saturate(130%);
    -webkit-backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1))) saturate(130%);
  }

  .profile-sheet {
    position: relative;
    z-index: 1;
    width: min(1180px, 100%);
    height: min(88dvh, 900px);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.11);
    border-radius: 28px;
    background:
      radial-gradient(120% 60% at 50% 0%, rgba(255, 69, 58, 0.09), transparent 58%),
      linear-gradient(180deg, rgba(34, 34, 34, 0.7) 0%, rgba(18, 18, 18, 0.72) 52%, rgba(9, 9, 9, 0.76) 100%);
    backdrop-filter: blur(calc(38px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(38px * var(--bg-blur-scale, 1))) saturate(150%);
    color: var(--drawer-text, #f2f2ee);
    box-shadow:
      0 32px 90px rgba(0, 0, 0, 0.62),
      inset 0 1px 0 rgba(255, 255, 255, 0.13),
      inset 0 0 0 1px rgba(255, 255, 255, 0.025);
    transition: transform 220ms var(--drawer-ease);
    will-change: transform;
  }

  .profile-sheet.dragging {
    transition: none;
  }

  .profile-sheet:focus {
    outline: none;
  }

  .profile-overlay button:focus-visible {
    outline: 2px solid rgba(255, 69, 58, 0.85);
    outline-offset: 2px;
  }

  .sheet-grab {
    flex-shrink: 0;
    width: 100%;
    height: 24px;
    padding: 6px 0 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    cursor: grab;
    touch-action: none;
  }

  .sheet-grab:active {
    cursor: grabbing;
  }

  .grab-bar {
    display: block;
    width: 44px;
    height: 5px;
    border-radius: 999px;
    background: rgba(242, 242, 238, 0.26);
    transition: background-color 140ms ease, width 140ms ease;
  }

  .sheet-grab:hover .grab-bar {
    background: rgba(242, 242, 238, 0.46);
  }

  .profile-head {
    position: relative;
    z-index: 3;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 2px 22px 14px;
    background: transparent;
  }

  .head-identity {
    display: flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
  }

  .head-avatar {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: 50%;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: linear-gradient(145deg, rgba(255, 69, 58, 0.26), rgba(255, 69, 58, 0.07));
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1);
    color: var(--drawer-text, #f2f2ee);
    font-weight: 800;
    font-size: 15px;
  }

  .head-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .head-copy {
    min-width: 0;
  }

  .head-copy h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 800;
    letter-spacing: -0.2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .head-copy p {
    margin: 2px 0 0;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .head-pill {
    padding: 6px 10px;
    border-radius: 999px;
    background: rgba(255, 69, 58, 0.12);
    border: 1px solid rgba(255, 69, 58, 0.24);
    color: #ff7a72;
    font-size: 11px;
    font-weight: 800;
    white-space: nowrap;
  }

  .icon-btn {
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.04);
    color: var(--drawer-text, #f2f2ee);
    cursor: pointer;
    transition: background-color 130ms linear, transform 110ms cubic-bezier(0.2, 0, 0, 1);
  }

  .icon-btn:hover {
    background: rgba(255, 255, 255, 0.09);
  }

  .icon-btn:active {
    transform: scale(0.93);
  }

  .close-btn {
    background: rgba(255, 69, 58, 0.14);
    border-color: rgba(255, 69, 58, 0.28);
    color: #ff6b63;
  }

  .profile-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 18px 22px 24px;
    scrollbar-width: thin;
    scrollbar-color: rgba(242, 242, 238, 0.18) transparent;
  }

  .profile-scroll::-webkit-scrollbar {
    width: 8px;
  }

  .profile-scroll::-webkit-scrollbar-thumb {
    background: rgba(242, 242, 238, 0.16);
    border-radius: 999px;
  }

  .profile-layout {
    display: grid;
    grid-template-columns: minmax(0, 1.04fr) minmax(0, 0.96fr);
    gap: 16px;
    align-items: start;
    min-width: 0;
  }

  .pane {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .charts-pair,
  .rank-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    min-width: 0;
  }

  .summary-section {
    min-width: 0;
    padding: 16px;
    border-radius: 22px;
    background: linear-gradient(160deg, rgba(255, 255, 255, 0.055), rgba(255, 255, 255, 0.02));
    border: 1px solid rgba(255, 255, 255, 0.085);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 12px 30px rgba(0, 0, 0, 0.16);
  }

  .panel {
    min-width: 0;
    padding: 16px 16px 14px;
    border-radius: 22px;
    background: linear-gradient(160deg, rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.018));
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.055), 0 12px 30px rgba(0, 0, 0, 0.16);
  }

  .panel-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
    min-width: 0;
  }

  .panel-head h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    letter-spacing: -0.1px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .panel-sub {
    flex-shrink: 0;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
  }

  .panel-empty {
    margin: 0;
    padding: 10px 0 4px;
    font-size: 12px;
    color: var(--drawer-muted, #8c8c87);
  }

  .stat-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .stat-card {
    min-width: 0;
    padding: 13px 14px;
    border-radius: 16px;
    background: linear-gradient(160deg, rgba(255, 255, 255, 0.055), rgba(255, 255, 255, 0.018));
    border: 1px solid rgba(255, 255, 255, 0.075);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .stat-card.accent {
    background: linear-gradient(150deg, rgba(255, 69, 58, 0.22), rgba(255, 69, 58, 0.06));
    border-color: rgba(255, 69, 58, 0.28);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 8px 24px rgba(255, 69, 58, 0.08);
  }

  .stat-label {
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .stat-value {
    font-size: clamp(20px, 2.2vw, 27px);
    font-weight: 800;
    letter-spacing: -0.5px;
    line-height: 1.08;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .stat-hint {
    font-size: 10px;
    font-weight: 600;
    color: rgba(140, 140, 135, 0.86);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .date-strip {
    margin-top: 10px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 9px 12px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.06);
    overflow: hidden;
  }

  .date-item {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .date-label {
    font-size: 9.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
  }

  .date-value {
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .date-sep {
    width: 1px;
    height: 26px;
    background: rgba(255, 255, 255, 0.09);
    flex-shrink: 0;
  }

  .library-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }

  .library-cell {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 10px 4px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.032);
    border: 1px solid rgba(255, 255, 255, 0.055);
    text-align: center;
  }

  .lib-value {
    font-size: 16px;
    font-weight: 800;
    line-height: 1.1;
  }

  .lib-label {
    max-width: 100%;
    font-size: 9.5px;
    font-weight: 700;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hour-chart {
    display: grid;
    grid-template-columns: repeat(24, minmax(0, 1fr));
    gap: 2px;
    align-items: end;
    height: 136px;
    padding: 4px 2px 0;
  }

  .hour-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    min-width: 0;
    height: 100%;
  }

  .hour-value {
    height: 11px;
    font-size: 8px;
    font-weight: 700;
    color: var(--drawer-muted, #8c8c87);
    line-height: 11px;
    white-space: nowrap;
  }

  .hour-track {
    position: relative;
    flex: 1 1 auto;
    width: 100%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 0;
  }

  .hour-bar {
    display: block;
    width: min(100%, 10px);
    min-height: 2px;
    border-radius: 5px 5px 3px 3px;
    background: linear-gradient(180deg, #ff6b63, #ff453a);
    transition: height 260ms var(--drawer-ease), filter 140ms ease;
  }

  .hour-col:hover .hour-bar {
    filter: brightness(1.16);
  }

  .hour-bar.peak {
    background: linear-gradient(180deg, #ff958f, #ff453a);
    box-shadow: 0 0 12px rgba(255, 69, 58, 0.45);
  }

  .hour-bar.zero {
    height: 0 !important;
    min-height: 0;
  }

  .hour-label {
    height: 10px;
    font-size: 7.5px;
    font-weight: 700;
    color: rgba(140, 140, 135, 0.75);
    line-height: 10px;
    white-space: nowrap;
  }

  .week-chart {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .week-row {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr) 38px;
    align-items: center;
    gap: 8px;
  }

  .week-label {
    font-size: 10.5px;
    font-weight: 800;
    color: var(--drawer-muted, #8c8c87);
  }

  .week-track {
    height: 9px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.055);
    overflow: hidden;
  }

  .week-bar {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, rgba(255, 69, 58, 0.55), #ff453a);
    transition: width 260ms var(--drawer-ease);
  }

  .week-value {
    font-size: 10px;
    font-weight: 800;
    color: var(--drawer-text, #f2f2ee);
    text-align: right;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rank-list,
  .recent-list,
  .timeline {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .rank-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .rank-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 7px 8px;
    border-radius: 12px;
    transition: background-color 120ms linear;
  }

  .rank-row:hover {
    background: rgba(255, 255, 255, 0.05);
  }

  .rank-num {
    width: 18px;
    flex-shrink: 0;
    text-align: center;
    font-size: 10.5px;
    font-weight: 800;
    color: var(--drawer-muted, #8c8c87);
  }

  .track-thumb {
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.045);
    color: var(--drawer-muted, #8c8c87);
    border: 1px solid rgba(255, 255, 255, 0.08);
  }

  .track-thumb.small {
    width: 30px;
    height: 30px;
    border-radius: 8px;
  }

  .track-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .rank-copy,
  .recent-copy,
  .timeline-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .rank-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--drawer-text, #f2f2ee);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rank-artist {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rank-meta {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 1px;
  }

  .rank-plays {
    font-size: 10.5px;
    font-weight: 800;
    color: var(--drawer-text, #f2f2ee);
    white-space: nowrap;
  }

  .rank-time {
    font-size: 9.5px;
    font-weight: 600;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
  }

  .artist-avatar {
    position: relative;
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 50%;
    background: linear-gradient(145deg, rgba(255, 69, 58, 0.28), rgba(255, 69, 58, 0.08));
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1);
    color: #ff9d97;
    font-size: 12px;
    font-weight: 800;
  }

  .artist-fallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    line-height: 1;
  }

  .artist-avatar img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .recent-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .recent-row {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    padding: 7px 6px;
    border-radius: 11px;
    transition: background-color 120ms linear;
  }

  .recent-row:hover {
    background: rgba(255, 255, 255, 0.045);
  }

  .recent-time {
    flex-shrink: 0;
    font-size: 9.5px;
    font-weight: 700;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
  }

  .calendar-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
    min-width: 0;
  }

  .calendar-title {
    min-width: 0;
  }

  .calendar-title h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 800;
    letter-spacing: -0.2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .calendar-title p {
    margin: 2px 0 0;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .calendar-nav {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .today-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 32px;
    padding: 0 10px;
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.04);
    color: var(--drawer-text, #f2f2ee);
    font-size: 10.5px;
    font-weight: 800;
    cursor: pointer;
    transition: background-color 120ms linear, transform 100ms ease;
  }

  .today-btn:hover {
    background: rgba(255, 255, 255, 0.08);
  }

  .today-btn:active {
    transform: scale(0.95);
  }

  .weekday-head {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 5px;
    margin-bottom: 5px;
  }

  .weekday-head span {
    text-align: center;
    font-size: 9.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: rgba(140, 140, 135, 0.82);
    white-space: nowrap;
  }

  .calendar-grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 6px;
  }

  .cal-blank {
    display: block;
    aspect-ratio: 1 / 1;
    border-radius: 10px;
  }

  .cal-day {
    position: relative;
    aspect-ratio: 1 / 1;
    width: 100%;
    min-width: 0;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 11px;
    overflow: hidden;
    background-color: rgba(255, 255, 255, 0.035);
    background-size: cover;
    background-position: center;
    color: var(--drawer-text, #f2f2ee);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    padding: 4px;
    transition: transform 110ms cubic-bezier(0.2, 0, 0, 1), border-color 140ms ease, box-shadow 140ms ease;
  }

  .cal-day:hover {
    border-color: rgba(255, 255, 255, 0.22);
  }

  .cal-day:active {
    transform: scale(0.94);
  }

  .cal-day.today {
    border-color: rgba(242, 242, 238, 0.55);
  }

  .cal-day.selected {
    border-color: #ff453a;
    box-shadow: 0 0 0 1px #ff453a, 0 0 14px rgba(255, 69, 58, 0.35);
  }

  .cal-day.future {
    opacity: 0.55;
  }

  .cal-day.no-plays {
    background-color: rgba(255, 255, 255, 0.018);
  }

  .cal-day.no-plays .cal-num {
    color: rgba(140, 140, 135, 0.8);
  }

  .cal-overlay {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: transparent;
    pointer-events: none;
  }

  .cal-day.heat-1 .cal-overlay {
    box-shadow: inset 0 0 0 1px rgba(255, 69, 58, 0.16);
  }

  .cal-day.heat-2 .cal-overlay {
    box-shadow: inset 0 0 0 1px rgba(255, 69, 58, 0.3);
    background: rgba(255, 69, 58, 0.045);
  }

  .cal-day.heat-3 .cal-overlay {
    box-shadow: inset 0 0 0 1px rgba(255, 69, 58, 0.44);
    background: rgba(255, 69, 58, 0.09);
  }

  .cal-day.heat-4 .cal-overlay {
    box-shadow: inset 0 0 0 1px rgba(255, 69, 58, 0.62);
    background: rgba(255, 69, 58, 0.14);
  }

  .cal-num {
    position: relative;
    z-index: 1;
    font-size: 11px;
    font-weight: 800;
    line-height: 1;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
  }

  .cal-plays {
    position: relative;
    z-index: 1;
    align-self: flex-end;
    min-width: 15px;
    padding: 1px 4px;
    border-radius: 999px;
    background: rgba(255, 69, 58, 0.86);
    color: #fff;
    font-size: 8.5px;
    font-weight: 800;
    line-height: 1.3;
    text-align: center;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
  }

  .calendar-legend {
    margin-top: 10px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    font-size: 9.5px;
    font-weight: 700;
    color: var(--drawer-muted, #8c8c87);
  }

  .legend-dot {
    width: 9px;
    height: 9px;
    border-radius: 3px;
    border: 1px solid rgba(255, 255, 255, 0.07);
    background: rgba(255, 255, 255, 0.04);
  }

  .legend-dot.l1 { background: rgba(255, 69, 58, 0.2); }
  .legend-dot.l2 { background: rgba(255, 69, 58, 0.38); }
  .legend-dot.l3 { background: rgba(255, 69, 58, 0.58); }
  .legend-dot.l4 { background: rgba(255, 69, 58, 0.85); }

  .day-panel {
    scroll-margin-top: 10px;
  }

  .day-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
  }

  .day-head h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    letter-spacing: -0.1px;
  }

  .day-sub {
    margin: 3px 0 0;
    font-size: 11px;
    font-weight: 600;
    color: var(--drawer-muted, #8c8c87);
  }

  .day-top-song {
    position: relative;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 12px 10px 10px;
    margin-bottom: 12px;
    border-radius: 14px;
    background: linear-gradient(140deg, rgba(255, 69, 58, 0.2), rgba(255, 69, 58, 0.055));
    border: 1px solid rgba(255, 69, 58, 0.26);
  }

  .day-top-badge {
    position: absolute;
    top: -8px;
    left: 10px;
    padding: 2px 7px;
    border-radius: 999px;
    background: #ff453a;
    color: #fff;
    font-size: 8.5px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .day-section + .day-section {
    margin-top: 14px;
  }

  .day-section h4 {
    margin: 0 0 7px;
    font-size: 10.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--drawer-muted, #8c8c87);
  }

  .compact-list .rank-row {
    padding: 5px 2px;
  }

  .timeline {
    display: flex;
    flex-direction: column;
    gap: 0;
    border-left: 1px solid rgba(255, 255, 255, 0.09);
    margin-left: 24px;
    padding-left: 12px;
  }

  .timeline-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    padding: 5px 0;
  }

  .timeline-time {
    position: absolute;
    left: -51px;
    width: 34px;
    text-align: right;
    font-size: 9px;
    font-weight: 700;
    color: var(--drawer-muted, #8c8c87);
    white-space: nowrap;
  }

  .timeline-dot {
    position: absolute;
    left: -15px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #ff453a;
    box-shadow: 0 0 0 3px rgba(255, 69, 58, 0.14);
  }

  .timeline-copy {
    padding-left: 4px;
  }

  .day-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 18px 10px;
    text-align: center;
  }

  .day-state p {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--drawer-muted, #8c8c87);
  }

  .day-state.error p {
    color: #ff8a83;
  }

  .day-empty-hint {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--drawer-text, #f2f2ee);
  }

  .state-panel {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 44px 18px;
    text-align: center;
  }

  .state-panel h3,
  .empty-panel h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 800;
  }

  .state-panel p,
  .empty-panel p {
    margin: 0;
    max-width: 360px;
    font-size: 12px;
    line-height: 1.45;
    color: var(--drawer-muted, #8c8c87);
  }

  .empty-panel {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    padding: 22px 16px;
    text-align: center;
  }

  .state-icon {
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: rgba(255, 69, 58, 0.12);
    border: 1px solid rgba(255, 69, 58, 0.22);
    color: #ff6b63;
  }

  .state-icon.small {
    width: 38px;
    height: 38px;
  }

  .pill-btn {
    min-height: 38px;
    padding: 0 16px;
    border: none;
    border-radius: 999px;
    background: #ff453a;
    color: #fff;
    font-size: 12px;
    font-weight: 800;
    cursor: pointer;
  }

  .pill-btn.small {
    min-height: 32px;
    padding: 0 12px;
    font-size: 11px;
  }

  .pill-btn:active {
    transform: scale(0.96);
  }

  .skeleton {
    border-radius: 16px;
    background: linear-gradient(100deg, rgba(242, 242, 238, 0.05) 20%, rgba(242, 242, 238, 0.11) 38%, rgba(242, 242, 238, 0.05) 56%);
    background-size: 220% 100%;
    animation: skeleton-shimmer 1.4s ease-in-out infinite;
  }

  @keyframes skeleton-shimmer {
    from { background-position: 200% 0; }
    to { background-position: -20% 0; }
  }

  .profile-loading {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .hero-skeleton {
    height: 96px;
  }

  .skeleton-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .card-skeleton {
    height: 78px;
  }

  .block-skeleton {
    height: 190px;
  }

  .block-skeleton.short {
    height: 120px;
  }

  .day-loading {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 4px 0;
  }

  .line-skeleton {
    height: 38px;
    border-radius: 10px;
  }

  .line-skeleton.short {
    width: 68%;
  }

  .profile-overlay.portrait-mobile {
    padding: max(8px, env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-right, 0px)) max(8px, env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px));
  }

  .profile-overlay.portrait-mobile .profile-sheet {
    width: 100%;
    max-width: 100%;
    height: 100%;
    max-height: 100%;
    border-radius: 24px;
  }

  .profile-overlay.portrait-mobile .sheet-grab {
    height: 22px;
    padding: 5px 0 7px;
  }

  .profile-overlay.portrait-mobile .profile-head {
    padding: 8px 14px 12px;
  }

  .profile-overlay.portrait-mobile .head-avatar {
    width: 36px;
    height: 36px;
    font-size: 14px;
  }

  .profile-overlay.portrait-mobile .head-copy h2 {
    font-size: 16px;
  }

  .profile-overlay.portrait-mobile .head-copy p {
    font-size: 10.5px;
  }

  .profile-overlay.portrait-mobile .head-pill {
    display: none;
  }

  .profile-overlay.portrait-mobile .icon-btn {
    width: 34px;
    height: 34px;
  }

  .profile-overlay.portrait-mobile .profile-scroll {
    padding: 14px 14px 20px;
  }

  .profile-overlay.portrait-mobile .profile-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .profile-overlay.portrait-mobile .pane {
    gap: 12px;
  }

  .profile-overlay.portrait-mobile .charts-pair,
  .profile-overlay.portrait-mobile .rank-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .profile-overlay.portrait-mobile .summary-section {
    padding: 12px;
    border-radius: 18px;
  }

  .profile-overlay.portrait-mobile .panel {
    padding: 13px;
    border-radius: 18px;
  }

  .profile-overlay.portrait-mobile .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .profile-overlay.portrait-mobile .stat-card {
    padding: 11px 10px;
    border-radius: 14px;
  }

  .profile-overlay.portrait-mobile .stat-label {
    font-size: 9.5px;
  }

  .profile-overlay.portrait-mobile .stat-value {
    font-size: 22px;
  }

  .profile-overlay.portrait-mobile .date-strip {
    margin-top: 8px;
    padding: 8px 10px;
    gap: 10px;
  }

  .profile-overlay.portrait-mobile .date-value {
    font-size: 11.5px;
  }

  .profile-overlay.portrait-mobile .panel-head {
    margin-bottom: 10px;
    gap: 8px;
  }

  .profile-overlay.portrait-mobile .panel-head h3 {
    font-size: 13.5px;
  }

  .profile-overlay.portrait-mobile .panel-sub {
    font-size: 9.5px;
  }

  .profile-overlay.portrait-mobile .library-grid {
    gap: 5px;
  }

  .profile-overlay.portrait-mobile .library-cell {
    padding: 8px 2px;
    border-radius: 11px;
  }

  .profile-overlay.portrait-mobile .lib-value {
    font-size: 14px;
  }

  .profile-overlay.portrait-mobile .lib-label {
    font-size: 8.5px;
  }

  .profile-overlay.portrait-mobile .hour-chart {
    height: 112px;
    gap: 1px;
  }

  .profile-overlay.portrait-mobile .hour-value {
    display: none;
  }

  .profile-overlay.portrait-mobile .hour-label {
    font-size: 7px;
  }

  .profile-overlay.portrait-mobile .week-chart {
    gap: 6px;
  }

  .profile-overlay.portrait-mobile .week-row {
    grid-template-columns: 28px minmax(0, 1fr) 36px;
    gap: 6px;
  }

  .profile-overlay.portrait-mobile .rank-row {
    padding: 6px 4px;
    gap: 8px;
  }

  .profile-overlay.portrait-mobile .calendar-nav .icon-btn {
    width: 30px;
    height: 30px;
  }

  .profile-overlay.portrait-mobile .today-btn {
    height: 30px;
    padding: 0 9px;
    font-size: 10px;
  }

  .profile-overlay.portrait-mobile .calendar-title h3 {
    font-size: 15px;
  }

  .profile-overlay.portrait-mobile .calendar-grid,
  .profile-overlay.portrait-mobile .weekday-head {
    gap: 4px;
  }

  .profile-overlay.portrait-mobile .cal-day {
    border-radius: 9px;
    padding: 3px;
  }

  .profile-overlay.portrait-mobile .cal-num {
    font-size: 10px;
  }

  .profile-overlay.portrait-mobile .cal-plays {
    min-width: 13px;
    padding: 1px 3px;
    font-size: 7.5px;
  }

  .profile-overlay.portrait-mobile .skeleton-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .profile-overlay.landscape-mobile {
    padding: max(8px, env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-right, 0px)) max(8px, env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px));
  }

  .profile-overlay.landscape-mobile .profile-sheet {
    width: 100%;
    max-width: 100%;
    height: 100%;
    max-height: 100%;
    border-radius: 20px;
  }

  .profile-overlay.landscape-mobile .sheet-grab {
    height: 16px;
    padding: 3px 0 4px;
  }

  .profile-overlay.landscape-mobile .grab-bar {
    width: 36px;
    height: 4px;
  }

  .profile-overlay.landscape-mobile .profile-head {
    padding: 5px 12px 8px;
    gap: 8px;
  }

  .profile-overlay.landscape-mobile .head-identity {
    gap: 8px;
  }

  .profile-overlay.landscape-mobile .head-avatar {
    width: 30px;
    height: 30px;
    font-size: 12px;
  }

  .profile-overlay.landscape-mobile .head-copy h2 {
    font-size: 14px;
  }

  .profile-overlay.landscape-mobile .head-copy p {
    margin-top: 1px;
    font-size: 10px;
  }

  .profile-overlay.landscape-mobile .head-pill {
    padding: 4px 8px;
    font-size: 9.5px;
  }

  .profile-overlay.landscape-mobile .icon-btn {
    width: 30px;
    height: 30px;
  }

  .profile-overlay.landscape-mobile .profile-scroll {
    padding: 10px 12px 14px;
  }

  .profile-overlay.landscape-mobile .profile-layout {
    grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
    gap: 10px;
    align-items: start;
  }

  .profile-overlay.landscape-mobile .pane {
    gap: 10px;
  }

  .profile-overlay.landscape-mobile .charts-pair,
  .profile-overlay.landscape-mobile .rank-grid {
    gap: 10px;
  }

  .profile-overlay.landscape-mobile .summary-section {
    padding: 10px;
    border-radius: 16px;
  }

  .profile-overlay.landscape-mobile .panel {
    padding: 11px;
    border-radius: 16px;
  }

  .profile-overlay.landscape-mobile .panel-head {
    margin-bottom: 8px;
    gap: 6px;
  }

  .profile-overlay.landscape-mobile .panel-head h3 {
    font-size: 12px;
  }

  .profile-overlay.landscape-mobile .panel-sub {
    font-size: 8.5px;
  }

  .profile-overlay.landscape-mobile .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }

  .profile-overlay.landscape-mobile .stat-card {
    padding: 8px 9px;
    border-radius: 12px;
    gap: 2px;
  }

  .profile-overlay.landscape-mobile .stat-label {
    font-size: 8px;
  }

  .profile-overlay.landscape-mobile .stat-value {
    font-size: 17px;
  }

  .profile-overlay.landscape-mobile .stat-hint {
    display: none;
  }

  .profile-overlay.landscape-mobile .date-strip {
    margin-top: 6px;
    padding: 6px 8px;
    gap: 8px;
    border-radius: 11px;
  }

  .profile-overlay.landscape-mobile .date-label {
    font-size: 8px;
  }

  .profile-overlay.landscape-mobile .date-value {
    font-size: 10.5px;
  }

  .profile-overlay.landscape-mobile .date-sep {
    height: 22px;
  }

  .profile-overlay.landscape-mobile .library-grid {
    gap: 4px;
  }

  .profile-overlay.landscape-mobile .library-cell {
    padding: 6px 2px;
    border-radius: 9px;
  }

  .profile-overlay.landscape-mobile .lib-value {
    font-size: 12.5px;
  }

  .profile-overlay.landscape-mobile .lib-label {
    font-size: 8px;
  }

  .profile-overlay.landscape-mobile .hour-chart {
    height: 78px;
    gap: 1px;
  }

  .profile-overlay.landscape-mobile .hour-value {
    display: none;
  }

  .profile-overlay.landscape-mobile .hour-label {
    height: 8px;
    font-size: 6.5px;
    line-height: 8px;
  }

  .profile-overlay.landscape-mobile .week-chart {
    gap: 4px;
  }

  .profile-overlay.landscape-mobile .week-row {
    grid-template-columns: 24px minmax(0, 1fr) 32px;
    gap: 5px;
  }

  .profile-overlay.landscape-mobile .week-label,
  .profile-overlay.landscape-mobile .week-value {
    font-size: 9px;
  }

  .profile-overlay.landscape-mobile .week-track {
    height: 7px;
  }

  .profile-overlay.landscape-mobile .rank-row {
    padding: 4px 2px;
    gap: 6px;
  }

  .profile-overlay.landscape-mobile .rank-num {
    width: 14px;
    font-size: 9px;
  }

  .profile-overlay.landscape-mobile .track-thumb {
    width: 28px;
    height: 28px;
    border-radius: 8px;
  }

  .profile-overlay.landscape-mobile .track-thumb.small {
    width: 24px;
    height: 24px;
    border-radius: 7px;
  }

  .profile-overlay.landscape-mobile .rank-title {
    font-size: 10.5px;
  }

  .profile-overlay.landscape-mobile .rank-artist,
  .profile-overlay.landscape-mobile .rank-plays {
    font-size: 9px;
  }

  .profile-overlay.landscape-mobile .rank-time {
    font-size: 8px;
  }

  .profile-overlay.landscape-mobile .artist-avatar {
    width: 28px;
    height: 28px;
    font-size: 10px;
  }

  .profile-overlay.landscape-mobile .recent-row {
    padding: 4px 2px;
    gap: 6px;
  }

  .profile-overlay.landscape-mobile .recent-time {
    font-size: 8px;
  }

  .profile-overlay.landscape-mobile .calendar-top {
    margin-bottom: 7px;
    gap: 6px;
  }

  .profile-overlay.landscape-mobile .calendar-title h3 {
    font-size: 13px;
  }

  .profile-overlay.landscape-mobile .calendar-title p {
    font-size: 8.5px;
  }

  .profile-overlay.landscape-mobile .calendar-nav {
    gap: 3px;
  }

  .profile-overlay.landscape-mobile .calendar-nav .icon-btn {
    width: 26px;
    height: 26px;
  }

  .profile-overlay.landscape-mobile .today-btn {
    height: 26px;
    padding: 0 7px;
    font-size: 8.5px;
  }

  .profile-overlay.landscape-mobile .weekday-head,
  .profile-overlay.landscape-mobile .calendar-grid {
    gap: 3px;
  }

  .profile-overlay.landscape-mobile .weekday-head {
    margin-bottom: 3px;
  }

  .profile-overlay.landscape-mobile .weekday-head span {
    font-size: 8px;
  }

  .profile-overlay.landscape-mobile .cal-blank,
  .profile-overlay.landscape-mobile .cal-day {
    aspect-ratio: auto;
    height: 34px;
  }

  .profile-overlay.landscape-mobile .cal-day {
    border-radius: 7px;
    padding: 2px 3px;
  }

  .profile-overlay.landscape-mobile .cal-num {
    font-size: 9px;
  }

  .profile-overlay.landscape-mobile .cal-plays {
    min-width: 11px;
    padding: 0 2px;
    font-size: 6.5px;
  }

  .profile-overlay.landscape-mobile .calendar-legend {
    margin-top: 6px;
    font-size: 8px;
  }

  .profile-overlay.landscape-mobile .legend-dot {
    width: 7px;
    height: 7px;
    border-radius: 2px;
  }

  .profile-overlay.landscape-mobile .day-head h3 {
    font-size: 12px;
  }

  .profile-overlay.landscape-mobile .day-sub {
    font-size: 9.5px;
  }

  .profile-overlay.landscape-mobile .state-panel {
    padding: 20px 14px;
  }

  .profile-overlay.landscape-mobile .skeleton-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .profile-overlay.desktop-portrait .profile-sheet {
    width: min(920px, 100%);
    height: min(88dvh, 900px);
    max-height: 100%;
  }

  .profile-overlay.desktop-portrait .profile-scroll {
    padding: 18px 22px 24px;
  }

  .profile-overlay.desktop-portrait .profile-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }

  .profile-overlay.desktop-portrait .pane {
    gap: 16px;
  }

  .profile-overlay.desktop-portrait .charts-pair,
  .profile-overlay.desktop-portrait .rank-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
    align-items: start;
  }

  .profile-overlay.desktop-portrait .panel {
    padding: 18px;
    border-radius: 20px;
  }

  .profile-overlay.desktop-portrait .stat-card {
    padding: 16px 14px;
  }

  .profile-overlay.desktop-portrait .stat-value {
    font-size: 26px;
  }

  .profile-overlay.desktop-portrait .library-cell {
    padding: 12px 6px;
  }

  .profile-overlay.desktop-portrait .lib-value {
    font-size: 18px;
  }

  .profile-overlay.desktop-portrait .lib-label {
    font-size: 10px;
  }

  .profile-overlay.desktop-portrait .hour-chart {
    height: 156px;
  }

  .profile-overlay.desktop-portrait .cal-blank,
  .profile-overlay.desktop-portrait .cal-day {
    aspect-ratio: auto;
    height: 54px;
  }

  .profile-overlay.desktop-portrait .cal-day {
    border-radius: 12px;
    padding: 6px 8px;
  }

  .profile-overlay.desktop-portrait .cal-num {
    font-size: 11.5px;
  }

  .profile-overlay.desktop-portrait .cal-plays {
    font-size: 8.5px;
  }

  .profile-overlay.desktop-landscape .profile-sheet {
    width: min(1180px, 100%);
    height: min(88dvh, 900px);
    max-height: 100%;
  }

  .profile-overlay.desktop-landscape .profile-scroll {
    padding: 18px 22px 24px;
  }

  .profile-overlay.desktop-landscape .profile-layout {
    grid-template-columns: minmax(0, 1.04fr) minmax(0, 0.96fr);
    gap: 16px;
  }

  .profile-overlay.desktop-landscape .cal-blank,
  .profile-overlay.desktop-landscape .cal-day {
    aspect-ratio: auto;
    height: 54px;
  }

  .profile-overlay.desktop-landscape .cal-day {
    border-radius: 12px;
    padding: 6px 8px;
  }

  .profile-overlay.desktop-landscape .cal-num {
    font-size: 11.5px;
  }

  .profile-overlay.desktop-landscape .cal-plays {
    font-size: 8.5px;
  }

  @media (max-width: 680px) {
    .profile-overlay.desktop-portrait .charts-pair,
    .profile-overlay.desktop-portrait .rank-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .profile-overlay.desktop-portrait .panel {
      padding: 15px;
    }

    .profile-overlay.desktop-portrait .cal-blank,
    .profile-overlay.desktop-portrait .cal-day {
      height: 46px;
    }
  }

  .profile-overlay.reduced-motion .profile-sheet,
  .profile-overlay.reduced-motion .profile-backdrop,
  .profile-overlay.reduced-motion .hour-bar,
  .profile-overlay.reduced-motion .week-bar,
  .profile-overlay.reduced-motion .grab-bar,
  .profile-overlay.reduced-motion .icon-btn,
  .profile-overlay.reduced-motion .today-btn,
  .profile-overlay.reduced-motion .cal-day,
  .profile-overlay.reduced-motion .rank-row,
  .profile-overlay.reduced-motion .skeleton {
    animation: none !important;
    transition: none !important;
  }

  @media (prefers-reduced-motion: reduce) {
    .profile-sheet,
    .profile-backdrop,
    .hour-bar,
    .week-bar,
    .grab-bar,
    .icon-btn,
    .today-btn,
    .cal-day,
    .rank-row,
    .skeleton {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
