import { useEffect, useRef, useState } from "react";
import {
  fetchArabicWorker,
  readSwrCache,
  srtToVtt,
  upsertBoundedCacheMap,
  writeSwrCache,
} from "./utils/kuroCore";

type Mode = "es" | "ar";

type Hit = {
  id: string;
  title: string;
  cover?: string;
  slug?: string;
  url?: string;
};

type WorkerBody = {
  ok?: boolean;
  count?: number;
  items?: Array<Record<string, unknown>>;
};

const AV1 = "https://animeav1.ahmedrangel.com/api";
const TTL_MS = 10 * 60 * 1000;
const AR_TIMEOUT_MS = 7000;

const memory = new Map<string, Hit[]>();

function asHits(items: Array<Record<string, unknown>> | undefined): Hit[] {
  return (items ?? []).map((item, index) => ({
    id: String(item.id ?? item.slug ?? item.url ?? index),
    title: String(item.title ?? item.name ?? "Sin título"),
    cover: typeof item.cover === "string" ? item.cover : typeof item.image === "string" ? item.image : undefined,
    slug: typeof item.slug === "string" ? item.slug : undefined,
    url: typeof item.url === "string" ? item.url : typeof item.link === "string" ? item.link : undefined,
  }));
}

export default function App() {
  const [mode, setMode] = useState<Mode>("es");
  const [query, setQuery] = useState("Sword Art Online");
  const [hits, setHits] = useState<Hit[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [subsOn, setSubsOn] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackUrl = useRef<string | null>(null);
  const searchGen = useRef(0);

  useEffect(() => () => {
    if (trackUrl.current) URL.revokeObjectURL(trackUrl.current);
  }, []);

  async function searchEs(q: string, generation: number) {
    const key = `es:${q}`;
    const cached = readSwrCache<Hit[]>(key);
    if (cached?.data?.length) {
      if (generation === searchGen.current) setHits(cached.data);
      if (cached.fresh) return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), AR_TIMEOUT_MS);
    try {
      const res = await fetch(`${AV1}/search?query=${encodeURIComponent(q)}`, { signal: ctrl.signal });
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      const list = asHits(json?.data?.media);
      if (generation !== searchGen.current) return;
      setHits(list);
      setNotice(list.length ? "" : "Sin resultados en AnimeAV1.");
      if (list.length) {
        writeSwrCache(key, list, TTL_MS);
        upsertBoundedCacheMap(memory, key, list, 40);
      }
    } catch {
      if (generation !== searchGen.current) return;
      if (!cached?.data?.length) {
        setHits([]);
        setNotice("AnimeAV1 no respondió. Puedes cambiar a AR o reintentar.");
      }
    } finally {
      window.clearTimeout(timer);
      if (generation === searchGen.current) setBusy(false);
    }
  }

  async function searchAr(q: string, generation: number) {
    const key = `ar:${q}`;
    const cached = readSwrCache<Hit[]>(key);
    if (cached?.data?.length) {
      if (generation === searchGen.current) setHits(cached.data);
      if (cached.fresh) {
        setNotice("");
        setBusy(false);
        return;
      }
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), AR_TIMEOUT_MS);
    try {
      const body = (await fetchArabicWorker(`/search?q=${encodeURIComponent(q)}`, {
        signal: ctrl.signal,
      })) as WorkerBody;
      const list = asHits(body?.items);
      const empty = !list.length || body?.count === 0;
      if (generation !== searchGen.current) return;
      if (empty) {
        if (!cached?.data?.length) setHits([]);
        setNotice("Sin resultados desde el Worker ahora mismo.");
        return;
      }
      setHits(list);
      setNotice("");
      writeSwrCache(key, list, TTL_MS);
      upsertBoundedCacheMap(memory, key, list, 40);
    } catch {
      if (generation !== searchGen.current) return;
      if (!cached?.data?.length) setHits([]);
      setNotice("Sin resultados desde el Worker ahora mismo.");
    } finally {
      window.clearTimeout(timer);
      if (generation === searchGen.current) setBusy(false);
    }
  }

  function onSearch(event: React.FormEvent) {
    event.preventDefault();
    const q = query.trim();
    if (!q) return;
    const generation = ++searchGen.current;
    setBusy(true);
    setNotice(mode === "ar" ? "Cargando…" : "");
    if (mode === "ar") void searchAr(q, generation);
    else void searchEs(q, generation);
  }

  async function onSubtitle(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    const video = videoRef.current;
    if (!file || !video) return;
    const raw = await file.text();
    const vtt = /\.srt$/i.test(file.name) || !raw.trimStart().startsWith("WEBVTT") ? srtToVtt(raw) : raw;
    if (trackUrl.current) URL.revokeObjectURL(trackUrl.current);
    trackUrl.current = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
    video.querySelectorAll("track[data-ar]").forEach((node) => node.remove());
    const track = document.createElement("track");
    track.dataset.ar = "1";
    track.kind = "subtitles";
    track.label = "العربية";
    track.srclang = "ar";
    track.src = trackUrl.current;
    track.default = subsOn;
    video.append(track);
    track.track.mode = subsOn ? "showing" : "hidden";
  }

  function toggleTrack() {
    const next = !subsOn;
    setSubsOn(next);
    const track = videoRef.current?.querySelector("track[data-ar]") as HTMLTrackElement | null;
    if (track?.track) track.track.mode = next ? "showing" : "hidden";
  }

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 960, margin: "0 auto" }}>
      <header style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <strong>KuroStream</strong>
        <button type="button" aria-pressed={mode === "es"} onClick={() => setMode("es")}>ES · AnimeAV1</button>
        <button type="button" aria-pressed={mode === "ar"} onClick={() => setMode("ar")}>AR · Worker</button>
        <form onSubmit={onSearch} style={{ display: "flex", gap: 8, flex: 1 }}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Sword Art Online, SAO II…"
            aria-label="Buscar"
            style={{ flex: 1 }}
          />
          <button type="submit">Buscar</button>
        </form>
      </header>

      {notice ? <p role="status" style={{ color: "#8a6a22" }}>{busy && mode === "ar" ? "Cargando…" : notice}</p> : null}

      <ul style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 12, padding: 0, listStyle: "none" }}>
        {hits.map((hit) => (
          <li key={hit.id}>
            <button type="button" onClick={() => hit.url && setVideoUrl(hit.url)} style={{ width: "100%" }}>
              {hit.cover ? <img src={hit.cover} alt="" style={{ width: "100%", aspectRatio: "2/3", objectFit: "cover" }} /> : null}
              <span>{hit.title}</span>
            </button>
          </li>
        ))}
      </ul>

      <section>
        <video ref={videoRef} controls src={videoUrl || undefined} style={{ width: "100%", background: "#000" }} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <label>
            Subtítulos AR (.srt / .vtt)
            <input type="file" accept=".srt,.vtt,text/vtt" hidden onChange={onSubtitle} />
          </label>
          <button type="button" onClick={toggleTrack}>{subsOn ? "Ocultar pista ar" : "Mostrar pista ar"}</button>
          <input
            type="url"
            placeholder="URL mp4 / m3u8"
            onKeyDown={(event) => {
              if (event.key === "Enter") setVideoUrl((event.target as HTMLInputElement).value.trim());
            }}
            style={{ flex: 1, minWidth: 200 }}
          />
        </div>
      </section>
    </main>
  );
}
