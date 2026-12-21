import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Play, TriangleAlert } from 'lucide-react';
import {
  ASPECTS,
  CAPTION_PRESETS,
  DEFAULT_HOOK_TOP,
  HOOK_SPEC,
  TEXT_POSITIONS,
  WATERMARK_POSITIONS,
  BROLL_POSITIONS,
  buildCaptionGroups,
  getActiveCaption,
  wrapHookLines,
  getCaptionFontPx,
  clamp,
  hexToRgba,
} from '@shared/captions.js';
import { mediaUrl } from '../api.js';

const PAD_X = 28;
const PAD_Y = 18;

/** Build a text-shadow ring that mimics an outlined subtitle glyph. */
function ringShadow(width, color, steps = 20) {
  const out = [];
  if (!(width > 0.25)) return out;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    out.push(`${(Math.cos(a) * width).toFixed(2)}px ${(Math.sin(a) * width).toFixed(2)}px 0 ${color}`);
  }
  return out;
}

function captionTextStyle(preset, scale, accent) {
  const outline = Math.max(1.1, preset.outline * scale);
  const shadowOff = preset.shadow * scale;
  const shadow40 = 'rgba(0, 0, 0, 0.42)';
  switch (preset.id) {
    case 'bold-pop':
      return {
        color: '#FFFFFF',
        fontWeight: 900,
        textShadow: [...ringShadow(outline, '#000000'), `${shadowOff}px ${shadowOff}px 0 ${shadow40}`].join(', '),
      };
    case 'clean':
      return {
        color: '#FFFFFF',
        fontWeight: 700,
        textShadow: [...ringShadow(outline, '#0B0B10'), `${shadowOff}px ${shadowOff}px 2px rgba(0,0,0,.6)`].join(', '),
      };
    case 'neon':
      return {
        color: '#FFFFFF',
        fontWeight: 900,
        textShadow: [
          ...ringShadow(outline, accent),
          `0 0 ${8 * scale}px ${hexToRgba(accent, 0.85)}`,
          `0 0 ${20 * scale}px ${hexToRgba(accent, 0.5)}`,
        ].join(', '),
      };
    case 'boxed':
      return { color: '#F7F5EF', fontWeight: 700, textShadow: 'none' };
    case 'minimal':
    default:
      return {
        color: '#F4F1EA',
        fontWeight: 500,
        textShadow: [
          ...ringShadow(Math.max(1, outline), 'rgba(0,0,0,.6)'),
          `${shadowOff}px ${shadowOff}px 2px rgba(0,0,0,.55)`,
        ].join(', '),
      };
  }
}

