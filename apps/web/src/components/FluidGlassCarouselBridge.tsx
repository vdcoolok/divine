import { memo, useCallback, useRef, useState } from "react";
import {
  GlassCarousel,
  GlassCarouselControls,
  GlassCarouselItem,
  GlassCarouselSlides,
} from "./liquid-glass/glass-carousel";

export type FluidGlassCarouselSlide = {
  id: string;
  title: string;
  subtitle?: string;
  meta?: string;
  thumbnail?: string;
  badge?: string;
  active?: boolean;
  playing?: boolean;
};

export type FluidGlassCarouselBridgeProps = {
  slides: FluidGlassCarouselSlide[];
  ariaLabel: string;
  onPlay: (index: number, coverEl: HTMLElement | null) => void;
  onMenu?: (index: number, x: number, y: number, cardEl: HTMLElement | null) => void;
  onSubtitleClick?: (index: number) => void;
  onManage?: () => void;
  orientation?: "horizontal" | "vertical";
  height?: string;
  slideSize?: string;
  className?: string;
};

function FluidGlassCarouselBridge({
  slides,
  ariaLabel,
  onPlay,
  onMenu,
  onSubtitleClick,
  orientation = "horizontal",
  height,
  slideSize,
  className = "",
}: FluidGlassCarouselBridgeProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(() => (slides.length > 1 ? 2 : 1));
  // Home stays mounted while another tab is open (display: none). When hidden, the
  // carousel viewport measures as zero-wide, so the pager collapses to one page and
  // clamps itself to page 1. Keep the page controlled and ignore that hidden clamp,
  // so switching tabs and coming back leaves every carousel where it was.
  const handlePageChange = useCallback((next: number) => {
    if (rootRef.current && rootRef.current.clientWidth === 0) return;
    setPage(next);
  }, []);
  if (slides.length === 0) return null;
  const vertical = orientation === "vertical";
  const size =
    slideSize ??
    (vertical ? "min(60cqh, 308px, calc(100cqw - 52px))" : "clamp(168px, 24cqw, 250px)");
  return (
    <GlassCarousel
      ref={rootRef}
      aria-label={ariaLabel}
      orientation={orientation}
      height={height}
      slideSize={size}
      page={page}
      onPageChange={handlePageChange}
      className={`divine-glass-carousel ${className}`}
    >
      <GlassCarouselSlides fade bend>
        {slides.map((slide, index) => (
          <GlassCarouselItem key={slide.id}>
            <div
              className={`dgc-card${slide.active ? " is-active" : ""}`}
              data-glass-pick=""
              role="button"
              tabIndex={0}
              aria-label={`Play ${slide.title}${slide.subtitle ? ` by ${slide.subtitle}` : ""}`}
              onClick={(event) => {
                const cover = event.currentTarget.querySelector<HTMLElement>("[data-mini-origin]");
                onPlay(index, cover);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  const cover = event.currentTarget.querySelector<HTMLElement>("[data-mini-origin]");
                  onPlay(index, cover);
                }
              }}
              onContextMenu={(event) => {
                if (!onMenu) return;
                event.preventDefault();
                event.stopPropagation();
                onMenu(index, event.clientX, event.clientY, event.currentTarget);
              }}
            >
              <div className="dgc-cover" data-mini-origin="">
                {slide.thumbnail ? (
                  <img src={slide.thumbnail} alt="" draggable={false} loading="eager" />
                ) : (
                  <span className="dgc-placeholder" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor">
                      <path d="M9 18V5l12-2v13" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                      <circle cx="6" cy="18" r="3" />
                      <circle cx="18" cy="16" r="3" />
                    </svg>
                  </span>
                )}
                {slide.badge ? <span className="dgc-badge">{slide.badge}</span> : null}
                <span className="dgc-play" aria-hidden="true">
                  {slide.playing ? (
                    <span className="dgc-eq"><i /><i /><i /></span>
                  ) : (
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
                      <path d="M7 4.2 19.4 12 7 19.8Z" />
                    </svg>
                  )}
                </span>
              </div>
              <div className="dgc-info">
                <span className="dgc-title">{slide.title}</span>
                {slide.subtitle ? (
                  <button
                    type="button"
                    className="dgc-subtitle"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSubtitleClick?.(index);
                    }}
                  >
                    {slide.subtitle}
                  </button>
                ) : null}
                {slide.meta ? <span className="dgc-meta">{slide.meta}</span> : null}
              </div>
            </div>
          </GlassCarouselItem>
        ))}
      </GlassCarouselSlides>
      <GlassCarouselControls />
    </GlassCarousel>
  );
}


export default memo(FluidGlassCarouselBridge);
