<script lang="ts">
  import { tick } from "svelte";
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
  let entered = $state(false);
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
    if (e.target === e.currentTarget) requestClose();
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
        entered = false;
        loading = !loadedOnce;
        void loadStats();
        const now = startOfMonth(new Date());
        if (!loadedOnce) monthCursor = now;
        const raf = requestAnimationFrame(() => {
          entered = true;
        });
        if (typeof document !== "undefined") {
          prevOverflow = document.body.style.overflow;
          document.body.style.overflow = "hidden";
        }
        return () => {
          cancelAnimationFrame(raf);
          if (typeof document !== "undefined") {
            document.body.style.overflow = prevOverflow;
          }
        };
      }
    } else if (wasOpen) {
      wasOpen = false;
      entered = false;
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
    class:reduced-motion={reducedMotion}
    role="presentation"
    onclick={handleBackdropClick}
  >
    <div class="profile-backdrop" aria-hidden="true"></div>
    <div
      class="profile-sheet"
      class:entered
      class:dragging={dragActive}
      class:portrait-mobile={portraitMobile}
      class:landscape-mobile={landscapeMobile}
      bind:this={sheetEl}
      style={dragY > 0 ? `transform: translateY(${dragY}px); transition: none;` : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="Listening profile"
      tabindex="-1"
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
          <div class="profile-layout" class:landscape={landscapeMobile}>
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
                        <span class="artist-avatar" aria-hidden="true">{artist.name.trim().charAt(0).toUpperCase() || "?"}</span>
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

            <div class="pane pane-calendar">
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
    align-items: flex-start;
    justify-content: center;
    padding: 24px 20px;
    box-sizing: border-box;
    overflow: hidden;
  }

  .profile-backdrop {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    backdrop-filter: blur(12px) saturate(120%);
    -webkit-backdrop-filter: blur(12px) saturate(120%);
    animation: backdrop-in 220ms ease-out both;
  }

  @keyframes backdrop-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .profile-sheet {
    position: relative;
    z-index: 1;
    width: min(1060px, 100%);
    max-height: calc(100dvh - 48px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-sizing: border-box;
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 28px;
    background: var(--surface, #141414);
    color: var(--text, #f2f2ee);
    box-shadow:
      0 32px 80px rgba(0, 0, 0, 0.72),
      inset 0 1px 0 rgba(255, 255, 255, 0.07);
    transform: translateY(-108%);
    opacity: 0;
    transition:
      transform 480ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 240ms ease-out;
    will-change: transform, opacity;
  }

  .profile-sheet.entered {
    transform: translateY(0);
    opacity: 1;
  }

  .profile-sheet.dragging {
    transition: none;
    opacity: 1;
  }

  .sheet-grab {
    display: none;
    flex-shrink: 0;
    width: 100%;
    height: 26px;
    padding: 6px 0 8px;
    border: none;
    background: transparent;
    cursor: grab;
    align-items: center;
    justify-content: center;
  }

  .grab-bar {
    display: block;
    width: 44px;
    height: 5px;
    border-radius: 999px;
    background: rgba(242, 242, 238, 0.28);
  }

  .profile-head {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 18px 22px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    background: rgba(20, 20, 20, 0.92);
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
    background: var(--recessed, #030303);
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: var(--text, #f2f2ee);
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
    color: var(--text-2, #8c8c87);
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
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.04);
    color: var(--text, #f2f2ee);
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
    padding: 18px 22px 28px;
    box-sizing: border-box;
    scrollbar-width: thin;
    scrollbar-color: rgba(242, 242, 238, 0.18) transparent;
  }

  .profile-layout {
    display: grid;
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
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

  .panel {
    min-width: 0;
    padding: 16px;
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.028);
    border: 1px solid rgba(255, 255, 255, 0.065);
    box-sizing: border-box;
  }

  .panel-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
  }

  .panel-head h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    letter-spacing: -0.1px;
  }

  .panel-sub {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
  }

  .panel-empty {
    margin: 0;
    padding: 10px 0 4px;
    font-size: 12px;
    color: var(--text-2, #8c8c87);
  }

  .stat-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .stat-card {
    min-width: 0;
    padding: 13px 12px;
    border-radius: 16px;
    background: var(--recessed, #030303);
    border: 1px solid rgba(255, 255, 255, 0.055);
    box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .stat-card.accent {
    background: linear-gradient(150deg, rgba(255, 69, 58, 0.17), rgba(255, 69, 58, 0.045));
    border-color: rgba(255, 69, 58, 0.24);
  }

  .stat-label {
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-2, #8c8c87);
  }

  .stat-value {
    font-size: clamp(19px, 2.2vw, 26px);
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
    border-radius: 13px;
    background: rgba(255, 255, 255, 0.025);
    border: 1px solid rgba(255, 255, 255, 0.05);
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
    color: var(--text-2, #8c8c87);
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
    gap: 7px;
  }

  .library-cell {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 9px 4px;
    border-radius: 12px;
    background: var(--recessed, #030303);
    text-align: center;
  }

  .lib-value {
    font-size: 16px;
    font-weight: 800;
    line-height: 1.1;
  }

  .lib-label {
    font-size: 9.5px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
  }

  .hour-chart {
    display: grid;
    grid-template-columns: repeat(24, minmax(0, 1fr));
    gap: 2px;
    align-items: end;
    height: 128px;
    padding-top: 4px;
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
    color: var(--text-2, #8c8c87);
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
    width: min(100%, 12px);
    min-height: 2px;
    border-radius: 4px 4px 2px 2px;
    background: linear-gradient(180deg, #ff6b63, #ff453a);
    transition: height 260ms cubic-bezier(0.22, 1, 0.36, 1);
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
    color: var(--text-2, #8c8c87);
  }

  .week-track {
    height: 9px;
    border-radius: 999px;
    background: var(--recessed, #030303);
    overflow: hidden;
  }

  .week-bar {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, rgba(255, 69, 58, 0.55), #ff453a);
    transition: width 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .week-value {
    font-size: 10px;
    font-weight: 800;
    color: var(--text, #f2f2ee);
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
    gap: 9px;
    min-width: 0;
    padding: 6px 4px;
    border-radius: 11px;
  }

  .rank-row + .rank-row {
    border-top: 1px solid rgba(255, 255, 255, 0.035);
  }

  .rank-num {
    width: 18px;
    flex-shrink: 0;
    text-align: center;
    font-size: 10.5px;
    font-weight: 800;
    color: var(--text-2, #8c8c87);
  }

  .track-thumb {
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 9px;
    background: var(--recessed, #030303);
    color: var(--text-2, #8c8c87);
    border: 1px solid rgba(255, 255, 255, 0.055);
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
    color: var(--text, #f2f2ee);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rank-artist {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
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
    color: var(--text, #f2f2ee);
    white-space: nowrap;
  }

  .rank-time {
    font-size: 9.5px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
  }

  .artist-avatar {
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: linear-gradient(145deg, rgba(255, 69, 58, 0.26), rgba(255, 69, 58, 0.07));
    border: 1px solid rgba(255, 69, 58, 0.2);
    color: #ff8a83;
    font-size: 12px;
    font-weight: 800;
  }

  .recent-list {
    display: flex;
    flex-direction: column;
  }

  .recent-row {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    padding: 5px 4px;
  }

  .recent-row + .recent-row {
    border-top: 1px solid rgba(255, 255, 255, 0.035);
  }

  .recent-time {
    flex-shrink: 0;
    font-size: 9.5px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
  }

  .calendar-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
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
    color: var(--text-2, #8c8c87);
  }

  .calendar-nav {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .today-btn {
    height: 32px;
    padding: 0 10px;
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.04);
    color: var(--text, #f2f2ee);
    font-size: 10.5px;
    font-weight: 800;
    cursor: pointer;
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
  }

  .calendar-grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 5px;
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
    padding: 0;
    border: 1px solid rgba(255, 255, 255, 0.06);
    border-radius: 10px;
    overflow: hidden;
    background-color: var(--recessed, #030303);
    background-size: cover;
    background-position: center;
    color: var(--text, #f2f2ee);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    padding: 4px;
    box-sizing: border-box;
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
    background-color: rgba(255, 255, 255, 0.025);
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
    color: var(--text-2, #8c8c87);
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
    color: var(--text-2, #8c8c87);
  }

  .day-top-song {
    position: relative;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 12px 10px 10px;
    margin-bottom: 12px;
    border-radius: 13px;
    background: linear-gradient(140deg, rgba(255, 69, 58, 0.16), rgba(255, 69, 58, 0.04));
    border: 1px solid rgba(255, 69, 58, 0.22);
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
    color: var(--text-2, #8c8c87);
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
    color: var(--text-2, #8c8c87);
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
    color: var(--text-2, #8c8c87);
  }

  .day-state.error p {
    color: #ff8a83;
  }

  .day-empty-hint {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--text, #f2f2ee);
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
    color: var(--text-2, #8c8c87);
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

  .profile-overlay button:focus-visible {
    outline: 2px solid #ff453a;
    outline-offset: 2px;
  }

  .profile-overlay.reduced-motion .profile-sheet,
  .profile-overlay.reduced-motion .profile-backdrop,
  .profile-overlay.reduced-motion .skeleton {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }

  @media (max-width: 900px) and (orientation: portrait) {
    .profile-layout {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 620px) {
    .stat-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .skeleton-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .library-grid {
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 5px;
    }

    .lib-value {
      font-size: 14px;
    }

    .lib-label {
      font-size: 8.5px;
    }
  }

  .profile-overlay.portrait-mobile {
    padding: 0;
    align-items: flex-start;
  }

  .profile-sheet.portrait-mobile {
    width: 100vw;
    max-width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    margin: 0;
    border-radius: 0 0 26px 26px;
    border-top: none;
    border-left: none;
    border-right: none;
    padding-top: env(safe-area-inset-top, 0px);
    box-sizing: border-box;
  }

  .profile-sheet.portrait-mobile .sheet-grab {
    display: flex;
  }

  .profile-sheet.portrait-mobile .profile-head {
    padding: 10px 14px 12px;
  }

  .profile-sheet.portrait-mobile .profile-scroll {
    padding: 14px 14px calc(26px + env(safe-area-inset-bottom, 0px));
  }

  .profile-sheet.portrait-mobile .profile-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .profile-sheet.portrait-mobile .panel {
    padding: 13px 12px;
    border-radius: 16px;
  }

  .profile-sheet.portrait-mobile .stat-card {
    padding: 11px 10px;
  }

  .profile-sheet.portrait-mobile .stat-value {
    font-size: 21px;
  }

  .profile-sheet.portrait-mobile .hour-chart {
    height: 112px;
    gap: 1px;
  }

  .profile-sheet.portrait-mobile .cal-day {
    border-radius: 9px;
    padding: 3px;
  }

  .profile-sheet.portrait-mobile .cal-num {
    font-size: 10px;
  }

  .profile-sheet.portrait-mobile .cal-plays {
    font-size: 7.5px;
    min-width: 13px;
    padding: 1px 3px;
  }

  .profile-sheet.portrait-mobile .calendar-grid {
    gap: 4px;
  }

  .profile-overlay.landscape-mobile {
    padding: 8px calc(78px + env(safe-area-inset-right, 0px)) 8px max(10px, env(safe-area-inset-left, 0px));
    align-items: stretch;
  }

  .profile-sheet.landscape-mobile {
    width: 100%;
    max-width: none;
    height: calc(100dvh - 16px);
    max-height: calc(100dvh - 16px);
    margin: 0;
    border-radius: 22px;
  }

  .profile-sheet.landscape-mobile .sheet-grab {
    display: flex;
    height: 18px;
    padding: 4px 0 5px;
  }

  .profile-sheet.landscape-mobile .grab-bar {
    width: 36px;
    height: 4px;
  }

  .profile-sheet.landscape-mobile .profile-head {
    padding: 7px 12px 9px;
  }

  .profile-sheet.landscape-mobile .head-avatar {
    width: 32px;
    height: 32px;
  }

  .profile-sheet.landscape-mobile .head-copy h2 {
    font-size: 15px;
  }

  .profile-sheet.landscape-mobile .profile-scroll {
    padding: 10px 12px 16px;
  }

  .profile-sheet.landscape-mobile .profile-layout {
    grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
    gap: 10px;
  }

  .profile-sheet.landscape-mobile .pane {
    gap: 10px;
  }

  .profile-sheet.landscape-mobile .panel {
    padding: 11px;
    border-radius: 14px;
  }

  .profile-sheet.landscape-mobile .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
  }

  .profile-sheet.landscape-mobile .stat-card {
    padding: 9px 9px;
    border-radius: 12px;
  }

  .profile-sheet.landscape-mobile .stat-value {
    font-size: 18px;
  }

  .profile-sheet.landscape-mobile .stat-hint {
    display: none;
  }

  .profile-sheet.landscape-mobile .date-strip {
    margin-top: 7px;
    padding: 7px 9px;
  }

  .profile-sheet.landscape-mobile .library-grid {
    gap: 4px;
  }

  .profile-sheet.landscape-mobile .library-cell {
    padding: 7px 2px;
  }

  .profile-sheet.landscape-mobile .lib-value {
    font-size: 14px;
  }

  .profile-sheet.landscape-mobile .lib-label {
    font-size: 8px;
  }

  .profile-sheet.landscape-mobile .hour-chart {
    height: 88px;
  }

  .profile-sheet.landscape-mobile .hour-value {
    display: none;
  }

  .profile-sheet.landscape-mobile .calendar-top {
    margin-bottom: 8px;
  }

  .profile-sheet.landscape-mobile .calendar-title h3 {
    font-size: 14px;
  }

  .profile-sheet.landscape-mobile .calendar-title p {
    font-size: 9.5px;
  }

  .profile-sheet.landscape-mobile .icon-btn {
    width: 30px;
    height: 30px;
  }

  .profile-sheet.landscape-mobile .today-btn {
    height: 28px;
    padding: 0 8px;
    font-size: 9.5px;
  }

  .profile-sheet.landscape-mobile .calendar-grid,
  .profile-sheet.landscape-mobile .weekday-head {
    gap: 3px;
  }

  .profile-sheet.landscape-mobile .cal-day {
    border-radius: 8px;
    padding: 2px 3px;
  }

  .profile-sheet.landscape-mobile .cal-num {
    font-size: 9px;
  }

  .profile-sheet.landscape-mobile .cal-plays {
    font-size: 7px;
    min-width: 12px;
    padding: 0 3px;
  }

  .profile-sheet.landscape-mobile .calendar-legend {
    margin-top: 7px;
  }

  .profile-sheet.landscape-mobile .day-panel {
    scroll-margin-top: 6px;
  }

  @media (prefers-reduced-motion: reduce) {
    .profile-sheet,
    .profile-backdrop,
    .skeleton,
    .hour-bar,
    .week-bar {
      animation-duration: 0.001ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.001ms !important;
    }
  }
</style>
