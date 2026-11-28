import { useEffect, useState } from 'react';
import {
  DEFAULT_ARABIC_WORKER_URL,
  fetchArabicWorker,
  readSwrCache,
  srtToVtt,
  upsertBoundedCacheMap,
  writeSwrCache,
  type ArabicWorkerItem,
} from './utils/kuroCore';

const CACHE_TTL_MS = 1000 * 60 * 10; // 10 minutos

export default function App() {
  const [langMode, setLangMode] = useState<'ES' | 'AR'>('AR');
  const [searchQuery, setSearchQuery] = useState('Sword Art Online');
  const [arItems, setArItems] = useState<ArabicWorkerItem[]>([]);
  const [loadingAr, setLoadingAr] = useState(false);
  const [arNotice, setArNotice] = useState('');

  // Reproductor y subtítulos en árabe (.srt / .vtt)
  const [videoUrl, setVideoUrl] = useState('');
  const [subUrl, setSubUrl] = useState<string | null>(null);
  const [subName, setSubName] = useState('');

  const storage = typeof window !== 'undefined' ? window.localStorage : null;

  async function loadArabicCatalog(queryText = '', forceRefresh = false) {
    const cleanQ = queryText.trim();
    const cacheKey = `kuro_ar_${cleanQ.toLowerCase() || 'latest'}`;

    if (!forceRefresh) {
      const cached = readSwrCache<ArabicWorkerItem[]>(storage, cacheKey, CACHE_TTL_MS);
      if (cached && cached.length > 0) {
        setArItems(cached);
        setArNotice('Mostrado desde caché rápida.');
        return;
      }
    }

    setLoadingAr(true);
    setArNotice('Consultando fuente Árabe (AR) sin bloquear la interfaz...');

    const result = await fetchArabicWorker(DEFAULT_ARABIC_WORKER_URL, {
      query: cleanQ,
      timeoutMs: 7000,
    });

    setLoadingAr(false);

    if (result.ok && result.items.length > 0) {
      setArItems(result.items);
      setArNotice(`Se encontraron ${result.count} resultados en AR.`);
      writeSwrCache(storage, cacheKey, result.items);
      upsertBoundedCacheMap(storage, 'kuro_ar_history', cacheKey, result.count, 10);
    } else {
      setArItems([]);
      setArNotice(
        result.error
          ? `Fuente AR no disponible ahora (${result.error}). Puedes usar subtítulos .srt/.vtt en árabe o cambiar a ES.`
          : 'La fuente AR devolvió 0 resultados (witanime.site puede cargar este contenido de forma dinámica). Puedes cargar subtítulos en árabe o usar ES.'
      );
    }
  }

  useEffect(() => {
    if (langMode === 'AR') {
      loadArabicCatalog(searchQuery);
    }
  }, [langMode]);

  function handleSubtitleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const vttText = srtToVtt(text);
      const blob = new Blob([vttText], { type: 'text/vtt;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);

      if (subUrl) URL.revokeObjectURL(subUrl);
      setSubUrl(blobUrl);
      setSubName(file.name);
    };
    reader.readAsText(file, 'utf-8');
  }

  return (
    <div style={{ fontFamily: 'sans-serif', padding: 20, maxWidth: 960, margin: '0 auto' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <h1 style={{ margin: 0 }}>KuroStream — ES / AR</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={() => setLangMode('ES')}
            style={{ padding: '8px 14px', fontWeight: langMode === 'ES' ? 700 : 400 }}
          >
            ES (AnimeAV1)
          </button>
          <button
            type="button"
            onClick={() => setLangMode('AR')}
            style={{ padding: '8px 14px', fontWeight: langMode === 'AR' ? 700 : 400 }}
          >
            AR (Worker)
          </button>
        </div>
      </header>

      {langMode === 'AR' ? (
        <section style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar en árabe (ej. Sword Art Online)..."
              style={{ flex: 1, padding: 8 }}
            />
            <button type="button" onClick={() => loadArabicCatalog(searchQuery, true)} style={{ padding: '8px 14px' }}>
              Buscar AR
            </button>
          </div>

          {loadingAr && <p>Cargando...</p>}
          {arNotice && <p>{arNotice}</p>}

          {arItems.length > 0 && (
            <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
              {arItems.map((item, idx) => (
                <li key={`${item.url}-${idx}`} style={{ border: '1px solid #444', borderRadius: 8, padding: 10 }}>
                  {item.poster && (
                    <img
                      src={item.poster}
                      alt={item.title || 'Anime'}
                      style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 6, marginBottom: 8 }}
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
      ) : (
        <section style={{ marginBottom: 24, border: '1px solid #444', borderRadius: 8, padding: 14 }}>
          <h2 style={{ marginTop: 0 }}>Modo ES (AnimeAV1)</h2>
          <p>
            Aquí mantienes tu flujo principal de AnimeAV1 en español sin que el modo Árabe interfiera ni bloquee la navegación.
          </p>
        </section>
      )}

      <section style={{ border: '1px solid #444', borderRadius: 8, padding: 14 }}>
        <h2 style={{ marginTop: 0 }}>Reproductor y subtítulos en árabe (.srt / .vtt)</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 12 }}>
          <input
            type="text"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="URL directa de vídeo (.mp4 / .m3u8 / .webm) si tienes enlace directo"
            style={{ padding: 8 }}
          />
          <label>
            Subtítulo en árabe (.srt o .vtt):{' '}
            <input type="file" accept=".srt,.vtt" onChange={handleSubtitleFile} />
          </label>
          {subName && <span>Subtítulo cargado: {subName}</span>}
        </div>

        <video controls style={{ width: '100%', maxHeight: 420, background: '#000' }} src={videoUrl || undefined}>
          {subUrl && (
            <track kind="subtitles" src={subUrl} srcLang="ar" label="العربية" default />
          )}
        </video>
      </section>
    </div>
  );
}
