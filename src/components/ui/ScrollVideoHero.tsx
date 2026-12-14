'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import HouseDrawing from './HouseDrawing';
import styles from './ScrollVideoHero.module.css';

type Playback = 'auto' | 'playing' | 'paused' | 'finished';

export default function ScrollVideoHero({
  children,
  poster,
  videoSrc,
}: {
  children: ReactNode;
  poster: ReactNode;
  videoSrc: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playback, setPlayback] = useState<Playback>('auto');
  const [run, setRun] = useState(0);

  useEffect(() => {
    const stage = stageRef.current;
    const video = videoRef.current;
    if (!stage || !video) return;

    const motion = window.matchMedia('(prefers-reduced-motion: no-preference) and (min-height: 600px)');
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    let frame = 0;

    function update() {
      frame = 0;
      if (!stage || !video || !stage.dataset.scrub || !Number.isFinite(video.duration)) return;
      const height = stage.offsetHeight;
      if (!height) return;
      const progress = Math.min(1, Math.max(0, window.scrollY / (height * 0.8)));
      const time = progress * Math.max(0, video.duration - 1 / 24);
      if (!video.seeking && Math.abs(video.currentTime - time) > 1 / 30) video.currentTime = time;
    }

    function scheduleUpdate() {
      if (stage?.dataset.scrub && !frame) frame = window.requestAnimationFrame(update);
    }

    function reset() {
      window.cancelAnimationFrame(frame);
      frame = 0;
      stage?.removeAttribute('data-scrub');
      video?.removeAttribute('data-visible');
    }

    function syncPreference() {
      if (!stage || !video) return;
      reset();
      setPlayback('auto');
      video.pause();
      if (motion.matches && !connection?.saveData && video.canPlayType('video/mp4')) {
        stage.dataset.scrub = 'true';
        video.src = videoSrc;
        scheduleUpdate();
      } else {
        video.removeAttribute('src');
        video.load();
      }
    }

    function showFrame() {
      if (video && (stage?.dataset.scrub || !video.paused)) video.dataset.visible = 'true';
      scheduleUpdate();
    }

    video.addEventListener('loadedmetadata', scheduleUpdate);
    video.addEventListener('loadeddata', showFrame);
    video.addEventListener('playing', showFrame);
    video.addEventListener('seeked', showFrame);
    video.addEventListener('error', reset);
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    motion.addEventListener('change', syncPreference);
    syncPreference();

    return () => {
      reset();
      motion.removeEventListener('change', syncPreference);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      video.removeEventListener('loadedmetadata', scheduleUpdate);
      video.removeEventListener('loadeddata', showFrame);
      video.removeEventListener('playing', showFrame);
      video.removeEventListener('seeked', showFrame);
      video.removeEventListener('error', reset);
      video.removeAttribute('src');
      video.load();
    };
  }, [videoSrc]);

  function togglePlayback() {
    const stage = stageRef.current;
    const video = videoRef.current;
    if (!stage || !video) return;
    // Stop queued scroll seeks before taking manual control, including on resume.
    stage.removeAttribute('data-scrub');
    if (playback === 'playing') {
      video.pause();
      setPlayback('paused');
      return;
    }

    if (playback !== 'paused') setRun(previous => previous + 1);
    setPlayback('playing');
    // The line drawing still plays over the poster if the browser cannot decode MP4.
    if (!video.canPlayType('video/mp4')) return;
    if (!video.getAttribute('src') || video.error) video.src = videoSrc;
    if (playback !== 'paused') video.currentTime = 0;
    void video.play().catch(() => {
      if (video.paused && !stage.dataset.scrub) video.removeAttribute('data-visible');
    });
  }

  const playing = playback === 'playing';
  const label = playing ? 'พักภาพเคลื่อนไหว' : playback === 'paused' ? 'เล่นต่อ' : playback === 'finished' ? 'เล่นอีกครั้ง' : 'เล่นภาพเคลื่อนไหว';
  const Icon = playing ? Pause : playback === 'finished' ? RotateCcw : Play;

  return (
    <div ref={stageRef} className={styles.stage} data-playback={playback}>
      <div aria-hidden="true" className={styles.media}>
        {poster}
        <video ref={videoRef} className={styles.video} muted playsInline preload="metadata" tabIndex={-1} />
        <div
          key={run}
          className={styles.blueprint}
          onAnimationEnd={event => {
            if (event.target === event.currentTarget && playing) {
              videoRef.current?.pause();
              setPlayback('finished');
            }
          }}
        >
          <HouseDrawing />
        </div>
      </div>
      {children}
      <button type="button" className={styles.play} onClick={togglePlayback} aria-label={label} title={label}>
        <Icon size={17} aria-hidden="true" fill={playback === 'finished' ? 'none' : 'currentColor'} />
        <span>{label}</span>
      </button>
    </div>
  );
}
