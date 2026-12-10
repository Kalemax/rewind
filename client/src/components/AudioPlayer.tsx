import { useEffect, useRef, useState } from "react";

/** Plays the 30-second Deezer preview for the current song. Restarts whenever playId changes. */
export function AudioPlayer({ playId, url, onBroken }: { playId: number; url: string; onBroken?: () => void }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [progress, setProgress] = useState(0);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem("rewind:volume") ?? 0.8));

  useEffect(() => {
    const a = new Audio(url);
    a.volume = volume;
    audio.current = a;
    setProgress(0);
    setBlocked(false);
    const onTime = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
    const onPlay = () => {
      setPlaying(true);
      setBlocked(false);
    };
    const onPause = () => setPlaying(false);
    const onError = () => onBroken?.();
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("ended", onPause);
    a.addEventListener("error", onError);
    let cancelled = false;
    a.play().catch((err: DOMException) => {
      // Autoplay can be blocked until the user interacts with the page.
      if (!cancelled && err?.name === "NotAllowedError") {
        setBlocked(true);
        setPlaying(false);
      }
    });
    return () => {
      cancelled = true;
      a.pause();
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("ended", onPause);
      a.removeEventListener("error", onError);
      a.src = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playId, url]);

  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
    localStorage.setItem("rewind:volume", String(volume));
  }, [volume]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    setBlocked(false);
    if (a.paused) {
      if (a.ended) a.currentTime = 0;
      void a.play();
    } else a.pause();
  };

  const replay = () => {
    const a = audio.current;
    if (!a) return;
    setBlocked(false);
    a.currentTime = 0;
    void a.play();
  };

  const R = 64;
  const C = 2 * Math.PI * R;

  return (
    <div className="player">
      <button className={`vinyl ${playing ? "spinning" : ""}`} onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
        <svg className="ring" viewBox="0 0 140 140" aria-hidden>
          <circle cx="70" cy="70" r={R} className="ring-bg" />
          <circle cx="70" cy="70" r={R} className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - progress)} />
        </svg>
        <div className="disc">
          <div className="grooves" />
          <div className="label-center">{playing ? <PauseIcon /> : <PlayIcon />}</div>
        </div>
      </button>
      <div className="player-controls">
        {blocked && <button className="btn primary small" onClick={toggle}>Tap to listen</button>}
        <button className="btn ghost small" onClick={replay} title="Replay from the start">↺ Replay</button>
        <label className="volume" title="Volume">
          <span aria-hidden>🔊</span>
          <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} aria-label="Volume" />
        </label>
      </div>
    </div>
  );
}

export function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="icon">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="icon">
      <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
    </svg>
  );
}