/* Small muted preview player for video B-roll cutaways. */
function BrollVideo({ src, fit, playing, offset }) {
  const ref = useRef(null);
  const offsetRef = useRef(offset);
  offsetRef.current = offset;
  useEffect(() => {
    const v = ref.current;
    if (!v) return undefined;
    if (playing) {
      const p = v.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else {
      try {
        v.pause();
      } catch {
        /* ignore */
      }
    }
    return undefined;
  }, [playing, src]);
  return (
    <video
      ref={ref}
      src={src}
      muted
      playsInline
      preload="auto"
      style={{ objectFit: fit === 'contain' ? 'contain' : 'cover' }}
      onLoadedMetadata={(e) => {
        try {
          e.currentTarget.currentTime = Math.max(0, Number(offsetRef.current) || 0);
        } catch {
          /* ignore */
        }
      }}
    />
  );
}

const PreviewStage = forwardRef(function PreviewStage(
  { project, clip, playing, muted = false, time, onTime, onPlayingChange, onTogglePlay },
  ref
) {
  const videoRef = useRef(null);
  const bgRef = useRef(null);
  const viewportRef = useRef(null);
  const [dims, setDims] = useState({ width: 0, height: 0, scale: 0 });
  const [videoError, setVideoError] = useState(false);

  const clipRef = useRef(clip);
  clipRef.current = clip;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const cbRef = useRef({ onTime, onPlayingChange });
  cbRef.current = { onTime, onPlayingChange };
  const pendingSeekRef = useRef(null);
  const lastEmitRef = useRef(0);
  const loopGuardRef = useRef(0);

  const aspectId = ASPECTS[clip.aspect] ? clip.aspect : '9:16';
  const aspect = ASPECTS[aspectId];
  const src = mediaUrl(project.id, project.source?.file);
  const ratio = aspect.width / aspect.height;

  /* Measure available stage space so the preview fits like a real 1080×1920 canvas. */
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    const update = () => {
      const aw = Math.max(120, el.clientWidth - PAD_X);
      const ah = Math.max(140, el.clientHeight - PAD_Y);
      const scale = Math.min(aw / aspect.width, ah / aspect.height);
      setDims((prev) => {
        const w = Math.floor(aspect.width * scale);
        const h = Math.floor(aspect.height * scale);
        if (prev.width === w && prev.height === h) return prev;
        return { width: w, height: h, scale: w / aspect.width };
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [aspect.width, aspect.height]);

  const applyTime = useCallback((target) => {
    const v = videoRef.current;
    if (!v) return;
    const bg = bgRef.current;
    if (v.readyState >= 1) {
      try {
        v.currentTime = target;
        pendingSeekRef.current = null;
      } catch {
        pendingSeekRef.current = target;
      }
    } else {
      pendingSeekRef.current = target;
    }
    if (bg && bg.readyState >= 1) {
      try {
        bg.currentTime = target;
      } catch {
        /* background will re-sync in the RAF loop */
      }
    }
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      seek(target) {
        const t = clamp(Number(target) || 0, 0, Math.max(0, Number(project.source?.duration) || 0));
        lastEmitRef.current = performance.now();
        applyTime(t);
        cbRef.current.onTime?.(t);
      },
      getTime() {
        return videoRef.current?.currentTime ?? 0;
      },
    }),
    [applyTime, project.source?.duration]
  );

  /* When a different clip is selected, park the source video at its start. */
  useEffect(() => {
    const c = clipRef.current;
    setVideoError(false);
    loopGuardRef.current = 0;
    if (c) applyTime(clamp(Number(c.start) || 0, 0, Math.max(0, (project.source?.duration || 0) - 0.01)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.id, applyTime]);

  /* Play / pause the main video and the blurred backdrop in sync. */
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return undefined;
    const c = clipRef.current;
    const bg = bgRef.current;

    if (playing) {
      if (!c) {
        cbRef.current.onPlayingChange?.(false);
        return undefined;
      }
      const now = v.currentTime;
      if (now < c.start - 0.03 || now >= c.end - 0.05) {
        applyTime(c.start);
        cbRef.current.onTime?.(c.start);
      }
      const startPlayback = () => {
        const p = v.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            if (playingRef.current) cbRef.current.onPlayingChange?.(false);
          });
        }
        if (bg) {
          const bp = bg.play();
          if (bp && typeof bp.catch === 'function') bp.catch(() => {});
        }
      };
      startPlayback();
    } else {
      v.pause();
      if (bg) bg.pause();
    }
    return undefined;
  }, [playing, clip.id, applyTime]);

  /* Keep overlay time, background sync and looping smooth. */
  useEffect(() => {
    let raf = 0;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const v = videoRef.current;
      const c = clipRef.current;
      if (!v || !c) return;
      const bg = bgRef.current;

      if (playingRef.current) {
        const t = v.currentTime;
        if (t >= c.end - 0.018) {
          if (now - loopGuardRef.current > 140) {
            loopGuardRef.current = now;
            try {
              v.currentTime = c.start;
            } catch {
              /* ignore */
            }
            if (bg) {
              try {
                bg.currentTime = c.start;
              } catch {
                /* ignore */
              }
            }
            cbRef.current.onTime?.(c.start);
            lastEmitRef.current = now;
          }
          return;
        }
        if (t < c.start - 0.35) {
          if (now - loopGuardRef.current > 140) {
            loopGuardRef.current = now;
            try {
              v.currentTime = c.start;
            } catch {
              /* ignore */
            }
          }
          return;
        }
        if (now - lastEmitRef.current >= 30) {
          lastEmitRef.current = now;
          cbRef.current.onTime?.(clamp(t, c.start, c.end));
        }
      }

      if (bg) {
        const bt = bg.currentTime;
        if (Math.abs(bt - v.currentTime) > 0.12) {
          try {
            bg.currentTime = v.currentTime;
          } catch {
            /* ignore */
          }
        }
        if (playingRef.current && bg.paused) {
          const bp = bg.play();
          if (bp && typeof bp.catch === 'function') bp.catch(() => {});
        } else if (!playingRef.current && !bg.paused) {
          bg.pause();
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const onLoadedMetadata = () => {
    const pending = pendingSeekRef.current;
    if (pending != null) {
      applyTime(pending);
      pendingSeekRef.current = null;
    }
    const bg = bgRef.current;
    if (bg && bg.readyState >= 1) {
      try {
        bg.currentTime = videoRef.current?.currentTime ?? 0;
      } catch {
        /* ignore */
      }
    }
  };

  const onCanPlay = () => {
    if (playingRef.current) {
      const v = videoRef.current;
      if (v && v.paused) {
        const p = v.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    }
  };

  /* ---------------- Overlay data ---------------- */
  const preset = CAPTION_PRESETS[clip.captionPreset] || CAPTION_PRESETS['bold-pop'];
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(clip.accent || '')) ? clip.accent : '#D6FF3F';
  const words = project.transcript?.words || [];
  const start = Number(clip.start) || 0;
  const end = Number(clip.end) || start;
  const duration = Math.max(0.1, end - start);

  const groups = useMemo(
    () =>
      clip.captionsOn === false
        ? []
        : buildCaptionGroups(words, start, end, clip.wordsPerCaption || preset.defaultWords, preset.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [words, start, end, clip.wordsPerCaption, clip.captionsOn, preset.id]
  );

  const relTime = clamp((Number(time) || 0) - start, 0, duration);
  const active = groups.length && clip.captionsOn !== false ? getActiveCaption(groups, relTime) : null;

  const hookLines = useMemo(() => {
    if (!clip.hookOn || !String(clip.hook || '').trim()) return [];
    return wrapHookLines(clip.hook, aspectId);
  }, [clip.hook, clip.hookOn, aspectId]);

  const scale = dims.scale || 0;
  const fontPx = getCaptionFontPx(preset.id, aspectId) * scale;
  const capStyle = captionTextStyle(preset, scale, accent);
  const isBoxed = preset.id === 'boxed';
  const pop = preset.id === 'bold-pop' || preset.id === 'neon';
  const sideMargin = aspectId === '16:9' ? 7.5 : 6;
  const capBottom = preset.pos[aspectId]?.capBottom ?? 0.12;
  const spacing = aspectId === '16:9' ? Math.max(preset.spacing, -0.5) : preset.spacing;

  const hookSpec = HOOK_SPEC[aspectId] || HOOK_SPEC['9:16'];
  const hookPx = hookSpec.px * scale;
  const hookTopPct = (DEFAULT_HOOK_TOP[aspectId] ?? 0.07) * 100;

  const layout = ['fill', 'blur', 'fit'].includes(clip.layout) ? clip.layout : 'fill';
  const zoom = clamp(Number(clip.zoom) || 1, 1, 3);
  const fx = clamp(Number(clip.focusX ?? 0.5), 0, 1);
  const fy = clamp(Number(clip.focusY ?? 0.45), 0, 1);

  const frameStyle = { width: dims.width || 1, height: dims.height || 1, visibility: dims.width ? 'visible' : 'hidden' };
  const aspectClass = `aspect-${aspectId.replace(':', '-')}`;

  /* ---------------- optional layers: effects, text, B-roll, logo ---------------- */
  const effectId = ['shake', 'flash', 'vignette', 'grain', 'mono'].includes(clip.effect) ? clip.effect : 'none';
  const activeTexts = (Array.isArray(clip.texts) ? clip.texts : []).filter(
    (t) => t && String(t.text || '').trim() && relTime >= Number(t.start) - 0.001 && relTime < Number(t.end)
  );
  const activeBroll = (Array.isArray(clip.broll) ? clip.broll : []).filter(
    (b) => b && b.file && relTime >= Number(b.start) - 0.001 && relTime < Number(b.end)
  );
  const wm = project.watermark || {};
  const wmUrl = wm.enabled && wm.file ? mediaUrl(project.id, `assets/${wm.file}`) : null;
  const wmCorner = WATERMARK_POSITIONS[wm.corner] || WATERMARK_POSITIONS['bottom-right'];
  const previewTextPx = (item) => {
    const styleId = item.style === 'title' || item.style === 'kicker' ? item.style : 'plain';
    const mult = styleId === 'title' ? 1.85 : styleId === 'kicker' ? 0.72 : 1;
    return Math.max(7, (clamp(Number(item.size) || 0.055, 0.025, 0.2) * aspect.width) * mult * scale);
  };

  return (
    <div className="stage-viewport" ref={viewportRef}>
      <div
        className={`preview-frame layout-${layout} ${aspectClass} fx-${effectId} ${playing ? 'is-playing' : ''}`}
        style={frameStyle}
        onClick={() => onTogglePlay?.()}
        role="button"
        tabIndex={-1}
        aria-label={playing ? 'Pause preview' : 'Play preview'}
      >
        {layout === 'blur' ? (
          <video
            ref={bgRef}
            className="v-bg"
            src={src}
            muted
            playsInline
            preload="auto"
            tabIndex={-1}
            aria-hidden="true"
          />
        ) : null}

        <video
          ref={videoRef}
          className="v-main"
          src={src}
          playsInline
          muted={muted}
          preload="auto"
          tabIndex={-1}
          style={
            layout === 'fill'
              ? { transform: `scale(${zoom})`, transformOrigin: `${fx * 100}% ${fy * 100}%` }
              : undefined
          }
          onLoadedMetadata={onLoadedMetadata}
          onCanPlay={onCanPlay}
          onError={() => setVideoError(true)}
        />

        {layout === 'fill' && Math.abs(fx - 0.5) > 0.03 ? (
          <span
            className="focus-mark"
            style={{ left: `${fx * 100}%`, top: `${fy * 100}%` }}
            aria-hidden="true"
          />
        ) : null}

        {/* Effect layers (shake/mono act through the fx-* class on the frame) */}
        {effectId === 'vignette' ? <span className="fx-layer fx-vignette" aria-hidden="true" /> : null}
        {effectId === 'grain' ? <span className="fx-layer fx-grain" aria-hidden="true" /> : null}
        {effectId === 'flash' ? <span className="fx-layer fx-flash" aria-hidden="true" /> : null}

        {/* B-roll cutaways / cards active at this moment */}
        {activeBroll.map((b) => {
          const box = (BROLL_POSITIONS[b.position] || BROLL_POSITIONS.full).box;
          const bSrc = mediaUrl(project.id, `assets/${b.file}`);
          return (
            <div
              key={b.id}
              className="broll-layer"
              style={{
                left: `${box.x * 100}%`,
                top: `${box.y * 100}%`,
                width: `${box.w * 100}%`,
                height: `${box.h * 100}%`,
              }}
            >
              {b.kind === 'image' ? (
                <img src={bSrc} alt="" style={{ objectFit: b.fit === 'contain' ? 'contain' : 'cover' }} />
              ) : (
                <BrollVideo src={bSrc} fit={b.fit} playing={playing} offset={relTime - Number(b.start || 0)} />
              )}
            </div>
          );
        })}

        {/* top & bottom soft scrims are intentionally omitted so the preview matches the export */}

        {hookLines.length > 0 ? (
          <div
            className="hook-layer"
            style={{
              top: `${hookTopPct}%`,
              left: `${sideMargin}%`,
              right: `${sideMargin}%`,
              fontSize: `${hookPx}px`,
            }}
          >
            <div
              className="hook-box"
              style={{
                padding: `${hookPx * 0.2}px ${hookPx * 0.3}px`,
                borderRadius: `${Math.max(2, hookPx * 0.05)}px`,
                boxShadow: `${hookPx * 0.09}px ${hookPx * 0.13}px 0 rgba(0, 0, 0, 0.38)`,
                background: accent,
              }}
            >
              {hookLines.map((line, i) => (
                <span key={i} className="hook-line">
                  {line}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {active ? (
          <div
            className={`cap-layer cap-${preset.id}`}
            style={{
              bottom: `${capBottom * 100}%`,
              paddingLeft: `${sideMargin}%`,
              paddingRight: `${sideMargin}%`,
              fontSize: `${fontPx}px`,
              fontFamily: preset.fontFamily,
              letterSpacing: `${spacing * scale}px`,
              textTransform: preset.upper ? 'uppercase' : 'none',
            }}
          >
            <div
              className="cap-box"
              style={
                isBoxed
                  ? {
                      background: '#0B0B10',
                      padding: `${Math.max(2, 13 * scale)}px ${Math.max(3, 15 * scale)}px`,
                      borderRadius: `${Math.max(2, 5 * scale)}px`,
                      boxShadow: `0 ${Math.max(1, 4 * scale)}px ${Math.max(2, 10 * scale)}px rgba(0,0,0,.45)`,
                    }
                  : undefined
              }
            >
              {active.group.words.map((w, i) => {
                const isActive = i === active.activeIndex;
                return (
                  <React.Fragment key={`${i}-${w.text}`}>
                    <span
                      className={`cap-word ${isActive ? 'is-active' : ''} ${isActive && pop ? 'is-pop' : ''}`}
                      style={{
                        ...capStyle,
                        color: isActive ? accent : capStyle.color,
                      }}
                    >
                      {w.text}
                    </span>
                    {i < active.group.words.length - 1 ? ' ' : null}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Text overlays (titles, kickers, labels) */}
        {activeTexts.map((t) => {
          const pos = TEXT_POSITIONS[t.position] || TEXT_POSITIONS['bottom-center'];
          const styleId = t.style === 'title' || t.style === 'kicker' ? t.style : 'plain';
          const px = previewTextPx(t);
          let alignX = 'center';
          if ([1, 4, 7].includes(pos.an)) alignX = 'left';
          else if ([3, 6, 9].includes(pos.an)) alignX = 'right';
          let alignY = 'middle';
          if ([7, 8, 9].includes(pos.an)) alignY = 'top';
          else if ([1, 2, 3].includes(pos.an)) alignY = 'bottom';
          const tx = alignX === 'left' ? '0%' : alignX === 'right' ? '-100%' : '-50%';
          const ty = alignY === 'top' ? '0%' : alignY === 'bottom' ? '-100%' : '-50%';
          const bgA = clamp(Number(t.bgOpacity) || 0, 0, 1);
          const boxed = bgA > 0.02;
          const text = String(t.text || '');
          return (
            <div
              key={t.id}
              className="text-layer"
              style={{
                left: `${pos.x * 100}%`,
                top: `${pos.y * 100}%`,
                transform: `translate(${tx}, ${ty})`,
                fontSize: `${px}px`,
                fontFamily:
                  styleId === 'plain' ? 'Arial, "Segoe UI", sans-serif' : '"Arial Black", Impact, sans-serif',
                fontWeight: 900,
                fontStyle: 'normal',
                textTransform: styleId === 'plain' ? 'none' : 'uppercase',
                letterSpacing: styleId === 'kicker' ? `${px * 0.08}px` : undefined,
                color: t.color || '#FFFFFF',
                background: boxed ? hexToRgba(t.bg || '#0B0B10', bgA) : 'transparent',
                padding: boxed ? `${px * 0.24}px ${px * 0.34}px` : 0,
                borderRadius: boxed ? Math.max(1, px * 0.08) : 0,
                textShadow: boxed ? 'none' : `${Math.max(1, px * 0.05)}px ${Math.max(1, px * 0.05)}px 0 rgba(0,0,0,.75)`,
                whiteSpace: 'pre-line',
                textAlign: alignX,
                lineHeight: 1.06,
              }}
            >
              {styleId === 'plain' ? text : text.toUpperCase()}
            </div>
          );
        })}

        {/* Project watermark */}
        {wmUrl ? (
          <img
            className="wm-layer"
            src={wmUrl}
            alt=""
            style={{
              left: `${wmCorner.x * 100}%`,
              top: `${wmCorner.y * 100}%`,
              transform: `translate(${wmCorner.an === 7 || wmCorner.an === 1 ? '0%' : '-100%'}, ${
                wmCorner.an === 7 || wmCorner.an === 9 ? '0%' : '-100%'
              })`,
              width: `${clamp(Number(wm.scale) || 0.14, 0.04, 0.5) * 100}%`,
              opacity: clamp(Number(wm.opacity) || 0.85, 0.05, 1),
            }}
          />
        ) : null}

        {videoError ? (
          <div className="stage-error">
            <TriangleAlert size={26} />
            <strong>Preview unavailable</strong>
            <span>The source video could not be loaded in the browser.</span>
          </div>
        ) : null}

        {!playing && !videoError ? (
          <button
            type="button"
            className="big-play"
            aria-label="Play preview"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePlay?.();
            }}
          >
            <Play size={Math.max(16, dims.width * 0.06)} fill="currentColor" strokeWidth={0} />
          </button>
        ) : null}

        <span className="frame-badge mono">
          {aspect.label} · {layout}
        </span>
      </div>
    </div>
  );
});

export default PreviewStage;
