/** Places a member can pick as their area when location is off or they want to look elsewhere. Pure data, no network.
 *  Every state and DC has at least its largest city; this is a picker, not a limit on where people can be (GPS works anywhere). */
export type Place = { name: string; state: string; latitude: number; longitude: number };

const P = (name: string, state: string, latitude: number, longitude: number): Place => ({ name, state, latitude, longitude });

export const US_PLACES: Place[] = [
  P('Birmingham', 'AL', 33.52, -86.8), P('Huntsville', 'AL', 34.73, -86.59), P('Anchorage', 'AK', 61.22, -149.9), P('Fairbanks', 'AK', 64.84, -147.72),
  P('Phoenix', 'AZ', 33.45, -112.07), P('Tucson', 'AZ', 32.22, -110.97), P('Little Rock', 'AR', 34.75, -92.29), P('Fayetteville', 'AR', 36.06, -94.16),
  P('Los Angeles', 'CA', 34.05, -118.24), P('San Francisco', 'CA', 37.77, -122.42), P('San Diego', 'CA', 32.72, -117.16), P('Sacramento', 'CA', 38.58, -121.49), P('San Jose', 'CA', 37.34, -121.89),
  P('Denver', 'CO', 39.74, -104.99), P('Boulder', 'CO', 40.01, -105.27), P('Hartford', 'CT', 41.76, -72.69), P('New Haven', 'CT', 41.31, -72.92),
  P('Wilmington', 'DE', 39.74, -75.55), P('Washington', 'DC', 38.91, -77.04),
  P('Miami', 'FL', 25.76, -80.19), P('Orlando', 'FL', 28.54, -81.38), P('Tampa', 'FL', 27.95, -82.46), P('Jacksonville', 'FL', 30.33, -81.66), P('Tallahassee', 'FL', 30.44, -84.28),
  P('Atlanta', 'GA', 33.75, -84.39), P('Savannah', 'GA', 32.08, -81.09), P('Honolulu', 'HI', 21.31, -157.86), P('Hilo', 'HI', 19.71, -155.09),
  P('Boise', 'ID', 43.62, -116.2), P('Chicago', 'IL', 41.88, -87.63), P('Champaign', 'IL', 40.12, -88.24),
  P('Indianapolis', 'IN', 39.77, -86.16), P('West Lafayette', 'IN', 40.43, -86.91), P('Des Moines', 'IA', 41.59, -93.62), P('Iowa City', 'IA', 41.66, -91.53),
  P('Wichita', 'KS', 37.69, -97.34), P('Kansas City', 'KS', 39.11, -94.63), P('Louisville', 'KY', 38.25, -85.76), P('Lexington', 'KY', 38.04, -84.5),
  P('New Orleans', 'LA', 29.95, -90.07), P('Baton Rouge', 'LA', 30.45, -91.15), P('Portland', 'ME', 43.66, -70.26),
  P('Baltimore', 'MD', 39.29, -76.61), P('Boston', 'MA', 42.36, -71.06), P('Cambridge', 'MA', 42.37, -71.11),
  P('Detroit', 'MI', 42.33, -83.05), P('Ann Arbor', 'MI', 42.28, -83.74), P('Minneapolis', 'MN', 44.98, -93.27),
  P('Jackson', 'MS', 32.3, -90.18), P('St. Louis', 'MO', 38.63, -90.2), P('Kansas City', 'MO', 39.1, -94.58),
  P('Billings', 'MT', 45.78, -108.5), P('Missoula', 'MT', 46.87, -113.99), P('Omaha', 'NE', 41.26, -95.93), P('Lincoln', 'NE', 40.81, -96.7),
  P('Las Vegas', 'NV', 36.17, -115.14), P('Reno', 'NV', 39.53, -119.81), P('Manchester', 'NH', 42.99, -71.46),
  P('Newark', 'NJ', 40.74, -74.17), P('Princeton', 'NJ', 40.36, -74.67), P('Albuquerque', 'NM', 35.08, -106.65),
  P('New York', 'NY', 40.71, -74.01), P('Buffalo', 'NY', 42.89, -78.88), P('Rochester', 'NY', 43.16, -77.61),
  P('Charlotte', 'NC', 35.23, -80.84), P('Raleigh', 'NC', 35.78, -78.64), P('Durham', 'NC', 35.99, -78.9), P('Asheville', 'NC', 35.6, -82.55),
  P('Fargo', 'ND', 46.88, -96.79), P('Columbus', 'OH', 39.96, -83.0), P('Cleveland', 'OH', 41.5, -81.69), P('Cincinnati', 'OH', 39.1, -84.51),
  P('Oklahoma City', 'OK', 35.47, -97.52), P('Tulsa', 'OK', 36.15, -95.99), P('Portland', 'OR', 45.52, -122.68), P('Eugene', 'OR', 44.05, -123.09),
  P('Philadelphia', 'PA', 39.95, -75.17), P('Pittsburgh', 'PA', 40.44, -79.99), P('Providence', 'RI', 41.82, -71.41),
  P('Charleston', 'SC', 32.78, -79.93), P('Columbia', 'SC', 34.0, -81.03), P('Sioux Falls', 'SD', 43.54, -96.73),
  P('Nashville', 'TN', 36.16, -86.78), P('Memphis', 'TN', 35.15, -90.05), P('Knoxville', 'TN', 35.96, -83.92),
  P('Houston', 'TX', 29.76, -95.37), P('Dallas', 'TX', 32.78, -96.8), P('Austin', 'TX', 30.27, -97.74), P('San Antonio', 'TX', 29.42, -98.49), P('El Paso', 'TX', 31.76, -106.49),
  P('Salt Lake City', 'UT', 40.76, -111.89), P('Provo', 'UT', 40.23, -111.66), P('Burlington', 'VT', 44.48, -73.21),
  P('Richmond', 'VA', 37.54, -77.44), P('Arlington', 'VA', 38.88, -77.1), P('Seattle', 'WA', 47.61, -122.33), P('Spokane', 'WA', 47.66, -117.43),
  P('Charleston', 'WV', 38.35, -81.63), P('Morgantown', 'WV', 39.63, -79.96), P('Milwaukee', 'WI', 43.04, -87.91), P('Madison', 'WI', 43.07, -89.4),
  P('Cheyenne', 'WY', 41.14, -104.82), P('Laramie', 'WY', 41.31, -105.59),
];

/** Geographic middle of the lower 48, used only to frame an empty map, never as someone's location. */
export const US_FRAME = { latitude: 39.5, longitude: -98.35, delta: 45 };

export const placeLabel = (p: Place) => `${p.name}, ${p.state}`;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
/** Case-insensitive match on city, "City, ST" or state code; best matches first. */
export function searchPlaces(q: string, limit = 8): Place[] {
  const n = norm(q);
  if (!n) return [];
  const score = (p: Place) => {
    const city = norm(p.name), full = norm(placeLabel(p));
    return city === n || full === n ? 0 : city.startsWith(n) || full.startsWith(n) ? 1 : p.state.toLowerCase() === n ? 2 : city.includes(n) ? 3 : 9;
  };
  return US_PLACES.map((p) => [p, score(p)] as const).filter(([, s]) => s < 9).sort((a, b) => a[1] - b[1] || a[0].name.localeCompare(b[0].name)).slice(0, limit).map(([p]) => p);
}

export const US_STATES = [...new Set(US_PLACES.map((p) => p.state))].sort();
