import { useState } from 'react';
import {
  DEFAULT_ARABIC_WORKER_URL,
  fetchArabicWorker,
  readSwrCache,
  srtToVtt,
  writeSwrCache,
  type ArabicWorkerItem,
} from './utils/kuroCore';

const CACHE_TTL_MS = 1000 * 60 * 10;

export default function App() {
  const [arQuery, setArQuery] = useState('Sword Art Online');
  const [arItems, setArItems] = useState<ArabicWorkerItem[]>([]);
  const [loadingAr, setLoadingAr] = useState(false);
  const [arStatus, setArStatus] = useState('Listo para consultar tu Worker.');

  const [videoUrl, setVideoUrl] = useState('');
  const [subUrl, setSubUrl] = useState<string | null>(null);
  const [subName, setSubName] = useState('');

  const storage = typeof window !== 'undefined' ? window.localStorage : null;

  async function buscarEnArabe(texto = arQuery, forzar = false) {
    const q = texto.trim();
    const cacheKey = `bymonta_ar_${q.toLowerCase() || 'latest'}`;

    if (!forzar) {
      const cached = readSwrCache<ArabicWorkerItem[]>(storage, cacheKey, CACHE_TTL_MS);
      if (cached && cached.length > 0) {
        setArItems(cached);
        setArStatus(`Cargado desde caché (${cached.length} resultados).`);
        return;
      }
    }

    setLoadingAr(true);
    setArStatus('Consultando Worker en árabe...');

    const res = await fetchArabicWorker(DEFAULT_ARABIC_WORKER_URL, {
      query: q,
      timeoutMs: 7000,
    });

    setLoadingAr(false);

    if (res.ok && res.items.length > 0) {
      setArItems(res.items);
      setArStatus(`Encontrados ${res.count} resultados en Árabe.`);
      writeSwrCache(storage, cacheKey, res.items);
    } else {
      setArItems([]);
      setArStatus(
        res.error
          ? `Worker AR sin respuesta ahora (${res.error}).`
          : 'Worker AR devolvió 0 resultados (witanime.site no entregó tarjetas al fetch).'
      );
    }
  }

  function handleSubFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const blob = new Blob([srtToVtt(text)], { type: 'text/vtt;charset=utf-8' });
      if (subUrl) URL.revokeObjectURL(subUrl);
      setSubUrl(URL.createObjectURL(blob));
      setSubName(file.name);
    };
    reader.readAsText(file, 'utf-8');
  }

  const witanimeUrl = `https://witanime.site/search?q=${encodeURIComponent(
    arQuery.trim() || 'sword art online'
  )}`;

  return (
    <div style={{ fontFamily: 'sans-serif', padding: 20, maxWidth: 980, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* APARTADO 1: ESPAÑOL */}
      <section style={{ border: '1px solid #3f3f46', borderRadius: 10, padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Apartado Español (AnimeAV1)</h2>
        <p style={{ marginBottom: 12 }}>
          Aquí mantienes tu flujo principal en español (servidores, descargas y subtítulos ES) sin que lo bloquee la parte árabe.
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="URL directa (.mp4 / .m3u8 / .webm) para reproductor <video>"
            style={{ flex: 1, minWidth: 240, padding: 8 }}
          />
          <label>
            Subtítulo .srt / .vtt:{' '}
            <input type="file" accept=".srt,.vtt" onChange={handleSubFile} />
          </label>
        </div>
        {subName && <p style={{ marginTop: 8, marginBottom: 0 }}>Subtítulo cargado: {subName}</p>}

        <video
          controls
          src={videoUrl || undefined}
          style={{ width: '100%', maxHeight: 400, background: '#000', marginTop: 12, borderRadius: 8 }}
        >
          {subUrl && <track kind="subtitles" src={subUrl} srcLang="ar" label="العربية" default />}
        </video>
      </section>

      {/* APARTADO 2: ÁRABE (JUSTO DEBAJO) */}
      <section style={{ border: '1px solid #3f3f46', borderRadius: 10, padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Apartado Árabe (AR — Witanime Worker)</h2>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            buscarEnArabe(arQuery, true);
          }}
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}
        >
          <input
            type="text"
            value={arQuery}
            onChange={(e) => setArQuery(e.target.value)}
            placeholder="Buscar en árabe (ej. Sword Art Online, SAO II)..."
            style={{ flex: 1, minWidth: 220, padding: 8 }}
          />
          <button type="submit" style={{ padding: '8px 14px' }}>
            Buscar AR
          </button>
          <button type="button" onClick={() => buscarEnArabe('', true)} style={{ padding: '8px 14px' }}>
            Últimos AR
          </button>
          <a
            href={witanimeUrl}
            target="_blank"
            rel="noreferrer"
            style={{ padding: '8px 14px', border: '1px solid #666', borderRadius: 4, textDecoration: 'none' }}
          >
            Abrir en witanime.site
          </a>
        </form>

        <p style={{ margin: '0 0 12px 0' }}>{loadingAr ? 'Cargando...' : arStatus}</p>

        {arItems.length > 0 && (
          <ul
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
              gap: 12,
            }}
          >
            {arItems.map((item, i) => (
              <li key={`${item.url}-${i}`} style={{ border: '1px solid #3f3f46', borderRadius: 8, padding: 10 }}>
                {item.poster && (
                  <img
                    src={item.poster}
                    alt={item.title || 'Anime AR'}
                    style={{ width: '100%', height: 130, objectFit: 'cover', borderRadius: 6, marginBottom: 8 }}
                  />
                )}
                <div style={{ fontWeight: 600, marginBottom: 6 }}>{item.title}</div>
                <a href={item.url} target="_blank" rel="noreferrer">
                  Abrir enlace
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
