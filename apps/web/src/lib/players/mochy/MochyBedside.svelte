<script lang="ts">
  import MochyCover from "./MochyCover.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import MochyLyrics from "./MochyLyrics.svelte";
  import MochyProgress from "./MochyProgress.svelte";
  import MochyTransport from "./MochyTransport.svelte";
  import { bedsideInk, formatTime, rememberStyleTones } from "./themes.ts";
  import type { BedsideClockFace, MochyLyricsInput, MochyOptions, MochyTrack } from "./types.ts";

  let {
    variant = "BEDSIDE",
    track = null,
    queue = [],
    queueIndex = 0,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    lyrics = null,
    options,
    reducedMotion = false,
    isLandscape = false,
    shuffle = false,
    repeat = "off",
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onShuffle,
    onRepeat,
    onClose,
    onOpenSettings,
  }: {
    variant?: "BEDSIDE" | "BEDSIDE_TILES";
    track?: MochyTrack | null;
    queue?: MochyTrack[];
    queueIndex?: number;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    lyrics?: MochyLyricsInput | null;
    options: MochyOptions;
    reducedMotion?: boolean;
    isLandscape?: boolean;
    shuffle?: boolean;
    repeat?: "off" | "all" | "one";
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onSelectTrack?: (index: number, track: MochyTrack) => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onClose?: () => void;
    onOpenSettings?: () => void;
  } = $props();

  let now = $state(new Date());
  let page = $state(0);
  let clockFace = $state<BedsideClockFace>(options.bedsideClockFace);
  let musicTilePage = $state(options.bedsideMusicTilePage % 2);
  let infoTilePage = $state(options.bedsideInfoTilePage % 5);
  let rest = $state(false);
  let restTimer: ReturnType<typeof setTimeout> | null = null;
  let chromeVisible = $state(true);
  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let lastTap = 0;
  let tapTimer: ReturnType<typeof setTimeout> | null = null;
  let downPoint: { x: number; y: number; time: number; moved: boolean; target: EventTarget | null } | null = null;

  const faces: BedsideClockFace[] = ["BIG", "STACKED", "ANALOG", "COVER"];
  const seed = $derived(`${track?.title ?? ""}:${track?.artist ?? ""}`);
  const tones = $derived(rememberStyleTones(seed));
  const ink = $derived(bedsideInk(options.bedsideNightTint, tones.accent));
  const duration = $derived(durationMs || track?.durationMs || 0);
  const hours = $derived(now.getHours().toString().padStart(2, "0"));
  const minutes = $derived(now.getMinutes().toString().padStart(2, "0"));
  const seconds = $derived(now.getSeconds());
  const dateLabel = $derived(
    now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
  );
  const hourAngle = $derived(((now.getHours() % 12) + now.getMinutes() / 60) * 30);
  const minuteAngle = $derived((now.getMinutes() + seconds / 60) * 6);
  const secondAngle = $derived(seconds * 6);
  const bars = [0.24, 0.52, 0.36, 0.74, 0.44, 0.88, 0.56, 0.32, 0.68, 0.48, 0.82, 0.4, 0.6, 0.3, 0.72, 0.5];

  $effect(() => {
    const id = setInterval(() => {
      now = new Date();
    }, 1000);
    return () => clearInterval(id);
  });

  $effect(() => {
    clockFace = options.bedsideClockFace;
  });

  $effect(() => {
    // reset rest timer on any dependency changes that represent interaction
    wake();
    return () => {
      if (restTimer) clearTimeout(restTimer);
      if (pressTimer) clearTimeout(pressTimer);
      if (tapTimer) clearTimeout(tapTimer);
    };
  });

  function wake() {
    rest = false;
    if (restTimer) clearTimeout(restTimer);
    if (options.bedsideScreenSaver || options.bedsideKeepAwake) {
      restTimer = setTimeout(() => {
        rest = true;
      }, options.bedsideScreenSaver ? 18000 : 45000);
    }
  }

  function onRootPointerDown(event: PointerEvent) {
    wake();
    const target = event.target as HTMLElement;
    downPoint = {
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
      moved: false,
      target,
    };
    if (target.closest("button, input")) return;
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      pressTimer = null;
      if (downPoint && !downPoint.moved) onOpenSettings?.();
    }, 650);
  }

  function onRootPointerMove(event: PointerEvent) {
    if (!downPoint) return;
    if (Math.abs(event.clientX - downPoint.x) > 10 || Math.abs(event.clientY - downPoint.y) > 10) {
      downPoint.moved = true;
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    }
  }

  function onRootPointerUp(event: PointerEvent) {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
    const start = downPoint;
    downPoint = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const target = start.target as HTMLElement | null;
    const inClock = Boolean(target?.closest(".mochy-bedside__clock"));
    const inMusicTile = Boolean(target?.closest(".mochy-bedside-tiles__music"));
    const inInfoTile = Boolean(target?.closest(".mochy-bedside-tiles__info"));
    if (target?.closest("button, input, .mochy-progress")) return;

    if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (variant === "BEDSIDE" && page === 0) {
        const index = faces.indexOf(clockFace);
        clockFace = faces[(index + (dx < 0 ? 1 : -1) + faces.length) % faces.length];
      }
      return;
    }
    if (Math.abs(dy) > 52 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      if (variant === "BEDSIDE") {
        page = dy < 0 ? Math.min(1, page + 1) : Math.max(0, page - 1);
      } else if (inMusicTile) {
        musicTilePage = (musicTilePage + (dy < 0 ? 1 : -1) + 2) % 2;
      } else if (inInfoTile) {
        infoTilePage = (infoTilePage + (dy < 0 ? 1 : -1) + 5) % 5;
      }
      return;
    }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      if (inClock || (variant === "BEDSIDE" && page === 1)) {
        const t = performance.now();
        if (t - lastTap < 280) {
          lastTap = 0;
          if (tapTimer) {
            clearTimeout(tapTimer);
            tapTimer = null;
          }
          onPlayPause?.();
        } else {
          lastTap = t;
          tapTimer = setTimeout(() => {
            tapTimer = null;
            chromeVisible = !chromeVisible;
          }, 280);
        }
      }
    }
  }

  function cycleInfoPage(delta: number) {
    infoTilePage = (infoTilePage + delta + 5) % 5;
  }

  function cycleClockFace(delta: number) {
    const index = faces.indexOf(clockFace);
    clockFace = faces[(index + delta + faces.length) % faces.length];
  }
