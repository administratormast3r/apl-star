import L from 'leaflet';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

interface SchoolGeofenceMapProps {
  schoolLat: number;
  schoolLng: number;
  radiusMeters: number;
  studentLat?: number | null;
  studentLng?: number | null;
  interactiveSelect?: boolean;
  onSelectSchoolCoords?: (lat: number, lng: number) => void;
  heightClass?: string;
}

export const SchoolGeofenceMap: React.FC<SchoolGeofenceMapProps> = ({
  schoolLat,
  schoolLng,
  radiusMeters,
  studentLat,
  studentLng,
  interactiveSelect = false,
  onSelectSchoolCoords,
  heightClass = 'h-64',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState('');

  const handleSearchLocation = async () => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchError('Ketik minimal 2 huruf nama lokasi, sekolah, atau jalan.');
      return;
    }
    setSearchBusy(true);
    setSearchError('');
    try {
      const fetchGeo = async (withCountry: boolean) => {
        const params = new URLSearchParams({
          format: 'json',
          addressdetails: '1',
          limit: '6',
          q,
        });
        if (withCountry) params.set('countrycodes', 'id');
        const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('Gagal mencari lokasi di peta.');
        return (await res.json()) as NominatimResult[];
      };
      let results = await fetchGeo(true);
      if (results.length === 0) {
        results = await fetchGeo(false);
      }
      setSearchResults(results);
      if (results.length === 0) {
        setSearchError('Lokasi tidak ditemukan. Coba gunakan nama jalan, kecamatan, atau kota.');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Gagal menghubungi layanan pencarian peta.');
      setSearchResults([]);
    } finally {
      setSearchBusy(false);
    }
  };

  const handlePickResult = (item: NominatimResult) => {
    const lat = Number(parseFloat(item.lat).toFixed(6));
    const lng = Number(parseFloat(item.lon).toFixed(6));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (mapRef.current) {
      mapRef.current.setView([lat, lng], 17);
    }
    onSelectSchoolCoords?.(lat, lng);
    setSearchResults([]);
    setSearchError('');
  };

  useEffect(() => {
    if (!containerRef.current) return;
    if (!Number.isFinite(schoolLat) || !Number.isFinite(schoolLng)) return;
    const safeRadius = Number.isFinite(radiusMeters) && radiusMeters > 0 ? radiusMeters : 50;

    if (!mapRef.current) {
      mapRef.current = L.map(containerRef.current, {
        center: [schoolLat, schoolLng],
        zoom: 17,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(mapRef.current);
    }

    const map = mapRef.current;

    // Clear dynamic layers
    map.eachLayer((layer) => {
      if (layer instanceof L.Circle || layer instanceof L.CircleMarker || layer instanceof L.Marker) {
        map.removeLayer(layer);
      }
    });

    // School Geofence Circle
    L.circle([schoolLat, schoolLng], {
      radius: safeRadius,
      color: '#1E3A8A',
      fillColor: '#1E3A8A',
      fillOpacity: 0.14,
      weight: 2,
    }).addTo(map);

    // School Center Marker
    L.circleMarker([schoolLat, schoolLng], {
      radius: 8,
      color: '#11295B',
      fillColor: '#D4AF37',
      fillOpacity: 1,
      weight: 2,
    })
      .bindPopup(`Titik Pusat Sekolah (Radius ${safeRadius}m)`)
      .addTo(map);

    // Student Live Marker
    if (typeof studentLat === 'number' && Number.isFinite(studentLat) && typeof studentLng === 'number' && Number.isFinite(studentLng)) {
      L.circleMarker([studentLat, studentLng], {
        radius: 8,
        color: '#ffffff',
        fillColor: '#059669',
        fillOpacity: 1,
        weight: 2.5,
      })
        .bindPopup('Lokasi Anda Saat Ini')
        .addTo(map);

      const bounds = L.latLngBounds([
        [schoolLat, schoolLng],
        [studentLat, studentLng],
      ]);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 18 });
    } else {
      map.setView([schoolLat, schoolLng], 17);
    }

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (interactiveSelect && onSelectSchoolCoords) {
        onSelectSchoolCoords(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6))
        );
      }
    };

    map.off('click');
    if (interactiveSelect) {
      map.on('click', handleClick);
    }

    const resizeTimer = window.setTimeout(() => {
      if (mapRef.current !== map || !containerRef.current?.isConnected) return;
      if (!map.getPane('mapPane')) return;
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(resizeTimer);
    };
  }, [schoolLat, schoolLng, radiusMeters, studentLat, studentLng, interactiveSelect, onSelectSchoolCoords]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.off();
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return (
    <div className="space-y-2">
      {interactiveSelect && (
        <div className="relative">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    void handleSearchLocation();
                  }
                }}
                placeholder="Cari nama lokasi / sekolah / jalan (mis. SMA Tarakanita Citra Raya)..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-8 text-xs text-slate-900 dark:text-white focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
              />
              {(searchQuery || searchResults.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                    setSearchError('');
                  }}
                  aria-label="Bersihkan pencarian lokasi"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={searchBusy}
              onClick={() => void handleSearchLocation()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
            >
              {searchBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              <span>{searchBusy ? 'Mencari...' : 'Cari Lokasi'}</span>
            </button>
          </div>

          {searchError && (
            <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">{searchError}</p>
          )}

          {searchResults.length > 0 && (
            <div className="mt-1.5 max-h-52 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
              {searchResults.map((item) => (
                <button
                  key={item.place_id}
                  type="button"
                  onClick={() => handlePickResult(item)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800 transition"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-[#1E3A8A] dark:text-[#D4AF37] mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 dark:text-slate-100 line-clamp-2">
                      {item.display_name}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      Lat: {Number(item.lat).toFixed(6)}, Lng: {Number(item.lon).toFixed(6)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        ref={containerRef}
        className={`w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 ${heightClass}`}
      />
    </div>
  );
};
