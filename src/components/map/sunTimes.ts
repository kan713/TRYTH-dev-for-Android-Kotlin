export interface SunTimes {
  sunrise: Date;
  sunset: Date;
}

const rad = Math.PI / 180;

export function sunTimes(date: Date, lat: number, lng: number): SunTimes | null {
  if (!Number.isFinite(date.getTime()) || !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
    return null;
  }

  // Use UTC for calendar arithmetic so daylight saving cannot shift the day index.
  const year = date.getFullYear();
  const midnight = Date.UTC(year, date.getMonth(), date.getDate());
  const start = Date.UTC(year, 0, 1);
  const gamma = 2 * Math.PI * (midnight - start) / (Date.UTC(year + 1, 0, 1) - start);
  const equation = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma)
    - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma)
    - 0.040849 * Math.sin(2 * gamma));
  const declination = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
  const cosine = (Math.cos(90.833 * rad) - Math.sin(lat * rad) * Math.sin(declination))
    / (Math.cos(lat * rad) * Math.cos(declination));
  if (!Number.isFinite(cosine) || Math.abs(cosine) > 1) return null;

  const noon = 720 - 4 * lng - equation;
  const halfDay = 4 * Math.acos(cosine) / rad;
  return {
    sunrise: new Date(midnight + (noon - halfDay) * 60_000),
    sunset: new Date(midnight + (noon + halfDay) * 60_000),
  };
}
