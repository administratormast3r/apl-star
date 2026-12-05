import L from 'leaflet';
import React, { useEffect, useRef } from 'react';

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

  useEffect(() => {
    if (!containerRef.current) return;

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
      radius: radiusMeters,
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
      .bindPopup(`Titik Pusat Sekolah (Radius ${radiusMeters}m)`)
      .addTo(map);

    // Student Live Marker
    if (typeof studentLat === 'number' && typeof studentLng === 'number') {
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

    setTimeout(() => {
      map.invalidateSize();
    }, 150);
  }, [schoolLat, schoolLng, radiusMeters, studentLat, studentLng, interactiveSelect, onSelectSchoolCoords]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 ${heightClass}`}
    />
  );
};
