export interface GeoCheckResult {
  distanceMeters: number;
  isWithinRadius: boolean;
  isMocked: boolean;
  mockReason?: string;
}

export function calculateHaversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function detectMockLocation(
  pos: GeolocationPosition,
  prevPos?: GeolocationPosition | null
): { isMocked: boolean; reason?: string } {
  const { latitude, longitude, accuracy, altitude, speed } = pos.coords;

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { isMocked: true, reason: 'Koordinat GPS tidak valid.' };
  }
  if (latitude === 0 && longitude === 0) {
    return { isMocked: true, reason: 'Koordinat 0,0 terindikasi lokasi palsu.' };
  }
  // Heuristic: many Android fake GPS apps inject exact accuracy=0 or exact 1.0 with null/0 altitude & speed
  if (accuracy === 0) {
    return { isMocked: true, reason: 'Akurasi GPS 0 meter terindikasi Mock Location / Fake GPS.' };
  }
  if (accuracy === 1 && altitude === 0 && speed === 0) {
    return { isMocked: true, reason: 'Pola sensor GPS sintetis terdeteksi (Mock Location).' };
  }

  if (prevPos) {
    const dtSec = Math.max(1, (pos.timestamp - prevPos.timestamp) / 1000);
    const jumpDist = calculateHaversineDistance(
      prevPos.coords.latitude,
      prevPos.coords.longitude,
      latitude,
      longitude
    );
    const velocity = jumpDist / dtSec;
    if (dtSec < 10 && jumpDist > 500 && velocity > 150) {
      return {
        isMocked: true,
        reason: `Perpindahan lokasi tidak wajar (${jumpDist}m dalam ${Math.round(dtSec)} detik).`,
      };
    }
  }

  return { isMocked: false };
}