</script>

<div
  class={`mochy-bedside mochy-bedside--${variant.toLowerCase()}`}
  class:mochy-bedside--landscape={isLandscape}
  class:mochy-bedside--rest={rest}
  class:mochy-bedside--tint-off={options.bedsideNightTint === "OFF"}
  class:mochy-bedside--tint-orange={options.bedsideNightTint === "ORANGE"}
  class:mochy-bedside--tint-cover={options.bedsideNightTint === "COVER"}
  class:mochy-bedside--playing={playing}
  style:--bedside-ink={ink.main}
  style:--bedside-soft={ink.soft}
  style:--bedside-dim={ink.dim}
  style:--bedside-tint={ink.tint}
  onpointerdown={onRootPointerDown}
  onpointermove={onRootPointerMove}
  onpointerup={onRootPointerUp}
  onpointercancel={() => { downPoint = null; if (pressTimer) clearTimeout(pressTimer); }}
>
  <div class="mochy-bedside__tint" aria-hidden="true"></div>
  {#if options.bedsideNightTint === "COVER"}
    <div class="mochy-bedside__cover-wash" aria-hidden="true">
      {#if track?.artwork}<img src={track.artwork} alt="" />{/if}
    </div>
  {/if}

  {#if chromeVisible}
    <header class="mochy-bedside__chrome">
      {#if onClose}
        <button type="button" class="mochy-bedside__chrome-btn" aria-label="Close" onclick={onClose}>
          <MochyIcon name="chevronDown" size={18} />
        </button>
      {:else}<span></span>{/if}
      <span class="mochy-bedside__chrome-label">
        {variant === "BEDSIDE" ? (page === 0 ? "Bedside" : "Now Playing") : "Bedside Tiles"}
      </span>
      <button type="button" class="mochy-bedside__chrome-btn" aria-label="Bedside settings" onclick={onOpenSettings}>
        <MochyIcon name="more" size={18} />
      </button>
    </header>
  {/if}

  {#if variant === "BEDSIDE"}
    <div class="mochy-bedside__pages" style:transform={`translateY(${-page * 100}%)`}>
      <section
        class="mochy-bedside__page mochy-bedside__clock mochy-bedside__clock--{clockFace.toLowerCase()}"
        aria-label="Clock"
      >
        {#if clockFace === "BIG"}
          <div class="mochy-bedside__big-clock">
            <span class="mochy-bedside__date">{dateLabel}</span>
            <span class="mochy-bedside__big-time">{hours}<i>:</i>{minutes}</span>
          </div>
        {:else if clockFace === "STACKED"}
          <div class="mochy-bedside__stacked-clock">
            <span class="mochy-bedside__date">{dateLabel}</span>
            <span class="mochy-bedside__stack-hours">{hours}</span>
            <span class="mochy-bedside__stack-minutes">{minutes}</span>
          </div>
        {:else if clockFace === "ANALOG"}
          <div class="mochy-bedside__analog-wrap">
            <svg class="mochy-bedside__analog" viewBox="0 0 200 200" role="img" aria-label={`Analog clock ${hours}:${minutes}`}>
              <circle cx="100" cy="100" r="96" fill="none" stroke="currentColor" stroke-opacity="0.16" stroke-width="2" />
              {#each Array.from({ length: 60 }) as _, i (i)}
                <line
                  x1="100"
                  y1="12"
                  x2="100"
                  y2={i % 5 === 0 ? 24 : 18}
                  stroke="currentColor"
                  stroke-opacity={i % 5 === 0 ? 0.9 : 0.32}
                  stroke-width={i % 5 === 0 ? 2.4 : 1}
                  transform={`rotate(${i * 6} 100 100)`}
                />
              {/each}
              <line x1="100" y1="100" x2="100" y2="54" stroke="currentColor" stroke-width="5" stroke-linecap="round" transform={`rotate(${hourAngle} 100 100)`} />
              <line x1="100" y1="100" x2="100" y2="34" stroke="currentColor" stroke-width="3" stroke-linecap="round" transform={`rotate(${minuteAngle} 100 100)`} />
              <line x1="100" y1="112" x2="100" y2="24" stroke="var(--bedside-soft)" stroke-width="1.4" stroke-linecap="round" transform={`rotate(${secondAngle} 100 100)`} />
              <circle cx="100" cy="100" r="5" fill="currentColor" />
            </svg>
            <span class="mochy-bedside__analog-date">{dateLabel}</span>
          </div>
        {:else}
          <div class="mochy-bedside__cover-clock">
            <div class="mochy-bedside__cover-art">
              <MochyCover coverStyle="SQUARED" {track} size="100%" radius={28} />
            </div>
            <div class="mochy-bedside__cover-readout">
              <span class="mochy-bedside__date">{dateLabel}</span>
              <span class="mochy-bedside__big-time">{hours}<i>:</i>{minutes}</span>
            </div>
          </div>
        {/if}
        <div class="mochy-bedside__face-dots" aria-hidden="true">
          {#each faces as face (face)}
            <span class:mochy-bedside__dot--active={face === clockFace}></span>
          {/each}
        </div>
      </section>

      <section class="mochy-bedside__page mochy-bedside__now" aria-label="Now playing">
        <div class="mochy-bedside__now-cover">
          <MochyCover
            coverStyle="SQUARED"
            {track}
            size="100%"
            radius={22}
            discRotating={options.discRotating}
            {playing}
            {reducedMotion}
          />
        </div>
        <div class="mochy-bedside__now-meta">
          <h1>{track?.title ?? "Nothing playing"}</h1>
          <p>{track?.artist ?? "Unknown artist"}</p>
        </div>
        <div class="mochy-bedside__now-progress">
          <MochyProgress
            {positionMs}
            durationMs={duration}
            {playing}
            variant="line"
            onSeek={onSeek}
            {reducedMotion}
          />
          <div class="mochy-bedside__now-times">
            <span>{formatTime(positionMs)}</span>
            <span>-{formatTime(Math.max(0, duration - positionMs))}</span>
          </div>
        </div>
        <MochyTransport
          {playing}
          buttonsStyle="DEFAULT"
          transportLayout={options.transportLayout}
          {shuffle}
          {repeat}
          accent={ink.main}
          onPlayPause={onPlayPause}
          onNext={onNext}
          onPrev={onPrev}
          onShuffle={onShuffle}
          onRepeat={onRepeat}
          class="mochy-bedside__now-transport"
        />
      </section>
    </div>

    <div class="mochy-bedside__page-dots" aria-hidden="true">
      <button type="button" class:active={page === 0} aria-label="Clock" onclick={() => (page = 0)}></button>
      <button type="button" class:active={page === 1} aria-label="Now playing" onclick={() => (page = 1)}></button>
    </div>
  {:else}
    <div class="mochy-bedside-tiles">
      <section class="mochy-bedside-tiles__tile mochy-bedside-tiles__music" aria-label="Music tile">
        <div class="mochy-bedside-tiles__pager" style:transform={`translateY(${-musicTilePage * 100}%)`}>
          <div class="mochy-bedside-tiles__page mochy-bedside-tiles__cover-page">
            <MochyCover coverStyle="SQUARED" {track} size="100%" radius={26} {playing} {reducedMotion} />
            <div class="mochy-bedside-tiles__cover-caption">
              <strong>{track?.title ?? "Nothing playing"}</strong>
              <span>{track?.artist ?? "Unknown artist"}</span>
            </div>
          </div>
          <div class="mochy-bedside-tiles__page mochy-bedside-tiles__card-page">
            <MochyCover coverStyle="SQUARED" {track} size="84px" radius={18} />
            <div class="mochy-bedside-tiles__card-meta">
              <strong>{track?.title ?? "Nothing playing"}</strong>
              <span>{track?.artist ?? "Unknown artist"}</span>
            </div>
            <MochyProgress {positionMs} durationMs={duration} {playing} variant="line" onSeek={onSeek} {reducedMotion} />
            <div class="mochy-bedside-tiles__card-times">
              <span>{formatTime(positionMs)}</span>
              <span>-{formatTime(Math.max(0, duration - positionMs))}</span>
            </div>
            <MochyTransport
              {playing}
              buttonsStyle="DEFAULT"
              transportLayout={options.transportLayout}
              {shuffle}
              {repeat}
              accent={ink.main}
              compact
              onPlayPause={onPlayPause}
              onNext={onNext}
              onPrev={onPrev}
              onShuffle={onShuffle}
              onRepeat={onRepeat}
            />
          </div>
        </div>
        <div class="mochy-bedside-tiles__dots" aria-hidden="true">
          <span class:mochy-bedside__dot--active={musicTilePage === 0}></span>
          <span class:mochy-bedside__dot--active={musicTilePage === 1}></span>
        </div>
      </section>

      <section class="mochy-bedside-tiles__tile mochy-bedside-tiles__info" aria-label="Info tile">
        <div class="mochy-bedside-tiles__pager mochy-bedside-tiles__pager--five" style:transform={`translateY(${-infoTilePage * 100}%)`}>
          <div class="mochy-bedside-tiles__page mochy-bedside-tiles__lyrics-page">
            <MochyLyrics
              {lyrics}
              {positionMs}
              {playing}
              {options}
              {reducedMotion}
              variant="tile"
              onSeek={onSeek}
            />
          </div>
          <div class="mochy-bedside-tiles__page mochy-bedside-tiles__stacked-page">
            <span class="mochy-bedside__date">{dateLabel}</span>
            <span class="mochy-bedside__stack-hours">{hours}</span>
            <span class="mochy-bedside__stack-minutes">{minutes}</span>
          </div>
          <div class="mochy-bedside-tiles__page mochy-bedside-tiles__dial-page">
            <svg class="mochy-bedside__analog mochy-bedside__analog--dial" viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="86" fill="none" stroke="currentColor" stroke-opacity="0.12" stroke-width="2" />
              {#each Array.from({ length: 12 }) as _, i (i)}
                <line x1="100" y1="18" x2="100" y2={i % 3 === 0 ? 34 : 27} stroke="currentColor" stroke-opacity={i % 3 === 0 ? 0.7 : 0.3} stroke-width={i % 3 === 0 ? 2 : 1} transform={`rotate(${i * 30} 100 100)`} />
              {/each}
              <line x1="100" y1="100" x2="100" y2="62" stroke="currentColor" stroke-width="4" stroke-linecap="round" transform={`rotate(${hourAngle} 100 100)`} />
              <line x1="100" y1="100" x2="100" y2="44" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" transform={`rotate(${minuteAngle} 100 100)`} />
              <circle cx="100" cy="100" r="4" fill="currentColor" />
            </svg>
          </div>
          <div class="mochy-bedside-tiles__page mochy-bedside-tiles__bars-page">
            <span class="mochy-bedside-tiles__corner-clock">{hours}:{minutes}</span>
            <div class="mochy-bedside__bars" aria-hidden="true">
              {#each bars as level, i (i)}
                <i style:--bar={String(level)} style:animation-delay={`${i * 55}ms`}></i>
              {/each}
            </div>
          </div>
          <div class="mochy-bedside-tiles__page mochy-bedside-tiles__bars-page">
            <span class="mochy-bedside-tiles__corner-dial" aria-hidden="true">
              <svg class="mochy-bedside__analog mochy-bedside__analog--mini" viewBox="0 0 200 200">
                <circle cx="100" cy="100" r="88" fill="none" stroke="currentColor" stroke-opacity="0.14" stroke-width="4" />
                <line x1="100" y1="100" x2="100" y2="52" stroke="currentColor" stroke-width="6" stroke-linecap="round" transform={`rotate(${hourAngle} 100 100)`} />
                <line x1="100" y1="100" x2="100" y2="34" stroke="currentColor" stroke-width="4" stroke-linecap="round" transform={`rotate(${minuteAngle} 100 100)`} />
              </svg>
            </span>
            <div class="mochy-bedside__bars" aria-hidden="true">
              {#each bars as level, i (i)}
                <i style:--bar={String(level)} style:animation-delay={`${i * 55 + 120}ms`}></i>
              {/each}
            </div>
          </div>
        </div>
        <div class="mochy-bedside-tiles__dots" aria-hidden="true">
          {#each Array.from({ length: 5 }) as _, i (i)}
            <span class:mochy-bedside__dot--active={infoTilePage === i}></span>
          {/each}
        </div>
        <div class="mochy-bedside-tiles__info-controls">
          <button type="button" aria-label="Previous info page" onclick={() => cycleInfoPage(-1)}>
            <MochyIcon name="chevronUp" size={14} />
          </button>
          <button type="button" aria-label="Next info page" onclick={() => cycleInfoPage(1)}>
            <MochyIcon name="chevronDown" size={14} />
          </button>
        </div>
      </section>
    </div>
    {#if chromeVisible}
      <div class="mochy-bedside-tiles__clock-switch">
        <button type="button" aria-label="Previous clock face" onclick={() => cycleClockFace(-1)}>
          <MochyIcon name="chevronLeft" size={14} />
        </button>
        <span>{clockFace.toLowerCase()}</span>
        <button type="button" aria-label="Next clock face" onclick={() => cycleClockFace(1)}>
          <MochyIcon name="chevronRight" size={14} />
        </button>
      </div>
    {/if}
  {/if}
</div>
