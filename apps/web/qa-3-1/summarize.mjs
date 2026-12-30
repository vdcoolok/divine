import fs from "node:fs";

for (const vp of ["mobile", "desktop"]) {
  const file = `apps/web/qa-3-1/out/${vp}/summary.json`;
  if (!fs.existsSync(file)) continue;
  const s = JSON.parse(fs.readFileSync(file, "utf8"));
  console.log(`== ${vp} overallPass=${s.overallPass} scenarios=${s.scenarios.length}`);
  for (const sc of s.scenarios) {
    const m = sc.metrics || {};
    let brief = "";
    if (sc.id === "1-import") {
      brief = JSON.stringify({
        playlistId: m.playlistId,
        title: m.title,
        owner: m.owner,
        rows: m.rows,
        thumbsLoaded: m.thumbsLoaded,
        sourceLabel: m.sourceLabel,
        route: m.route,
      });
    } else if (sc.id === "2-video-playback") {
      brief = JSON.stringify({
        tA: m.tA,
        tB: m.tB,
        advance: m.advance,
        luminanceA: m.luminanceA,
        luminanceB: m.luminanceB,
        frameDiff: m.frameDiff,
        src: m.src,
        videoWidth: m.videoWidth,
        videoHeight: m.videoHeight,
      });
    } else if (sc.id === "3-offline-download-play") {
      brief = JSON.stringify({
        offlineFileSize: m.download && m.download.offlineFileSize,
        offline206: m.playback && m.playback.advance,
        src: m.playback && m.playback.src,
        mediaDeltaAfterBlock: m.server && m.server.mediaRequestsDeltaAfterBlock,
      });
    } else if (sc.id === "4-downloads-lazy-art") {
      brief = JSON.stringify({
        rowCount: m.rowCount,
        artHitsOnPage: m.artHitsOnPage,
        eagerImages: m.eagerImages,
        visibleLoaded: m.visibleLoaded,
        libLoaded: m.libLoaded,
      });
    } else if (sc.id === "5-lyrics-punctuation") {
      brief = JSON.stringify({
        totalChars: m.totalChars,
        maxFully: m.maxFully,
        maxWi: m.maxWi,
        progressDuration: m.progressDuration,
        activeRowIdxs: m.activeRowIdxs,
        scrollDelta: m.scrollDelta,
      });
    } else if (sc.id === "6-playlist-scroll-restore") {
      brief = JSON.stringify({
        saved: m.savedOffset,
        after: m.afterScrollTop,
        delta: m.restoreDelta,
        tol: m.restoreTolerance,
        setTarget: m.restoreSetTarget,
        setDelta: m.restoreSetDelta,
        shift: m.layoutShiftAfterRestore,
        bars: m.bars,
        barsMoved: m.barsMoved,
        overlay: m.overlayStyle,
      });
    } else if (sc.id === "7-audio-regression") {
      brief = JSON.stringify({
        tA: m.tA,
        tB: m.tB,
        advance: m.advance,
        paused: m.paused,
        videoStageCount: m.videoStageCount,
        src: m.src,
      });
    } else {
      brief = JSON.stringify(m).slice(0, 300);
    }
    console.log(`  ${sc.id} pass=${sc.pass} ${brief}`);
  }
}
