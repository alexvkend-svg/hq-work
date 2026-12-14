import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { CatAudioEngine } from './catAudio';
import {
  createInitialCat,
  hitTestCatZones,
  releaseCatGrab,
  scanWorkspaceSurfaces,
  startCatGrab,
  stepCatSimulation,
} from './catPhysics';
import { renderCatScene } from './catRenderer';
import { CatRuntime, SurfaceRect } from './catTypes';

const MUTE_STORAGE_KEY = 'obhod_cat_purr_muted';

function readSavedMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export const CatMascotOverlay: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitboxRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLButtonElement | null>(null);

  const catRef = useRef<CatRuntime | null>(null);
  const audioRef = useRef<CatAudioEngine | null>(null);
  const surfacesRef = useRef<SurfaceRect[]>([]);
  const lastSurfaceScanRef = useRef<number>(0);

  const isGrabbingRef = useRef<boolean>(false);
  const grabPointerIdRef = useRef<number | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number; t: number }>({
    x: 0,
    y: 0,
    t: 0,
  });

  const hoverPillRef = useRef<boolean>(false);
  const hoverCatRef = useRef<boolean>(false);
  const hidePillTimerRef = useRef<number | null>(null);

  const [muted, setMuted] = useState<boolean>(() => readSavedMuted());
  const [showSoundPill, setShowSoundPill] = useState<boolean>(false);

  const scheduleHidePill = useCallback(() => {
    if (hidePillTimerRef.current !== null) {
      window.clearTimeout(hidePillTimerRef.current);
    }
    hidePillTimerRef.current = window.setTimeout(() => {
      if (!hoverCatRef.current && !hoverPillRef.current) {
        setShowSoundPill(false);
      }
      hidePillTimerRef.current = null;
    }, 320);
  }, []);

  const revealPill = useCallback(() => {
    if (hidePillTimerRef.current !== null) {
      window.clearTimeout(hidePillTimerRef.current);
      hidePillTimerRef.current = null;
    }
    setShowSoundPill(true);
  }, []);

  const toggleMuted = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      saveMuted(next);
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const initialVw = window.innerWidth;
    const initialVh = window.innerHeight;
    const cat = createInitialCat(initialVw, initialVh);
    catRef.current = cat;

    const audio = new CatAudioEngine(readSavedMuted());
    audioRef.current = audio;

    surfacesRef.current = scanWorkspaceSurfaces();
    lastSurfaceScanRef.current = performance.now();

    let vw = initialVw;
    let vh = initialVh;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const syncCanvasSize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(vw * dpr));
      canvas.height = Math.max(1, Math.round(vh * dpr));
      canvas.style.width = `${vw}px`;
      canvas.style.height = `${vh}px`;
    };
    syncCanvasSize();

    const handleResize = () => {
      syncCanvasSize();
      surfacesRef.current = scanWorkspaceSurfaces();
      lastSurfaceScanRef.current = performance.now();
    };

    const handleWindowPointerMove = (e: PointerEvent) => {
      const c = catRef.current;
      if (!c || isGrabbingRef.current) return;

      const now = performance.now();
      const prev = lastPointerRef.current;
      const dtSec = prev.t > 0 ? Math.max(0.004, (now - prev.t) / 1000) : 0.016;
      const vx = prev.t > 0 ? (e.clientX - prev.x) / dtSec : 0;
      const vy = prev.t > 0 ? (e.clientY - prev.y) / dtSec : 0;

      // Smooth pointer velocity to avoid single-event jitter
      c.mouse.x = e.clientX;
      c.mouse.y = e.clientY;
      c.mouseVel.x = c.mouseVel.x * 0.45 + vx * 0.55;
      c.mouseVel.y = c.mouseVel.y * 0.45 + vy * 0.55;
      c.mouseSpeed = Math.hypot(c.mouseVel.x, c.mouseVel.y);
      c.hoverZone = hitTestCatZones(c, e.clientX, e.clientY);

      lastPointerRef.current = { x: e.clientX, y: e.clientY, t: now };
    };

    const handleWindowBlur = () => {
      const c = catRef.current;
      if (c && isGrabbingRef.current) {
        isGrabbingRef.current = false;
        grabPointerIdRef.current = null;
        releaseCatGrab(c);
      }
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('pointermove', handleWindowPointerMove, {
      passive: true,
    });
    window.addEventListener('blur', handleWindowBlur);

    let rafId = 0;
    let lastTime = performance.now();
    let prevState = cat.state;
    let prevEyeReactTimer = cat.eyeReactTimer;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const c = catRef.current;
      if (c) {
        // Decay pointer speed gently when mouse rests still
        const idleSinceMove = now - lastPointerRef.current.t;
        if (!isGrabbingRef.current && idleSinceMove > 65) {
          const decay = Math.pow(0.04, dt);
          c.mouseVel.x *= decay;
          c.mouseVel.y *= decay;
          c.mouseSpeed = Math.hypot(c.mouseVel.x, c.mouseVel.y);
        }

        // Scan workspace card rects every frame while riding/airborne/grabbed, else every ~120ms
        const needsRealtimeScan =
          c.state === 'grabbed' ||
          c.state === 'falling' ||
          c.state === 'jump' ||
          c.perchedNodeId !== null;
        if (needsRealtimeScan || now - lastSurfaceScanRef.current >= 120) {
          surfacesRef.current = scanWorkspaceSurfaces();
          lastSurfaceScanRef.current = now;
        }

        // Step physics & AI
        stepCatSimulation(c, dt, vw, vh, surfacesRef.current);

        // Sync audio cues (purr continuous + one-shot swat / hiss triggers)
        const eng = audioRef.current;
        if (eng) {
          eng.updatePurr(c.purrIntensity);

          const enteredRatSwat =
            c.state === 'rat_swat' && prevState !== 'rat_swat';
          const enteredEyeReact =
            c.state === 'eye_react' &&
            (prevState !== 'eye_react' || c.eyeReactTimer > prevEyeReactTimer + 0.08);

          if (enteredRatSwat) {
            eng.playSwat();
          } else if (enteredEyeReact) {
            if (c.eyeReactKind === 'startled_hiss') {
              eng.playHiss();
            } else if (
              c.eyeReactKind === 'single_slap' ||
              c.eyeReactKind === 'double_bat'
            ) {
              eng.playSwat();
            }
          }
        }
        prevState = c.state;
        prevEyeReactTimer = c.eyeReactTimer;

        // Render full-viewport high-DPI canvas
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vw, vh);
        renderCatScene(ctx, c, now / 1000);

        // Synchronize lightweight transparent DOM hitbox directly (0 React re-renders!)
        const hitEl = hitboxRef.current;
        if (hitEl) {
          const { left, top, width, height } = c.bbox;
          const safeW = Math.max(24, Math.round(width));
          const safeH = Math.max(24, Math.round(height));
          hitEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
          hitEl.style.width = `${safeW}px`;
          hitEl.style.height = `${safeH}px`;

          if (isGrabbingRef.current || c.state === 'grabbed') {
            hitEl.style.cursor = 'grabbing';
          } else if (
            c.hoverZone === 'scruff' ||
            c.hoverZone === 'tail' ||
            c.hoverZone === 'butt' ||
            c.hoverZone === 'torso'
          ) {
            hitEl.style.cursor = 'grab';
          } else if (c.hoverZone === 'pet' || c.hoverZone === 'eyes') {
            hitEl.style.cursor = 'pointer';
          } else {
            hitEl.style.cursor = 'grab';
          }
        }

        // Position hover sound toggle pill neatly near cat's top-right corner
        const pillEl = pillRef.current;
        if (pillEl) {
          const px = Math.min(
            vw - 34,
            Math.max(8, Math.round(c.bbox.left + c.bbox.width - 6))
          );
          const py = Math.max(8, Math.round(c.bbox.top - 10));
          pillEl.style.transform = `translate3d(${px}px, ${py}px, 0)`;
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('blur', handleWindowBlur);
      if (hidePillTimerRef.current !== null) {
        window.clearTimeout(hidePillTimerRef.current);
      }
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  const handleHitboxPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const cat = catRef.current;
      if (!cat) return;

      e.stopPropagation();
      e.preventDefault();

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }

      const now = performance.now();
      lastPointerRef.current = { x: e.clientX, y: e.clientY, t: now };
      cat.mouse.x = e.clientX;
      cat.mouse.y = e.clientY;
      cat.mouseVel.x = 0;
      cat.mouseVel.y = 0;
      cat.mouseSpeed = 0;

      const zone = startCatGrab(cat, e.clientX, e.clientY);
      if (zone !== 'none') {
        isGrabbingRef.current = true;
        grabPointerIdRef.current = e.pointerId;
        cat.grabPoint.x = e.clientX;
        cat.grabPoint.y = e.clientY;
      }
    },
    []
  );

  const handleHitboxPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isGrabbingRef.current) return;
      const cat = catRef.current;
      if (!cat) return;

      e.stopPropagation();

      const now = performance.now();
      const prev = lastPointerRef.current;
      const dtSec = prev.t > 0 ? Math.max(0.004, (now - prev.t) / 1000) : 0.016;
      const vx = prev.t > 0 ? (e.clientX - prev.x) / dtSec : 0;
      const vy = prev.t > 0 ? (e.clientY - prev.y) / dtSec : 0;

      cat.mouse.x = e.clientX;
      cat.mouse.y = e.clientY;
      cat.grabPoint.x = e.clientX;
      cat.grabPoint.y = e.clientY;
      cat.mouseVel.x = cat.mouseVel.x * 0.4 + vx * 0.6;
      cat.mouseVel.y = cat.mouseVel.y * 0.4 + vy * 0.6;
      cat.mouseSpeed = Math.hypot(cat.mouseVel.x, cat.mouseVel.y);

      lastPointerRef.current = { x: e.clientX, y: e.clientY, t: now };
    },
    []
  );

  const finishGrab = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!isGrabbingRef.current) return;
    const cat = catRef.current;

    e.stopPropagation();
    isGrabbingRef.current = false;

    if (grabPointerIdRef.current !== null) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }
      grabPointerIdRef.current = null;
    }

    if (cat) {
      releaseCatGrab(cat);
    }
  }, []);

  const handleHitboxContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      toggleMuted();
      revealPill();
    },
    [toggleMuted, revealPill]
  );

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 44,
        }}
      />

      {/* Lightweight transparent pointer proxy covering ONLY cat.bbox */}
      <div
        ref={hitboxRef}
        role="presentation"
        aria-label="OBHOD Space Cat Mascot"
        onPointerDown={handleHitboxPointerDown}
        onPointerMove={handleHitboxPointerMove}
        onPointerUp={finishGrab}
        onPointerCancel={finishGrab}
        onContextMenu={handleHitboxContextMenu}
        onPointerEnter={() => {
          hoverCatRef.current = true;
          revealPill();
        }}
        onPointerLeave={() => {
          hoverCatRef.current = false;
          scheduleHidePill();
        }}
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          width: 64,
          height: 52,
          zIndex: 45,
          pointerEvents: 'auto',
          touchAction: 'none',
          background: 'transparent',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      />

      {/* Compact Liquid Glass purr audio toggle pill (visible only on hover) */}
      <button
        ref={pillRef}
        type="button"
        title={muted ? 'Включить мурлыканье кота' : 'Выключить мурлыканье кота'}
        aria-label={muted ? 'Unmute cat purr' : 'Mute cat purr'}
        onPointerDown={(e) => {
          e.stopPropagation();
        }}
        onClick={(e) => {
          e.stopPropagation();
          toggleMuted();
        }}
        onPointerEnter={() => {
          hoverPillRef.current = true;
          revealPill();
        }}
        onPointerLeave={() => {
          hoverPillRef.current = false;
          scheduleHidePill();
        }}
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          zIndex: 46,
          pointerEvents: showSoundPill ? 'auto' : 'none',
          opacity: showSoundPill ? 1 : 0,
          transition: 'opacity 160ms ease',
        }}
        className="flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-[#0e0f14]/85 text-zinc-300 shadow-lg backdrop-blur-md hover:border-white/25 hover:text-[#d6e883]"
      >
        {muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
      </button>
    </>
  );
};
