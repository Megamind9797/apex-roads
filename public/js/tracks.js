// Route definitions. Five routes run on real land (see roads.js and land.js); the others are drawn as r(angle) with harmonics.
import { ROADS } from './roads.js';
const DAY = { zenith: '#2463b4', horizon: '#b4d0e6', sunColor: '#ffedcf', sunI: 5.6, el: 46, haze: '#9cc0e4', sunHaze: '#3a3020', dens: .00027, clouds: .42, exposure: .86, env: .95 };
const GOLD = { zenith: '#3f7dbd', horizon: '#dcd3c0', sunColor: '#ffd09a', sunI: 7.0, el: 17, haze: '#b0b4c2', sunHaze: '#7a4c28', dens: .00032, clouds: .40, exposure: .96, env: 1.95, warm: 1 };
const NIGHT = { zenith: '#040915', horizon: '#131d31', sunColor: '#8fa9dc', sunI: .95, el: 38, haze: '#0c1422', sunHaze: '#0a1020', dens: .0007, clouds: .3, stars: 1, exposure: 1.35, night: 1 };
export const TOD = { golden: ['Golden hour', GOLD], day: ['Midday', DAY], night: ['Night', NIGHT] };

export const TRACKS = [
  { id: 'california', name: 'Pacific Coast Highway', place: 'California', blurb: 'The real Big Sur coast: cliffs, canyons and open sea', seed: 11, dir: 1,
    R: 590, h: [[2, .17, .5], [3, .11, 1.9], [5, .05, .7], [9, .022, 2.2]], y: [30, [[2, 10, .4], [5, 4.5, 1.2], [8, 2, .3]]], side: 'right', halfW: 5.3, lim: [9.2, 7.6], az: 252, sea: 0,
    lines: 'us', grass: ['#75733a', '#a8924e'], dirt: '#8f7c5e', rock: ['#8d8172', '#67594c'], rockAt: [.24, .42], tuft: ['#b39a57', '#9c8746', '#c4ad69', '#7f7a41'], trees: [['pine', 1100], ['oak', 3000], ['bush', 2600]], traffic: ['sedan', 'suv', 'hatch', 'truck'], poles: 1,
    signs: [['green', 'Monterey  24', 'Big Sur  51'], ['green', 'Vista Point', '1/2 MILE'], ['route', '1'], ['green', 'North Cove', 'Los Pinos'], ['ad', 'SUNSET DINER', 'Next exit  -  open late'], ['ad', 'SURF & SALT', 'Boards. Coffee. Pacific.']] },
  { id: 'newyork', name: 'Manhattan Avenues', place: 'New York', blurb: 'Skyscraper canyons, yellow cabs and tight corners', seed: 5, city: 1, side: 'right', halfW: 8, lim: [8.1, 8.1], az: 205, y: [0, []], lines: 'city', traffic: ['cab', 'sedan', 'suv', 'cab', 'truck'],
    grid: [[-4, -4], [3, -4], [3, -1], [5, -1], [5, 4], [0, 4], [0, 1], [-2, 1], [-2, 5], [-4, 5]], signs: [] },
  { id: 'uk', name: 'Lakeland Round', place: 'United Kingdom', blurb: 'Dry-stone walls around Buttermere in the Lake District', seed: 23, R: 560, h: [[2, .15, 2.1], [3, .12, .4], [4, .06, 1.3], [7, .035, .2], [11, .014, 1]], y: [34, [[1, 10, 1], [3, 9, .2], [7, 3.5, 1.4]]], side: 'left', halfW: 4, lim: [5.7, 5.7], az: 238, sea: 6,
    lines: 'uk', grass: ['#4a6029', '#75803f'], dirt: '#6a5a3e', rock: ['#77766f', '#4f4f4b'], rockAt: [.40, .62], tuft: ['#6c8a36', '#88984a', '#56752c', '#a39a55'], trees: [['oak', 1300], ['pine', 500], ['bush', 1500]], traffic: ['hatch', 'sedan', 'suv', 'hatch', 'truck'], barrier: 'wall', clouds: .6,
    signs: [['uk', 'Buttermere  2', 'Cockermouth  11'], ['uk', 'Honister Pass', 'B5289'], ['uk', 'Passing Place', ''], ['uk', 'Gatesgarth  1', 'Keswick  9']] },
  { id: 'arizona', name: 'Monument Valley', place: 'USA', blurb: 'Flat out around a real red-rock butte', seed: 31, R: 730, h: [[2, .26, .2], [3, .07, 1.1], [5, .03, 2]], y: [12, [[2, 4, 1], [5, 2.2, .5]]], side: 'right', halfW: 5.2, lim: [12, 12], az: 255,
    lines: 'us', grass: ['#b06a3c', '#c98a55'], dirt: '#b87446', rock: ['#b5562c', '#8a3c20'], rockAt: [.22, .42], strata: 1, tuft: ['#a99a58', '#8c8a4a', '#bda766'], trees: [['bush', 5200], ['rocks', 1100]], traffic: ['suv', 'truck', 'sedan', 'truck'], poles: 1, barrier: 'fence',
    signs: [['green', 'Mexican Hat  21', 'Kayenta  24'], ['route', '163'], ['ad', 'RED MESA MOTEL', 'Pool  -  Colour TV  -  Vacancy'], ['ad', 'LAST GAS', '62 MILES'], ['green', 'Monument Valley', 'TRIBAL PARK']] },
  { id: 'kutch', name: 'Road to Heaven, Kutch', place: 'Gujarat, India', blurb: 'White salt desert of the Rann, trucks and temples', seed: 47, R: 760, h: [[2, .24, 1], [3, .05, .3], [4, .035, 1.8]], y: [3.2, [[3, .6, 1]]], side: 'left', halfW: 4.8, lim: [7.4, 7.4], az: 250, sea: .55, flat: 1,
    lines: 'in', grass: ['#e9e2d2', '#d8cdb6'], dirt: '#b9a27c', rock: ['#a08a68', '#7c6a50'], rockAt: [.5, .7], salt: 1, tuft: ['#8d8a4c', '#a59a5c', '#6f7a3e'], trees: [['acacia', 420], ['bush', 900]], traffic: ['india', 'rick', 'hatch', 'india', 'suv'], barrier: 'bollard', poles: 1,
    signs: [['in', 'ધોળાવીરા  Dholavira  38', 'ખાવડા  Khavda  22'], ['in', 'કચ્છ રણ', 'White Rann  12'], ['ad', 'KUTCHI DABELI', 'Garam garam  -  2 km'], ['in', 'ભુજ  Bhuj  94', 'NH 754K']] },
  // speed run: two long straights joined by wide bends, on the salt of the Rann. No traffic, with timing for 0-100, 0-200 and so on.
  { id: 'speedrun', like: 'kutch', speed: 1, straight: 4600, R: 420, name: 'Rann Speed Run', place: 'Gujarat, India', blurb: 'A 4.6 km straight across the salt. Foot down.', seed: 71, y: [3.2, []], side: 'left', halfW: 6.6, lim: [10, 10], az: 250, sea: .55, flat: 1,
    lines: 'in', grass: ['#e9e2d2', '#d8cdb6'], dirt: '#b9a27c', rock: ['#a08a68', '#7c6a50'], rockAt: [.5, .7], salt: 1, tuft: ['#8d8a4c', '#a59a5c', '#6f7a3e'], trees: [['acacia', 1300], ['bush', 4200]], traffic: ['india'], barrier: 'bollard', poles: 1, signs: [] },
  { id: 'saputara', name: 'Saputara Ghats', place: 'Gujarat, India', blurb: 'Monsoon green under the real Saputara cliffs', seed: 61, R: 500, h: [[2, .14, .8], [3, .13, 2], [5, .085, .4], [8, .04, 1.2], [13, .012, .5]], y: [78, [[1, 20, .5], [3, 9, 1.6], [6, 3, 0]]], side: 'left', halfW: 4.3, lim: [6.2, 6.2], az: 228,
    lines: 'in', grass: ['#38501f', '#667330'], dirt: '#7d5238', rock: ['#5c4a3e', '#3e342d'], rockAt: [.42, .62], tuft: ['#5d8f2c', '#79a83a', '#49772a'], trees: [['teak', 5200], ['bush', 3400]], traffic: ['rick', 'hatch', 'india', 'suv', 'hatch'], barrier: 'parapet', clouds: .6, poles: 1,
    signs: [['in', 'સાપુતારા  Saputara  9', 'વઘઈ  Waghai  40'], ['in', 'ધીમે હાંકો', 'Drive slow  -  Ghat section'], ['ad', 'CHAI & MAGGI POINT', 'Best view in Gujarat'], ['in', 'સુરત  Surat  164', 'NH 953']] },
  { id: 'dolomiti', name: 'Strada Passo Sella', place: 'Italy', blurb: 'Alpine bends between the real Sella and Sassolungo', seed: 83, R: 540, h: [[2, .15, .9], [4, .10, 2.4], [7, .062, .3], [12, .034, 1.7]], y: [130, [[1, 34, .6], [3, 9, 2.1], [5, 3, .7]]], side: 'right', halfW: 4.1, lim: [5.7, 5.7], az: 205,
    lines: 'eu', grass: ['#4f6a2c', '#8a8d48'], dirt: '#8d8474', rock: ['#b3a798', '#7f7870'], rockAt: [.20, .36], snow: 700, tuft: ['#7c8f40', '#a09a55', '#64803a', '#b3a565'], trees: [['pine', 5200], ['bush', 1500], ['rocks', 1100]], traffic: ['hatch', 'sedan', 'suv', 'hatch'], barrier: 'wall', clouds: .5,
    signs: [['it', 'Passo Sella  3', 'Canazei  12'], ['it', 'Selva Gardena  9', 'Ortisei  20'], ['it', 'Rifugio Alpino', '300 m'], ['it', 'Tornante 12', 'm 2090 s.l.m.']] },
];
for (const t of TRACKS) Object.assign(t, ROADS[t.id]);
export const trackById = id => TRACKS.find(t => t.id === id) || TRACKS[0];
