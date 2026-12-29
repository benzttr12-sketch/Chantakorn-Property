'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import HouseDrawing from './HouseDrawing';
import styles from './ScrollVideoHero.module.css';

type Controls = {
  setActive: (value: boolean) => void;
  toggle: () => void;
};

export default function ScrollVideoHero({
  poster,
  videoSrc,
  webmSrc,
  active,
}: {
  poster: ReactNode;
  videoSrc: string;
  webmSrc: string;
  active: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controls = useRef<Controls | null>(null);
  const [playing, setPlaying] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [drawing, setDrawing] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
    let intent: 'auto' | 'play' | 'pause' = 'auto';
    let selected = false;
    let visible = typeof IntersectionObserver === 'undefined';
    let attempt = 0;
    video.muted = true;
    setUnsupported(false);

    // The opening shot can be underneath a different pinned scene and still
    // intersect the viewport. Only play when both conditions are satisfied.
    function sync() {
      if (!video) return;
      const canStart = intent === 'play' || (intent === 'auto' && !reduced.matches && !connection?.saveData);
      if (!selected || !visible || document.hidden || !canStart) {
        attempt++;
        video.pause();
        setPlaying(false);
        return;
      }
      if (!video.paused) return;
      const request = ++attempt;
      void video.play().catch(error => {
        if (request !== attempt) return;
        setPlaying(false);
        // A blocked autoplay can be retried from the button. Only offer the
        // illustration if the browser cannot play either video format.
        if (error.name === 'NotSupportedError') {
          video.removeAttribute('data-visible');
          setUnsupported(true);
        }
      });
    }

    function showFrame() {
      if (!video || video.paused) return;
      video.dataset.visible = 'true';
      setPlaying(true);
    }
    function paused() {
      if (video?.paused) setPlaying(false);
    }
    function preferencesChanged() {
      if (intent !== 'pause') intent = 'auto';
      sync();
    }

    controls.current = {
      setActive(value) {
        selected = value;
        sync();
      },
      toggle() {
        intent = video.paused ? 'play' : 'pause';
        sync();
      },
    };

    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer?.observe(video);
    video.addEventListener('playing', showFrame);
    video.addEventListener('pause', paused);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', preferencesChanged);
    connection?.addEventListener?.('change', preferencesChanged);
    return () => {
      attempt++;
      controls.current = null;
      observer?.disconnect();
      video.removeEventListener('playing', showFrame);
      video.removeEventListener('pause', paused);
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', preferencesChanged);
      connection?.removeEventListener?.('change', preferencesChanged);
      video.pause();
    };
  }, [videoSrc, webmSrc]);

  useEffect(() => {
    controls.current?.setActive(active);
    if (!active) setDrawing(false);
  }, [active, videoSrc, webmSrc]);

  const running = unsupported ? drawing : playing;
  const label = unsupported
    ? drawing ? 'หยุดภาพเคลื่อนไหว' : 'เล่นภาพเคลื่อนไหว'
    : playing ? 'พักวิดีโอ' : 'เล่นวิดีโอ';
  const Icon = running ? Pause : Play;

  return (
    <div className={styles.stage}>
      <div aria-hidden="true" className={styles.media}>
        {poster}
        <video ref={videoRef} className={styles.video} muted loop playsInline preload="none" tabIndex={-1}>
          <source src={videoSrc} type="video/mp4" />
          <source src={webmSrc} type="video/webm" />
        </video>
        {unsupported && drawing && (
          <div className={styles.blueprint} onAnimationEnd={event => {
            if (event.target === event.currentTarget) setDrawing(false);
          }}>
            <HouseDrawing />
          </div>
        )}
      </div>
      <button
        type="button"
        className={styles.play}
        onClick={() => unsupported ? setDrawing(!drawing) : controls.current?.toggle()}
        aria-label={label}
        title={label}
      >
        <Icon size={16} aria-hidden="true" fill="currentColor" />
        {!running && <span>{label}</span>}
      </button>
    </div>
  );
}
