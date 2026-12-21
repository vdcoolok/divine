<script lang="ts">
  // Port of Liner's FullscreenFrameGlass: six floating glass frame bands with
  // clipped 18px bottom corners (path M0 0H6A12 12 0 0 0 18 12V18H0Z).
  const CORNER_CLIP = "path('M0 0H6A12 12 0 0 0 18 12V18H0Z')";
</script>

<div class="liner-frame-glass" aria-hidden="true">
  <div class="liner-frame-glass__band liner-frame-glass__top"></div>
  <div class="liner-frame-glass__band liner-frame-glass__left"></div>
  <div class="liner-frame-glass__band liner-frame-glass__right"></div>
  <div class="liner-frame-glass__band liner-frame-glass__bottom"></div>
  <div
    class="liner-frame-glass__band liner-frame-glass__corner-left"
    style={`clip-path:${CORNER_CLIP};-webkit-clip-path:${CORNER_CLIP}`}
  ></div>
  <div
    class="liner-frame-glass__band liner-frame-glass__corner-right"
    style={`clip-path:${CORNER_CLIP};-webkit-clip-path:${CORNER_CLIP}`}
  ></div>
</div>
