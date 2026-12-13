import React, { useState } from 'react';
import { Loader2, Music, Search, Upload } from 'lucide-react';
import { api, SearchTrackItem, TrackLoadedResponse } from '../api';

interface TrackLoaderProps {
  onTrackLoaded: (track: TrackLoadedResponse) => void;
}

export const TrackLoader: React.FC<TrackLoaderProps> = ({ onTrackLoaded }) => {
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState<'ytmusic' | 'soundcloud' | 'url'>('ytmusic');
  const [searching, setSearching] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<SearchTrackItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setError(null);
    setSearching(true);
    try {
      const items = await api.searchTracks(query.trim(), platform);
      setResults(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка поиска');
    } finally {
      setSearching(false);
    }
  };

  const handleSelect = async (item: SearchTrackItem) => {
    setError(null);
    setLoadingId(item.id);
    try {
      const loaded = await api.downloadTrack({
        url: item.webpageUrl,
        title: item.title,
        artist: item.artist,
        thumbnail: item.thumbnail,
      });
      onTrackLoaded(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка скачивания');
    } finally {
      setLoadingId(null);
    }
  };

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const loaded = await api.uploadTrack(file);
      onTrackLoaded(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки файла');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-[#111114]/90 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Music className="w-4 h-4 text-zinc-200" />
          <span>1. Загрузка трека</span>
        </div>

        <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 transition">
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          <span>{uploading ? 'Анализ...' : 'MP3 / WAV'}</span>
          <input
            type="file"
            accept=".mp3,.wav,.m4a,.flac,.ogg,audio/*"
            className="hidden"
            onChange={(e) => handleUpload(e.target.files?.[0] || null)}
          />
        </label>
      </div>

      <form onSubmit={handleSearch} className="flex gap-2">
        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value as 'ytmusic' | 'soundcloud' | 'url')}
          className="rounded-xl bg-[#09090B] border border-white/10 px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
        >
          <option value="ytmusic">YT Music</option>
          <option value="soundcloud">SoundCloud</option>
          <option value="url">URL</option>
        </select>

        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Артист — название трека или ссылка..."
          className="flex-1 rounded-xl bg-[#09090B] border border-white/10 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
        />

        <button
          type="submit"
          disabled={searching}
          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 hover:bg-white disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-slate-950 transition"
        >
          {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          <span>Найти</span>
        </button>
      </form>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {results.length > 0 && (
        <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
          {results.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={loadingId !== null}
              onClick={() => handleSelect(item)}
              className="w-full flex items-center gap-3 rounded-xl bg-slate-950/60 hover:bg-white/10 border border-white/5 p-2 text-left transition"
            >
              {item.thumbnail ? (
                <img src={item.thumbnail} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" />
              ) : (
                <div className="w-10 h-10 rounded-lg bg-slate-800 flex items-center justify-center shrink-0">♪</div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">{item.title}</div>
                <div className="text-[11px] text-slate-400 truncate">{item.artist}</div>
              </div>
              {loadingId === item.id ? (
                <Loader2 className="w-4 h-4 animate-spin text-zinc-200 shrink-0" />
              ) : (
                <span className="text-[11px] text-zinc-200 font-medium shrink-0">Выбрать</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
