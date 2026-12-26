<script lang="ts">
  import { onMount, tick } from "svelte";
  import { appState, goBack, onStateChange } from "../state.ts";
  import { getListeningStats, getDayPlays, onMetadataHydrated, peekPreloadedListeningStats } from "../api.ts";
  import type { ListeningStats, DailyPlayStat, DayDetail } from "../api.ts";
  import Icon from "./Icon.svelte";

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

  let stats = $state<ListeningStats | null>(peekPreloadedListeningStats());
  let loading = $state(stats === null);
  let error = $state("");
  let failedArtistImages = $state<Record<string, boolean>>({});

  let monthCursor = $state(startOfMonth(new Date()));
  let selectedDate = $state<string | null>(null);
  let dayDetail = $state<DayDetail | null>(null);
  let dayLoading = $state(false);
  let dayError = $state("");
  let todayKey = $state(todayString());

  let dayPanelEl: HTMLElement | undefined = $state();
  let statsToken = 0;
  let dayToken = 0;

  let accountName = $state("");
  let accountHandle = $state("");
  let accountThumb = $state("");
  let accountInitial = $derived((accountName || "G").trim().charAt(0).toUpperCase() || "G");

  function syncAccount() {
    accountName = appState.youtubeAccountName || appState.spotifyAccountName || "Guest";
    accountHandle =
      appState.youtubeAccountChannelHandle ||
      appState.youtubeAccountEmail ||
      appState.spotifyAccountName ||
      "";
    accountThumb = appState.youtubeAccountThumbnail || appState.spotifyAccountThumbnail || "";
  }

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
    if (hours > 0) return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;
    return `${minutes}m`;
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

  function hourLabel(hour: number) {
    if (hour === 0) return "12 AM";
    if (hour < 12) return `${hour} AM`;
    if (hour === 12) return "12 PM";
    return `${hour - 12} PM`;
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
    const offset = (first.getDay() + 6) % 7;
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

  const monthLabel = $derived(`${MONTHS[monthCursor.getMonth()]} ${monthCursor.getFullYear()}`);

  const monthPlays = $derived(
    calendarCells.reduce((sum, cell) => sum + (cell.blank ? 0 : cell.stat?.plays ?? 0), 0),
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

  const activeDays = $derived((stats?.daily ?? []).filter((d) => d.plays > 0).length);

  const avgPerActiveDay = $derived(
    activeDays > 0 ? Math.round((stats?.total_plays ?? 0) / activeDays) : 0,
  );

  const selectedDayStat = $derived(selectedDate ? dailyByDate.get(selectedDate) : undefined);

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

  const peakWeekday = $derived.by(() => {
    const weekday = stats?.weekday ?? [];
    let idx = -1;
    let best = 0;
    weekday.forEach((v, i) => {
      if (v > best) {
        best = v;
        idx = i;
      }
    });
    return idx;
  });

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

  function hourBarHeight(count: number) {
    if (maxHourly <= 0 || count <= 0) return 0;
    return Math.max(6, Math.round((count / maxHourly) * 100));
  }

  function weekBarWidth(count: number) {
    if (maxWeekday <= 0 || count <= 0) return 0;
    return Math.max(4, Math.round((count / maxWeekday) * 100));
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
    if (window.matchMedia("(max-width: 959px)").matches) {
      await tick();
      dayPanelEl?.scrollIntoView({
        behavior: appState.reducedMotion ? "auto" : "smooth",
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
    monthCursor = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + delta, 1);
  }

  function goToday() {
    monthCursor = startOfMonth(new Date());
  }

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !selectedDate) return;
      e.preventDefault();
      closeDay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  onMount(() => {
    todayKey = todayString();
    syncAccount();
    const off = onStateChange(syncAccount);
    void loadStats();
    let alive = true;
    let unlistenHydrated: (() => void) | undefined;
    onMetadataHydrated(() => {
      if (!alive) return;
      void loadStats();
      if (selectedDate) void loadDay(selectedDate);
    })
      .then((unlisten) => {
        if (alive) unlistenHydrated = unlisten;
        else unlisten();
      })
      .catch(() => {});
    return () => {
      alive = false;
      off();
      unlistenHydrated?.();
    };
  });
</script>

<div class="stats-page">
  <header class="topbar">
    <button class="back-btn" type="button" onclick={() => goBack("/home")}>
      <Icon name="chevron-left" size={18} />
      <span>Back</span>
    </button>
    <div class="topbar-title">
      <span class="dot-glyph" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <span class="topbar-name">Listening Stats</span>
    </div>
    {#if stats}
      <span class="topbar-pill">
        <span class="pulse" aria-hidden="true"></span>
        {formatNumber(stats.total_plays)} plays
      </span>
    {/if}
  </header>

  <div class="stats-body">
    {#if loading && !stats}
      <div class="stats-skeleton" aria-live="polite" aria-label="Loading listening stats">
        <div class="sk sk-hero"></div>
        <div class="sk-row">
          {#each Array(4) as _, i}
            <div class="sk sk-metric" style="animation-delay:{i * 90}ms"></div>
          {/each}
        </div>
        <div class="sk-grid">
          <div class="sk sk-panel"></div>
          <div class="sk sk-panel short"></div>
        </div>
      </div>
    {:else if error && !stats}
      <div class="state-panel" role="alert">
        <div class="state-icon"><Icon name="headset" size={26} /></div>
        <h2>Could not load listening stats</h2>
        <p>{error}</p>
        <button class="pill-btn" type="button" onclick={() => void loadStats()}>Try again</button>
      </div>
    {:else if stats}
      <section class="hero" aria-label="Listening overview">
        <div class="hero-top">
          <div class="hero-main">
            <div class="hero-ident">
              <span class="hero-avatar">
                {#if accountThumb}
                  <img src={accountThumb} alt="" draggable="false" />
                {:else}
                  <span class="dot-font">{accountInitial}</span>
                {/if}
              </span>
              <div class="hero-ident-copy">
                <span class="eyebrow">Listening profile</span>
                <h1>{accountName}</h1>
                <p>{accountHandle || "On this device"}</p>
              </div>
            </div>
            <p class="hero-caption">All-time listening history, kept on this device.</p>
          </div>

          <div class="hero-figure">
            <div class="hero-figure-top">
              <span class="eyebrow">Total plays</span>
              <span class="hero-matrix" aria-hidden="true">
                {#each Array(28) as _}<i></i>{/each}
              </span>
            </div>
            <div class="hero-number dot-font">{formatNumber(stats.total_plays)}</div>
            <p class="hero-average">
              {#if activeDays > 0}
                Avg <strong>{formatNumber(avgPerActiveDay)}</strong> per active day
              {:else}
                No plays recorded yet
              {/if}
            </p>
          </div>
        </div>

        <div class="hero-foot">
          <div class="hero-fact">
            <span class="eyebrow">First played</span>
            <span class="hero-fact-value dot-font">{formatDateTime(stats.first_played_at)}</span>
          </div>
          <div class="hero-fact">
            <span class="eyebrow">Last played</span>
            <span class="hero-fact-value dot-font">{formatDateTime(stats.last_played_at)}</span>
          </div>
          <div class="hero-fact">
            <span class="eyebrow">Top artist</span>
            <span class="hero-fact-name">{stats.top_artists[0]?.name ?? "—"}</span>
          </div>
        </div>
      </section>

      <section class="metrics" aria-label="Key figures">
        <article class="metric metric-unique">
          <span class="metric-icon" aria-hidden="true"><Icon name="disc" size={18} /></span>
          <span class="eyebrow">Unique songs</span>
          <span class="metric-value dot-font">{formatNumber(stats.unique_tracks)}</span>
          <span class="metric-hint">Different tracks played</span>
        </article>
        <article class="metric metric-listening">
          <span class="metric-icon" aria-hidden="true"><Icon name="headset" size={18} /></span>
          <span class="eyebrow">Listening time</span>
          <span class="metric-value dot-font">{formatDuration(stats.listened_ms)}</span>
          <span class="metric-hint">Time spent playing</span>
        </article>
        <article class="metric metric-repeat">
          <span class="metric-icon" aria-hidden="true"><Icon name="repeat" size={18} /></span>
          <span class="eyebrow">Repeat plays</span>
          <span class="metric-value dot-font">{formatNumber(repeatPlays)}</span>
          <span class="metric-hint">Plays beyond the first</span>
        </article>
        <article class="metric metric-active">
          <span class="metric-icon" aria-hidden="true"><Icon name="heart" size={18} /></span>
          <span class="eyebrow">Active days</span>
          <span class="metric-value dot-font">{formatNumber(activeDays)}</span>
          <span class="metric-hint">Days with at least one play</span>
        </article>
      </section>

      {#if !hasAnyPlays}
        <section class="panel empty-panel" aria-label="No listening history">
          <div class="state-icon"><Icon name="music" size={24} /></div>
          <div class="empty-copy">
            <h2>No listening history yet</h2>
            <p>Play a song and your activity will appear here, including your daily calendar.</p>
          </div>
        </section>
      {/if}

      <div class="bento">
        <div class="bento-main">
          <section class="panel calendar-panel" aria-label="Listening calendar">
            <div class="calendar-top">
              <div class="calendar-title">
                <span class="eyebrow">Listening calendar</span>
                <h2 class="calendar-month dot-font">{monthLabel}</h2>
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
            <div class="calendar-sub">
              <span>{stats.daily.length ? "Tap a day for details" : "No listening days recorded"}</span>
              {#if monthPlays > 0}
                <span class="month-total">{formatNumber(monthPlays)} plays this month</span>
              {/if}
            </div>

            <div class="weekday-head" aria-hidden="true">
              {#each WEEKDAY_SHORT as day (day)}
                <span>{day}</span>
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
                    onclick={() => selectDay(cell)}
                  >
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
              {#each [0, 1, 2, 3, 4] as level (level)}
                <span class="legend-cell l{level}"></span>
              {/each}
              <span>More</span>
            </div>
          </section>

          {#if selectedDate}
            <section class="panel day-panel" bind:this={dayPanelEl} aria-label="Day detail">
                <div class="day-head">
                <div class="day-head-copy">
                  <span class="eyebrow">Day detail</span>
                  <h3 class="day-date">{formatDateLong(selectedDate)}</h3>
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
                    <div class="day-top-row">
                      <span class="art art-md">
                        {#if topTrack.thumbnail}
                          <img src={topTrack.thumbnail} alt="" loading="eager" draggable="false" />
                        {:else}
                          <Icon name="music" size={16} />
                        {/if}
                      </span>
                      <span class="row-copy">
                        <span class="row-title">{topTrack.title}</span>
                        <span class="row-sub">{topTrack.artist}</span>
                      </span>
                      <span class="row-meta">
                        <span class="row-plays">{formatNumber(topTrack.plays)} {topTrack.plays === 1 ? "play" : "plays"}</span>
                        <span class="row-time">{formatDuration(topTrack.listened_ms)}</span>
                      </span>
                    </div>
                  </div>
                {/if}

                {#if dayDetail.tracks.length > 0}
                  <div class="day-section">
                    <h4 class="section-label">Tracks</h4>
                    <ol class="rank-list">
                      {#each dayDetail.tracks as track, i (`${track.id}-${i}`)}
                        <li class="rank-row">
                          <span class="rank-num">{i + 1}</span>
                          <span class="art art-sm">
                            {#if track.thumbnail}
                              <img src={track.thumbnail} alt="" loading="eager" draggable="false" />
                            {:else}
                              <Icon name="music" size={14} />
                            {/if}
                          </span>
                          <span class="row-copy">
                            <span class="row-title">{track.title}</span>
                            <span class="row-sub">{track.artist}</span>
                          </span>
                          <span class="row-meta">
                            <span class="row-plays">{formatNumber(track.plays)}×</span>
                            <span class="row-time">{formatDuration(track.listened_ms)}</span>
                          </span>
                        </li>
                      {/each}
                    </ol>
                  </div>
                {/if}

                {#if dayDetail.events.length > 0}
                  <div class="day-section">
                    <h4 class="section-label">Timeline</h4>
                    <ol class="timeline">
                      {#each dayDetail.events.slice().reverse() as ev, i (`${ev.track_id}-${ev.played_at}-${i}`)}
                        <li class="timeline-row">
                          <span class="timeline-time">{formatClock(ev.played_at)}</span>
                          <span class="timeline-dot" aria-hidden="true"></span>
                          <span class="row-copy">
                            <span class="row-title">{ev.title}</span>
                            <span class="row-sub">{ev.artist}</span>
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

        <aside class="bento-side">
          <section class="panel library-panel" aria-label="Library totals">
            <div class="panel-head">
              <h2 class="panel-title dot-font">Library</h2>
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

          <section class="panel chart-panel hour-panel" aria-label="Plays by hour">
            <div class="panel-head">
              <h2 class="panel-title dot-font">By hour</h2>
              <span class="panel-sub">{peakHour >= 0 ? `Peak ${hourLabel(peakHour)}` : "24-hour activity"}</span>
            </div>
            <div class="hour-chart" role="img" aria-label="Bar chart of plays by hour of day">
              {#each stats.hourly as count, hour (hour)}
                <div
                  class="hour-col"
                  class:peak={hour === peakHour && count > 0}
                  style={`--hour:${hour}`}
                  title={`${hourLabel(hour)} — ${formatNumber(count)} ${count === 1 ? "play" : "plays"}`}
                >
                  <span class="hour-value">{count > 0 ? formatNumber(count) : ""}</span>
                  <span class="hour-track">
                    <span
                      class="hour-bar"
                      class:zero={count === 0}
                      style={count > 0 ? `height:${hourBarHeight(count)}%` : undefined}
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

          <section class="panel chart-panel week-panel" aria-label="Plays by weekday">
            <div class="panel-head">
              <h2 class="panel-title dot-font">By weekday</h2>
              <span class="panel-sub">{peakWeekday >= 0 ? `Peak ${WEEKDAY_LONG[peakWeekday]}` : "Mon to Sun"}</span>
            </div>
            <div class="week-chart" role="img" aria-label="Bar chart of plays by weekday">
              {#each stats.weekday as count, idx (idx)}
                <div
                  class="week-row"
                  class:peak={idx === peakWeekday && count > 0}
                  style={`--day:${idx}`}
                  title={`${WEEKDAY_LONG[idx]} — ${formatNumber(count)} ${count === 1 ? "play" : "plays"}`}
                >
                  <span class="week-label">{WEEKDAY_SHORT[idx]}</span>
                  <span class="week-track">
                    <span class="week-bar" style={count > 0 ? `width:${weekBarWidth(count)}%` : undefined}></span>
                  </span>
                  <span class="week-value">{formatNumber(count)}</span>
                </div>
              {/each}
            </div>
          </section>
        </aside>
      </div>

      <div class="rank-grid">
        <section class="panel top-tracks-panel" aria-label="Top tracks">
          <div class="panel-head">
            <h2 class="panel-title dot-font">Top tracks</h2>
            <span class="panel-sub">{stats.top_tracks.length ? `${stats.top_tracks.length} ranked` : "No plays yet"}</span>
          </div>
          {#if stats.top_tracks.length === 0}
            <p class="panel-empty">No tracks played yet.</p>
          {:else}
            <ol class="rank-list">
              {#each stats.top_tracks.slice(0, 12) as track, i (track.id)}
                <li class="rank-row">
                  <span class="rank-num">{i + 1}</span>
                  <span class="art art-md">
                    {#if track.thumbnail}
                      <img src={track.thumbnail} alt="" loading="eager" draggable="false" />
                    {:else}
                      <Icon name="music" size={16} />
                    {/if}
                  </span>
                  <span class="row-copy">
                    <span class="row-title">{track.title}</span>
                    <span class="row-sub">{track.artist}</span>
                  </span>
                  <span class="row-meta">
                    <span class="row-plays">{formatNumber(track.plays)} {track.plays === 1 ? "play" : "plays"}</span>
                    <span class="row-time">{formatDuration(track.listened_ms)}</span>
                  </span>
                </li>
              {/each}
            </ol>
          {/if}
        </section>

        <section class="panel top-artists-panel" aria-label="Top artists">
          <div class="panel-head">
            <h2 class="panel-title dot-font">Top artists</h2>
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
                        loading="eager"
                        draggable="false"
                        onerror={() => (failedArtistImages[`img:${artist.name}`] = true)}
                      />
                    {/if}
                  </span>
                  <span class="row-copy">
                    <span class="row-title">{artist.name}</span>
                    <span class="row-sub">{formatDuration(artist.listened_ms)} listened</span>
                  </span>
                  <span class="row-meta">
                    <span class="row-plays">{formatNumber(artist.plays)} {artist.plays === 1 ? "play" : "plays"}</span>
                  </span>
                </li>
              {/each}
            </ol>
          {/if}
        </section>
      </div>

      <section class="panel recent-panel" aria-label="Recent plays">
        <div class="panel-head">
          <h2 class="panel-title dot-font">Recent plays</h2>
          <span class="panel-sub">Latest first</span>
        </div>
        {#if stats.recent.length === 0}
          <p class="panel-empty">No recent plays.</p>
        {:else}
          <ul class="recent-grid">
            {#each stats.recent.slice(0, 14) as play, i (`${play.track_id}-${play.played_at}-${i}`)}
              <li class="recent-row">
                <span class="art art-xs">
                  {#if play.thumbnail}
                    <img src={play.thumbnail} alt="" loading="eager" draggable="false" />
                  {:else}
                    <Icon name="music" size={14} />
                  {/if}
                </span>
                <span class="recent-copy">
                  <span class="row-title">{play.title}</span>
                  <span class="row-sub">{play.artist}</span>
                </span>
                <span class="recent-time" title={play.played_at}>{formatRelative(play.played_at)}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </section>

      <footer class="stats-foot">
        <span>Divine · Listening Stats</span>
        <span>All time</span>
      </footer>
    {/if}
  </div>
</div>

<style>
  .stats-page {
    --st-bg: var(--bg, #0a0a0a);
    --st-surface: var(--surface, #1a1a1a);
    --st-card: var(--card-gradient, linear-gradient(160deg, #1d1d1d 0%, #141414 58%, #101010 100%));
    --st-tile: var(--tile-gradient, linear-gradient(160deg, #1b1b1b 0%, #151515 100%));
    --st-recessed: var(--recessed, #030303);
    --st-art: var(--art-bg, #151515);
    --st-ink: var(--text, #f2f2ee);
    --st-ink-2: var(--text-2, #8c8c87);
    --st-line: color-mix(in srgb, var(--st-ink) 8%, transparent);
    --st-line-2: color-mix(in srgb, var(--st-ink) 15%, transparent);
    --st-line-strong: color-mix(in srgb, var(--st-ink) 24%, transparent);
    --st-fill: var(--chrome-fill, rgba(255, 255, 255, 0.055));
    --st-fill-strong: var(--chrome-fill-strong, rgba(255, 255, 255, 0.08));
    --st-fill-stronger: var(--chrome-fill-stronger, rgba(255, 255, 255, 0.13));
    --st-accent: var(--accent-red, #ff453a);
    --st-accent-ink: color-mix(in srgb, var(--accent-red, #ff453a) 78%, var(--text, #f2f2ee));
    --st-hero-number: linear-gradient(115deg, var(--st-ink) 32%, var(--st-accent) 128%);
    --st-hero-wash: radial-gradient(72% 130% at 96% 0%, color-mix(in srgb, var(--st-accent) 20%, transparent), transparent 62%);
    --st-heat-0: color-mix(in srgb, var(--st-ink) 3%, transparent);
    --st-heat-1: color-mix(in srgb, var(--st-accent) 13%, transparent);
    --st-heat-2: color-mix(in srgb, var(--st-accent) 27%, transparent);
    --st-heat-3: color-mix(in srgb, var(--st-accent) 44%, transparent);
    --st-heat-4: color-mix(in srgb, var(--st-accent) 66%, transparent);
    --st-bar-track: color-mix(in srgb, var(--st-ink) 7%, transparent);
    --st-surface-hover: color-mix(in srgb, var(--st-ink) 5%, transparent);
    --st-shadow: var(--shadow-float, 0 14px 34px rgba(0, 0, 0, 0.32));
    --st-shimmer: var(--skeleton-gradient, linear-gradient(100deg, #171717 30%, #212121 50%, #171717 70%));
    --st-placeholder: var(--placeholder-gradient, radial-gradient(circle at 38% 30%, #2c2c2c, #111111));

    position: relative;
    min-height: 100%;
    padding: 0 16px calc(224px + env(safe-area-inset-bottom, 0px));
    background-color: var(--st-bg);
    background-image:
      radial-gradient(820px 460px at 92% -120px, color-mix(in srgb, var(--st-accent) 11%, transparent), transparent 70%),
      radial-gradient(720px 420px at 0% 1180px, color-mix(in srgb, var(--st-accent) 5%, transparent), transparent 72%);
    color: var(--st-ink);
    font-variant-numeric: tabular-nums;
    overflow-x: clip;
  }

  .stats-page *,
  .stats-page *::before,
  .stats-page *::after {
    box-sizing: border-box;
  }

  .dot-font {
    font-family: "DivineDot", sans-serif;
    letter-spacing: 0.04em;
  }

  .stats-page :focus-visible {
    outline: 2px solid var(--st-accent);
    outline-offset: 2px;
  }

  /* Top bar */
  .topbar {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0 -16px;
    padding: calc(10px + env(safe-area-inset-top, 0px)) 16px 10px;
    background: color-mix(in srgb, var(--st-bg) 78%, transparent);
    backdrop-filter: blur(20px) saturate(125%);
    -webkit-backdrop-filter: blur(20px) saturate(125%);
    border-bottom: 1px solid var(--st-line);
  }

  .back-btn {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 38px;
    padding: 0 15px 0 8px;
    border: 1px solid var(--st-fill);
    border-radius: 999px;
    background: var(--st-surface);
    box-shadow: var(--shadow-up, 0 2px 8px rgba(0, 0, 0, 0.3));
    color: var(--st-ink);
    font-size: 12.5px;
    font-weight: 800;
    letter-spacing: 0.02em;
    cursor: pointer;
    transition: color 150ms ease, border-color 150ms ease, transform 120ms ease;
  }

  .back-btn:hover {
    color: var(--st-accent-ink);
    border-color: color-mix(in srgb, var(--st-accent) 36%, transparent);
  }

  .back-btn:active {
    transform: scale(0.96);
  }

  .topbar-title {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }

  .dot-glyph {
    display: grid;
    grid-template-columns: repeat(2, 4px);
    gap: 3px;
    flex-shrink: 0;
  }

  .dot-glyph i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--st-ink);
    opacity: 0.28;
  }

  .dot-glyph i:nth-child(1),
  .dot-glyph i:nth-child(4) {
    background: var(--st-accent);
    opacity: 0.95;
  }

  .dot-glyph i:nth-child(2) {
    opacity: 0.7;
  }

  .topbar-name {
    font-family: "DivineDot", sans-serif;
    font-size: 19px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    line-height: 1;
    color: var(--st-ink);
    white-space: nowrap;
  }

  .topbar-pill {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--st-fill);
    border-radius: 999px;
    background: var(--st-surface);
    color: var(--st-ink-2);
    font-family: "DivineDot", sans-serif;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .pulse {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--st-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--st-accent) 18%, transparent);
    flex-shrink: 0;
  }

  .stats-body {
    max-width: 1160px;
    margin: 0 auto;
    padding-top: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .eyebrow {
    font-family: "DivineDot", sans-serif;
    font-size: 13.5px;
    font-weight: 600;
    letter-spacing: 0.13em;
    text-transform: uppercase;
    line-height: 1;
    color: var(--st-ink-2);
  }

  /* Hero */
  .hero {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    border-radius: 28px;
    padding: 22px 20px 0;
    border: 1px solid var(--st-fill);
    background: var(--st-card);
    box-shadow: var(--st-shadow);
  }

  .hero::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    background: var(--st-hero-wash);
    pointer-events: none;
  }

  .hero::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    background-image: radial-gradient(circle, color-mix(in srgb, var(--st-ink) 22%, transparent) 1px, transparent 1.4px);
    background-size: 15px 15px;
    -webkit-mask-image: radial-gradient(105% 85% at 92% 0%, #000 0%, transparent 58%);
    mask-image: radial-gradient(105% 85% at 92% 0%, #000 0%, transparent 58%);
    opacity: 0.5;
    pointer-events: none;
  }

  .hero > * {
    position: relative;
    z-index: 1;
  }

  .hero-top {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 22px;
  }

  .hero-main {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  .hero-ident {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  .hero-avatar {
    width: 66px;
    height: 66px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 50%;
    border: 2px solid transparent;
    background:
      linear-gradient(var(--st-recessed), var(--st-recessed)) padding-box,
      conic-gradient(from 140deg, var(--st-accent), var(--st-ink), var(--st-accent)) border-box;
    color: var(--st-ink);
    font-size: 26px;
    box-shadow: 0 10px 24px color-mix(in srgb, var(--st-accent) 22%, transparent);
  }

  .hero-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: none;
  }

  .hero-ident-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .hero-ident-copy .eyebrow {
    color: var(--st-accent-ink);
  }

  .hero-ident-copy h1 {
    margin: 0;
    font-size: 26px;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.1;
    color: var(--st-ink);
    overflow-wrap: anywhere;
  }

  .hero-ident-copy p {
    margin: 0;
    font-size: 13px;
    color: var(--st-ink-2);
    overflow-wrap: anywhere;
  }

  .hero-caption {
    margin: 0;
    max-width: 42ch;
    font-size: 13px;
    line-height: 1.5;
    color: var(--st-ink-2);
  }

  .hero-figure {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .hero-figure-top {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .hero-figure-top .eyebrow {
    color: var(--st-accent-ink);
  }

  .hero-matrix {
    display: grid;
    grid-template-columns: repeat(14, 4px);
    gap: 3px;
  }

  .hero-matrix i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--st-ink) 26%, transparent);
  }

  .hero-matrix i:nth-child(3n) {
    background: var(--st-accent);
    opacity: 0.9;
  }

  .hero-matrix i:nth-child(4n + 1) {
    background: color-mix(in srgb, var(--st-accent) 55%, transparent);
  }

  .hero-number {
    font-size: clamp(76px, 17vw, 146px);
    font-weight: 700;
    line-height: 0.82;
    letter-spacing: 0.01em;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
    background: var(--st-hero-number);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }

  .hero-average {
    margin: 0;
    font-size: 12.5px;
    color: var(--st-ink-2);
  }

  .hero-average strong {
    color: var(--st-ink);
    font-weight: 800;
  }

  .hero-foot {
    display: flex;
    flex-wrap: wrap;
    gap: 14px 26px;
    margin-top: 20px;
    padding: 16px 0 18px;
    border-top: 1px solid var(--st-line);
  }

  .hero-fact {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 108px;
    padding-left: 12px;
  }

  .hero-fact::before {
    content: "";
    position: absolute;
    left: 0;
    top: 3px;
    bottom: 3px;
    width: 3px;
    border-radius: 999px;
    background: var(--st-accent);
    opacity: 0.9;
  }

  .hero-fact:nth-child(2)::before {
    opacity: 0.55;
  }

  .hero-fact:nth-child(3)::before {
    opacity: 0.32;
  }

  .hero-fact .eyebrow {
    font-size: 11.5px;
    letter-spacing: 0.12em;
    color: var(--st-ink-2);
  }

  .hero-fact-value {
    font-size: 19px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--st-ink);
  }

  .hero-fact-name {
    font-size: 15px;
    font-weight: 700;
    line-height: 1.2;
    color: var(--st-ink);
    overflow-wrap: anywhere;
  }

  /* Key figures */
  .metrics {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .metric {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: 9px;
    min-width: 0;
    padding: 16px 16px 14px;
    border: 1px solid var(--st-fill);
    border-radius: 22px;
    background: var(--st-tile);
    color: var(--st-ink);
    box-shadow: var(--st-shadow);
  }

  .metric > * {
    position: relative;
    z-index: 1;
  }

  .metric-icon {
    position: absolute;
    top: 12px;
    right: 12px;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 1px solid color-mix(in srgb, var(--st-accent) 24%, transparent);
    border-radius: 12px;
    background: color-mix(in srgb, var(--st-accent) 12%, transparent);
    color: var(--st-accent-ink);
  }

  .metric .eyebrow {
    padding-right: 42px;
    font-size: 11.5px;
    letter-spacing: 0.12em;
    color: var(--st-ink-2);
  }

  .metric-value {
    font-size: clamp(30px, 3.4vw, 42px);
    font-weight: 600;
    line-height: 0.95;
    letter-spacing: 0.02em;
    overflow-wrap: anywhere;
    color: var(--st-ink);
  }

  .metric-hint {
    font-size: 11.5px;
    line-height: 1.3;
    color: var(--st-ink-2);
    opacity: 0.82;
  }

  .metric-active {
    border-color: transparent;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: 0 14px 30px color-mix(in srgb, var(--accent, #f2f2ee) 18%, transparent);
  }

  .metric-active .metric-icon {
    border-color: transparent;
    background: var(--on-accent-fill, rgba(10, 10, 10, 0.1));
    color: var(--on-accent, #0a0a0a);
  }

  .metric-active .eyebrow,
  .metric-active .metric-hint {
    color: var(--on-accent-soft, rgba(10, 10, 10, 0.68));
    opacity: 1;
  }

  .metric-active .metric-value {
    color: inherit;
  }

  /* Panels */
  .panel {
    position: relative;
    isolation: isolate;
    min-width: 0;
    padding: 18px;
    border: 1px solid var(--st-fill);
    border-radius: 24px;
    background: var(--st-card);
    box-shadow: var(--st-shadow);
  }

  .panel::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    border-radius: inherit;
    background: radial-gradient(115% 90% at 0% 0%, color-mix(in srgb, var(--st-accent) 7%, transparent), transparent 46%);
    pointer-events: none;
  }

  .panel > * {
    position: relative;
    z-index: 1;
  }

  .panel-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin-bottom: 14px;
  }

  .panel-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    line-height: 1;
    color: var(--st-ink);
  }

  .panel-title::before {
    content: "";
    width: 8px;
    height: 8px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--st-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--st-accent) 14%, transparent);
  }

  .panel-sub {
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--st-ink-2);
    opacity: 0.85;
  }

  .panel-empty {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--st-ink-2);
  }

  .empty-panel {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 20px;
  }

  .empty-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .empty-copy h2 {
    margin: 0;
    font-size: 19px;
    font-weight: 800;
    letter-spacing: -0.01em;
    color: var(--st-ink);
  }

  .empty-copy p {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--st-ink-2);
  }

  .bento {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    align-items: start;
  }

  .bento-main,
  .bento-side {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  /* Calendar */
  .calendar-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
  }

  .calendar-title {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .calendar-title .eyebrow {
    color: var(--st-accent-ink);
  }

  .calendar-month {
    margin: 0;
    font-size: 32px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    line-height: 0.95;
    color: var(--st-ink);
  }

  .calendar-nav {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .icon-btn {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    flex-shrink: 0;
    border: 1px solid var(--st-fill);
    border-radius: 50%;
    background: var(--st-surface);
    box-shadow: var(--shadow-up, 0 2px 8px rgba(0, 0, 0, 0.3));
    color: var(--st-ink);
    cursor: pointer;
    transition: color 150ms ease, border-color 150ms ease, transform 120ms ease;
  }

  .icon-btn:hover {
    color: var(--st-accent-ink);
    border-color: color-mix(in srgb, var(--st-accent) 36%, transparent);
  }

  .icon-btn:active {
    transform: scale(0.94);
  }

  .today-btn {
    height: 38px;
    padding: 0 16px;
    border: none;
    border-radius: 999px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    cursor: pointer;
    transition: filter 150ms ease, transform 120ms ease;
  }

  .today-btn:hover {
    filter: brightness(1.06);
  }

  .today-btn:active {
    transform: scale(0.96);
  }

  .calendar-sub {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px 10px;
    margin-top: 10px;
    font-size: 12px;
    color: var(--st-ink-2);
  }

  .month-total {
    padding: 4px 10px;
    border: 1px solid color-mix(in srgb, var(--st-accent) 26%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--st-accent) 11%, transparent);
    font-family: "DivineDot", sans-serif;
    font-size: 13.5px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--st-accent-ink);
  }

  .weekday-head {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 6px;
    margin-top: 16px;
  }

  .weekday-head span {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    text-align: center;
    color: var(--st-ink-2);
    opacity: 0.85;
  }

  .weekday-head span:nth-child(n + 6) {
    color: var(--st-accent-ink);
    opacity: 0.9;
  }

  .calendar-grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 6px;
    margin-top: 8px;
  }

  .cal-blank {
    height: 50px;
  }

  .cal-day {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    height: 50px;
    min-width: 0;
    padding: 7px 8px;
    border: 1px solid var(--st-line);
    border-radius: 12px;
    background: color-mix(in srgb, var(--st-ink) 3%, transparent);
    color: var(--st-ink);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    overflow: hidden;
    transition: border-color 150ms ease, background-color 150ms ease, transform 150ms ease;
  }

  .cal-num {
    font-size: 13px;
    font-weight: 700;
    line-height: 1;
  }

  .cal-plays {
    align-self: flex-end;
    font-family: "DivineDot", sans-serif;
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1;
    opacity: 0.95;
  }

  .cal-day.no-plays {
    color: var(--st-ink-2);
    background: var(--st-heat-0);
  }

  .cal-day.heat-1 {
    border-color: color-mix(in srgb, var(--st-accent) 22%, transparent);
    background: var(--st-heat-1);
  }

  .cal-day.heat-2 {
    border-color: transparent;
    background: var(--st-heat-2);
  }

  .cal-day.heat-3 {
    border-color: transparent;
    background: var(--st-heat-3);
  }

  .cal-day.heat-4 {
    border-color: transparent;
    background: var(--st-heat-4);
    box-shadow: 0 6px 16px color-mix(in srgb, var(--st-accent) 18%, transparent);
  }

  .cal-day.future {
    opacity: 0.3;
  }

  .cal-day:hover {
    border-color: color-mix(in srgb, var(--st-accent) 42%, transparent);
    background: color-mix(in srgb, var(--st-accent) 9%, transparent);
    transform: translateY(-1px);
  }

  .cal-day.heat-1:hover {
    background: var(--st-heat-1);
  }

  .cal-day.heat-2:hover {
    border-color: transparent;
    background: var(--st-heat-2);
  }

  .cal-day.heat-3:hover {
    border-color: transparent;
    background: var(--st-heat-3);
  }

  .cal-day.heat-4:hover {
    border-color: transparent;
    background: var(--st-heat-4);
  }

  .cal-day.today::after {
    content: "";
    position: absolute;
    top: 7px;
    right: 7px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--st-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--st-accent) 20%, transparent);
  }

  .cal-day.heat-3.today::after,
  .cal-day.heat-4.today::after {
    background: var(--st-ink);
    box-shadow: none;
  }

  .cal-day.selected {
    outline: 2px solid var(--st-accent-ink);
    outline-offset: 2px;
  }

  .calendar-legend {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 5px;
    margin-top: 14px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--st-ink-2);
  }

  .calendar-legend > span:first-child {
    margin-right: 4px;
  }

  .calendar-legend > span:last-child {
    margin-left: 4px;
  }

  .legend-cell {
    width: 12px;
    height: 12px;
    border-radius: 4px;
    border: 1px solid var(--st-line);
  }

  .legend-cell.l0 {
    background: var(--st-heat-0);
  }

  .legend-cell.l1 {
    border-color: color-mix(in srgb, var(--st-accent) 22%, transparent);
    background: var(--st-heat-1);
  }

  .legend-cell.l2 {
    border-color: transparent;
    background: var(--st-heat-2);
  }

  .legend-cell.l3 {
    border-color: transparent;
    background: var(--st-heat-3);
  }

  .legend-cell.l4 {
    border-color: transparent;
    background: var(--st-heat-4);
  }

  /* Day detail */
  .day-panel {
    scroll-margin-top: 76px;
  }

  .day-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .day-head-copy {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .day-head-copy .eyebrow {
    color: var(--st-accent-ink);
  }

  .day-date {
    margin: 0;
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 1.15;
    color: var(--st-ink);
  }

  .day-sub {
    margin: 0;
    font-family: "DivineDot", sans-serif;
    font-size: 16px;
    font-weight: 500;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    line-height: 1.15;
    color: var(--st-accent-ink);
  }

  .day-loading {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 18px;
  }

  .skeleton {
    border-radius: 10px;
    background: var(--st-shimmer);
    background-size: 200% 100%;
    animation: sk-shimmer 1.5s ease-in-out infinite;
  }

  .line-skeleton {
    height: 16px;
  }

  .line-skeleton.short {
    width: 58%;
  }

  .day-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    margin-top: 16px;
    padding: 26px 16px;
    border: 1px dashed var(--st-line-strong);
    border-radius: 18px;
    background: color-mix(in srgb, var(--st-ink) 3%, transparent);
    text-align: center;
    font-size: 13px;
    color: var(--st-ink-2);
  }

  .day-state p {
    margin: 0;
  }

  .day-empty-hint {
    font-size: 12px;
    color: var(--st-ink-2);
    opacity: 0.8;
  }

  .state-icon {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--st-accent) 28%, transparent);
    background: color-mix(in srgb, var(--st-accent) 13%, transparent);
    color: var(--st-accent-ink);
  }

  .state-icon.small {
    width: 36px;
    height: 36px;
  }

  .pill-btn {
    height: 38px;
    padding: 0 18px;
    border: none;
    border-radius: 999px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    cursor: pointer;
    box-shadow: 0 10px 22px color-mix(in srgb, var(--accent, #f2f2ee) 16%, transparent);
    transition: filter 150ms ease, transform 120ms ease;
  }

  .pill-btn:hover {
    filter: brightness(1.06);
  }

  .pill-btn:active {
    transform: scale(0.96);
  }

  .pill-btn.small {
    height: 32px;
    padding: 0 14px;
    font-size: 11px;
  }

  .day-top-song {
    margin-top: 16px;
    padding: 12px;
    border: 1px solid color-mix(in srgb, var(--st-accent) 24%, transparent);
    border-radius: 18px;
    background: linear-gradient(135deg, color-mix(in srgb, var(--st-accent) 11%, transparent), transparent 70%);
  }

  .day-top-badge {
    display: inline-block;
    margin-bottom: 10px;
    padding: 3px 9px;
    border: 1px solid color-mix(in srgb, var(--st-accent) 22%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--st-accent) 12%, transparent);
    color: var(--st-accent-ink);
    font-family: "DivineDot", sans-serif;
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: 0.13em;
    text-transform: uppercase;
    line-height: 1.25;
  }

  .day-top-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .day-section {
    margin-top: 18px;
  }

  .section-label {
    margin: 0 0 9px;
    font-family: "DivineDot", sans-serif;
    font-size: 14.5px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    line-height: 1;
    color: var(--st-accent-ink);
  }

  .rank-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .rank-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 9px 8px;
    margin: 0 -8px;
    border-bottom: 1px solid var(--st-line);
    border-radius: 12px;
    transition: background-color 150ms ease;
  }

  .rank-row:last-child {
    border-bottom: none;
  }

  .rank-row:hover {
    background: var(--st-surface-hover);
  }

  .rank-num {
    width: 22px;
    flex-shrink: 0;
    font-family: "DivineDot", sans-serif;
    font-size: 17.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1;
    color: var(--st-ink-2);
    opacity: 0.7;
  }

  .rank-row:nth-child(1) .rank-num {
    color: var(--st-accent-ink);
    opacity: 1;
  }

  .rank-row:nth-child(2) .rank-num,
  .rank-row:nth-child(3) .rank-num {
    color: var(--st-ink);
    opacity: 0.82;
  }

  .art {
    position: relative;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    overflow: hidden;
    border-radius: 10px;
    background: var(--st-placeholder);
    color: var(--st-ink-2);
    box-shadow: inset 0 0 0 1px var(--st-fill);
  }

  .art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: none;
  }

  .art-md {
    width: 46px;
    height: 46px;
  }

  .art-sm {
    width: 38px;
    height: 38px;
    border-radius: 9px;
  }

  .art-xs {
    width: 34px;
    height: 34px;
    border-radius: 9px;
  }

  .row-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .row-title {
    font-size: 13.5px;
    font-weight: 700;
    line-height: 1.25;
    color: var(--st-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-sub {
    font-size: 11.5px;
    line-height: 1.25;
    color: var(--st-ink-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 3px;
    flex-shrink: 0;
    padding-left: 6px;
  }

  .row-plays {
    font-family: "DivineDot", sans-serif;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    line-height: 1;
    color: var(--st-ink);
    white-space: nowrap;
  }

  .row-time {
    font-size: 10.5px;
    line-height: 1.2;
    color: var(--st-ink-2);
    white-space: nowrap;
  }

  .timeline {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .timeline-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 7px 8px;
    margin: 0 -8px;
    border-bottom: 1px solid var(--st-line);
    border-radius: 12px;
  }

  .timeline-row:last-child {
    border-bottom: none;
  }

  .timeline-time {
    width: 54px;
    flex-shrink: 0;
    font-family: "DivineDot", sans-serif;
    font-size: 16.5px;
    font-weight: 600;
    letter-spacing: 0.06em;
    line-height: 1;
    color: var(--st-ink-2);
  }

  .timeline-dot {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--st-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--st-accent) 15%, transparent);
  }

  /* Library */
  .library-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  .library-cell {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
    padding: 14px 9px 4px;
    border-left: 1px solid var(--st-line);
  }

  .library-cell::before {
    content: "";
    position: absolute;
    top: 0;
    left: 9px;
    width: 16px;
    height: 3px;
    border-radius: 999px;
    background: var(--st-accent);
    opacity: 0.9;
  }

  .library-cell:nth-child(2)::before {
    opacity: 0.68;
  }

  .library-cell:nth-child(3)::before {
    opacity: 0.5;
  }

  .library-cell:nth-child(4)::before {
    opacity: 0.36;
  }

  .library-cell:nth-child(5)::before {
    opacity: 0.24;
  }

  .library-cell:first-child {
    padding-left: 0;
    border-left: none;
  }

  .library-cell:first-child::before {
    left: 0;
  }

  .library-cell:last-child {
    padding-right: 0;
  }

  .lib-value {
    font-family: "DivineDot", sans-serif;
    font-size: clamp(21px, 2.3vw, 30px);
    font-weight: 600;
    letter-spacing: 0.02em;
    line-height: 1;
    overflow-wrap: anywhere;
    color: var(--st-ink);
  }

  .lib-label {
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--st-ink-2);
  }

  /* Charts */
  .hour-chart {
    display: grid;
    grid-template-columns: repeat(24, minmax(0, 1fr));
    gap: 3px;
    align-items: end;
    height: 148px;
    margin-top: 4px;
  }

  .hour-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 0;
    height: 100%;
  }

  .hour-value {
    height: 11px;
    font-family: "DivineDot", sans-serif;
    font-size: 11px;
    font-weight: 500;
    line-height: 1;
    letter-spacing: 0.02em;
    color: var(--st-ink-2);
    white-space: nowrap;
  }

  .hour-track {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    flex: 1;
    width: 100%;
    min-height: 0;
  }

  .hour-bar {
    width: 100%;
    max-width: 7px;
    border-radius: 4px 4px 3px 3px;
    background: linear-gradient(180deg, color-mix(in srgb, var(--st-accent) 72%, var(--st-surface)), color-mix(in srgb, var(--st-accent) 36%, var(--st-surface)));
    opacity: 0.78;
    transition: opacity 150ms ease, background-color 150ms ease;
  }

  .hour-bar.zero {
    height: 2px;
    background: var(--st-line-2);
    opacity: 1;
  }

  .hour-col.peak .hour-bar {
    background: linear-gradient(180deg, var(--st-accent), color-mix(in srgb, var(--st-accent) 72%, var(--st-surface)));
    opacity: 1;
    box-shadow: 0 0 12px color-mix(in srgb, var(--st-accent) 32%, transparent);
  }

  .hour-col.peak .hour-value {
    color: var(--st-accent-ink);
  }

  .hour-col:hover .hour-bar:not(.zero) {
    opacity: 1;
  }

  .hour-col:hover .hour-value {
    color: var(--st-ink);
  }

  .hour-label {
    height: 10px;
    font-size: 9px;
    line-height: 10px;
    letter-spacing: 0.02em;
    color: var(--st-ink-2);
    opacity: 0.8;
    white-space: nowrap;
    overflow: visible;
  }

  .week-chart {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 4px;
  }

  .week-row {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr) 42px;
    align-items: center;
    gap: 10px;
  }

  .week-label {
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--st-ink-2);
  }

  .week-track {
    position: relative;
    height: 9px;
    border-radius: 999px;
    background: var(--st-bar-track);
    overflow: hidden;
  }

  .week-bar {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, color-mix(in srgb, var(--st-accent) 58%, var(--st-surface)), var(--st-accent));
    opacity: 0.7;
    transition: opacity 150ms ease;
  }

  .week-row:hover .week-bar {
    opacity: 1;
  }

  .week-row.peak .week-bar {
    background: var(--st-accent);
    opacity: 1;
    box-shadow: 0 0 12px color-mix(in srgb, var(--st-accent) 32%, transparent);
  }

  .week-value {
    font-family: "DivineDot", sans-serif;
    font-size: 17px;
    font-weight: 600;
    letter-spacing: 0.05em;
    line-height: 1;
    text-align: right;
    color: var(--st-ink-2);
  }

  .week-row.peak .week-label {
    color: var(--st-accent-ink);
  }

  .week-row.peak .week-value {
    color: var(--st-ink);
  }

  /* Ranked lists */
  .rank-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    align-items: start;
  }

  .artist-avatar {
    position: relative;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    flex-shrink: 0;
    overflow: hidden;
    border-radius: 50%;
    background: var(--st-placeholder);
    box-shadow: inset 0 0 0 1px var(--st-fill);
  }

  .artist-fallback {
    font-family: "DivineDot", sans-serif;
    font-size: 18px;
    font-weight: 600;
    color: var(--st-ink-2);
  }

  .artist-avatar img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: none;
  }

  .recent-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .recent-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 8px;
    margin: 0 -8px;
    border-bottom: 1px solid var(--st-line);
    border-radius: 12px;
    transition: background-color 150ms ease;
  }

  .recent-row:hover {
    background: var(--st-surface-hover);
  }

  .recent-row:last-child {
    border-bottom: none;
  }

  .recent-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .recent-row .row-title {
    font-size: 13px;
  }

  .recent-time {
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 700;
    color: var(--st-accent-ink);
    white-space: nowrap;
  }

  .stats-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 18px 4px 4px;
    font-family: "DivineDot", sans-serif;
    font-size: 13.5px;
    font-weight: 500;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--st-ink-2);
    opacity: 0.85;
  }

  /* Loading & states */
  .stats-skeleton {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .sk {
    border-radius: 24px;
    background: var(--st-shimmer);
    background-size: 200% 100%;
    animation: sk-shimmer 1.5s ease-in-out infinite;
  }

  .sk-hero {
    height: 248px;
  }

  .sk-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .sk-metric {
    height: 112px;
    border-radius: 22px;
  }

  .sk-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .sk-panel {
    height: 420px;
  }

  .sk-panel.short {
    height: 300px;
  }

  .state-panel {
    position: relative;
    isolation: isolate;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 48px 22px;
    border: 1px solid var(--st-fill);
    border-radius: 24px;
    background: var(--st-card);
    box-shadow: var(--st-shadow);
    text-align: center;
  }

  .state-panel::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    border-radius: inherit;
    background: radial-gradient(115% 90% at 50% 0%, color-mix(in srgb, var(--st-accent) 10%, transparent), transparent 52%);
    pointer-events: none;
  }

  .state-panel > * {
    position: relative;
    z-index: 1;
  }

  .state-panel h2 {
    margin: 6px 0 0;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.01em;
    color: var(--st-ink);
  }

  .state-panel p {
    margin: 0;
    max-width: 44ch;
    font-size: 13px;
    line-height: 1.5;
    color: var(--st-ink-2);
  }

  .state-panel .pill-btn {
    margin-top: 8px;
  }

  @keyframes sk-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  @media (max-width: 640px) {
    .hour-col:not(.peak) .hour-value {
      visibility: hidden;
    }
  }

  @media (max-width: 480px) {
    .library-cell {
      padding: 13px 4px 4px;
    }

    .library-cell::before {
      left: 4px;
      width: 12px;
    }

    .library-cell:first-child::before {
      left: 0;
    }

    .lib-value {
      font-size: 19px;
    }

    .lib-label {
      font-size: 8px;
      letter-spacing: 0.05em;
    }
  }

  @media (max-width: 420px) {
    .topbar-pill {
      display: none;
    }
  }

  @media (min-width: 640px) {
    .cal-blank,
    .cal-day {
      height: 62px;
    }

    .cal-day {
      padding: 9px 10px;
      border-radius: 14px;
    }

    .cal-num {
      font-size: 14px;
    }

    .cal-plays {
      font-size: 17px;
    }

    .calendar-grid,
    .weekday-head {
      gap: 8px;
    }
  }

  @media (min-width: 860px) {
    .sk-row {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }

    .metrics {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
    }

    .recent-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: 30px;
    }
  }

  @media (min-width: 940px) {
    .rank-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .panel {
      padding: 20px;
    }
  }

  @media (min-width: 960px) {
    .bento {
      grid-template-columns: minmax(0, 1.7fr) minmax(310px, 1fr);
    }

    .sk-grid {
      grid-template-columns: minmax(0, 1.7fr) minmax(310px, 1fr);
    }
  }

  @media (min-width: 820px) {
    .hero {
      padding: 26px 26px 0;
    }

    .hero-top {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: end;
      gap: 28px;
    }

    .hero-figure {
      align-items: flex-end;
      text-align: right;
    }

    .hero-figure-top {
      flex-direction: row-reverse;
    }

    .cal-blank,
    .cal-day {
      height: 68px;
    }
  }

  @media (min-width: 900px) {
    .stats-page {
      padding-left: 28px;
      padding-right: 28px;
      padding-bottom: calc(196px + env(safe-area-inset-bottom, 0px));
    }

    .topbar {
      margin: 0 -28px;
      padding: calc(12px + env(safe-area-inset-top, 0px)) 28px 12px;
    }

    .stats-body {
      padding-top: 22px;
      gap: 16px;
    }

    .bento,
    .rank-grid {
      gap: 16px;
    }

    .bento-main,
    .bento-side {
      gap: 16px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .stats-page *,
    .stats-page *::before,
    .stats-page *::after {
      transition-duration: 1ms !important;
      animation-duration: 1ms !important;
      animation-iteration-count: 1 !important;
    }
  }
</style>


