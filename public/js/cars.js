// Car catalogue and body builder. Each body is lofted from a few proportions, then lights, glass,
// panel gaps and grilles are drawn to canvas textures and projected onto it.
// Cars with a `model` use a real 3D model from public/cars instead (see real.js); the drawn body is their stand-in if it cannot be loaded.
import { Driver, farMan } from './driver.js';
import { has, realCar } from './real.js';
import { Roof, opens } from './roof.js';
import * as THREE from 'three';
import { mergeCar, tinted, noMirror } from './fast.js';
import { wheelGeo, tyreMat, discMat } from './wheels.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;

// shape: positions along the car are fractions of length, heights are fractions of height.
// cowl = base of windscreen, rf/rp/rr = roof front/peak/rear, deck = base of rear window,
// yn/yc/yd/yt = height of nose/cowl/deck/tail, belt = window line, fend = fender crest above the bonnet, hip = rear haunch
const S911 = { cowl: .295, rf: .43, rp: .49, rr: .60, deck: .85, yn: .555, yc: .695, yd: .735, yt: .665, belt: .675, fend: .06, hip: .055, wa: .31, wc: .755, roofW: .625 };
// A car with a real model. m = measured on that model: nose, foot of the windscreen (z, height), its top, top of the rear window, its foot (z, height), window line, half the roof's width, nose height
const real = (model, m, o) => { const [N, zb, yb, zt, zr, zd, yd, yl, rw, yn] = m, L = o.Len, H = o.H, u = z => (N - z) / L;
  return { ...o, model, fo: N - o.wb / 2, shape: { cowl: u(zb), rf: u(zt), rp: u(zt) + Math.max(.07, (.93 - zb + zt) / L), rr: u(zr), deck: u(zd), yn: yn / H, yc: yb / H, yd: yd / H, yt: (yd - .05) / H, belt: yl / H, fend: .03, hip: .05, wa: u(zb) + .02, wc: .755, roofW: rw * 2 / o.W, four: o.four }, look: { head: 'oval', tail: 'bar', wing: 'none', front: 'gts', rim: 'turbine', rimC: '#8d9298', cal: '#b4121c', exhaust: 'dual', badge: '', ...o.look } }; };
export const CARS = [
  real('c992', [2.32, .93, .87, .22, -.88, -1.52, 1.04, .91, .56, .70], { id: '911gts', brand: 'Porsche', name: '911 Carrera 4S', power: 331, torque: 530, mass: 1565, redline: 7500, top: 304, gears: 8, cyl: 6, sound: 'flat6', turbo: 1, drive: 'awd', grip: 1.38, df: 1.2, front: .40, Len: 4.519, W: 1.852, H: 1.30, wb: 2.568, tyre: .361, shift: .07, v1: 66, colors: ['#8fbfd0', '#d4380d', '#e9eaeb', '#17181a', '#3d6b4f'] }),
  // open cars: the roof folds away while you drive (see roof.js); seat = height and place of the driver's eyes in the model's own interior
  real('c458', [2.43, 1.29, .84, .46, -.42, -.56, 1.00, .88, .58, .52], { id: '458spider', brand: 'Ferrari', name: '458 Spider', roof: 1, hold: [-.06, -.009, .047], seat: [1.02, .045, .8, .05, -.07], pipes: [[-.15, .32], [0, .32], [.15, .32]], power: 425, torque: 540, mass: 1525, redline: 9000, top: 320, gears: 7, cyl: 8, sound: 'v8', drive: 'rwd', grip: 1.42, df: 1.5, front: .42, Len: 4.527, W: 1.937, H: 1.215, wb: 2.647, tyre: .352, shift: .05, v1: 74, idle: 1000, colors: ['#b01018', '#0b0c0f', '#efb400', '#eceded', '#17386e'], look: { suit: '#b01018' } }),
  real('cspy', [2.39, 1.31, .81, .62, -.36, -.52, .985, .78, .60, .45], { id: 'huracanspy', brand: 'Lamborghini', name: 'Huracan EVO Spyder', roof: 1, hold: [0, .010, .057], seat: [.97, -.03, .4], pipes: [[-.41, .49], [.41, .49]], power: 470, torque: 600, mass: 1650, redline: 8500, top: 325, gears: 7, cyl: 10, sound: 'v10', drive: 'awd', grip: 1.44, df: 1.9, front: .43, Len: 4.52, W: 1.933, H: 1.18, wb: 2.62, tyre: .338, shift: .05, v1: 78, idle: 950, colors: ['#10a0b4', '#e0560c', '#6fa824', '#eeeff0', '#101114'], look: { suit: '#e0560c' } }),
  real('ci8r', [2.36, 1.17, .87, .25, -.55, -.64, 1.06, .92, .62, .58], { id: 'i8', brand: 'BMW', name: 'i8 Roadster', roof: 1, hold: [-.05, -.013, .036], seat: [1.07, -.12, .8, .085, -.08], pipes: [], power: 275, torque: 570, mass: 1620, redline: 6500, top: 250, gears: 6, cyl: 3, sound: 'i3', turbo: 1, drive: 'awd', grip: 1.24, df: .6, front: .49, Len: 4.689, W: 1.942, H: 1.289, wb: 2.794, tyre: .358, shift: .09, v1: 58, idle: 900, colors: ['#0c0e12', '#e9eaea', '#a8632c', '#5f6b74', '#1f5b9c'], look: { suit: '#1f5b9c' } }),
  real('c992t', [2.26, .99, .80, .21, -.92, -1.49, 1.02, .87, .59, .62], { id: '911turbos', brand: 'Porsche', name: '911 Turbo S', power: 478, torque: 800, mass: 1640, redline: 7200, top: 330, gears: 8, cyl: 6, sound: 'flat6', turbo: 1, drive: 'awd', grip: 1.40, df: 1.3, front: .40, Len: 4.535, W: 1.90, H: 1.27, wb: 2.444, tyre: .334, shift: .07, v1: 68, bare: 1, colors: ['#8f959b', '#101418', '#b6121b', '#e9e7df', '#1c3a5f'] }),
  real('c991', [2.27, .85, .89, .24, -.99, -1.68, .97, .88, .55, .66], { id: '991c4s', brand: 'Porsche', name: '911 Carrera 4S (991)', power: 294, torque: 440, mass: 1465, redline: 7700, top: 297, gears: 7, cyl: 6, sound: 'flat6', drive: 'awd', grip: 1.32, df: 1, front: .40, Len: 4.491, W: 1.852, H: 1.29, wb: 2.503, tyre: .337, shift: .07, v1: 70, colors: ['#17181a', '#b3121c', '#eceded', '#2b4f86', '#b9a27a'] }),
  real('c718', [2.30, 1.01, .86, .24, -.82, -1.66, .92, .86, .55, .68], { id: '718gt4rs', brand: 'Porsche', name: '718 Cayman GT4', power: 309, torque: 420, mass: 1420, redline: 8100, top: 304, gears: 6, cyl: 6, sound: 'flat6', drive: 'rwd', grip: 1.44, df: 1.8, front: .44, Len: 4.456, W: 1.822, H: 1.29, wb: 2.478, tyre: .343, shift: .13, v1: 80, bare: 1, colors: ['#f2c200', '#2476c9', '#f0f1f1', '#9a9ea3', '#b6121b'] }),
  real('ccgt', [2.37, 1.00, .80, .43, -.46, -.95, .84, .78, .56, .57], { id: 'carreragt', brand: 'Porsche', name: 'Carrera GT', power: 450, torque: 590, mass: 1380, redline: 8400, top: 330, gears: 6, cyl: 10, sound: 'v10', drive: 'rwd', grip: 1.3, df: 1.6, front: .42, Len: 4.613, W: 1.921, H: 1.13, wb: 2.705, tyre: .331, shift: .16, v1: 92, colors: ['#c3c7ca', '#17191b', '#b4121c', '#e3b505', '#4d5257'] }),
  real('c959', [2.06, .60, .91, .13, -.87, -1.43, .96, .85, .54, .54], { id: '959', brand: 'Porsche', name: '959', power: 331, torque: 500, mass: 1450, redline: 7600, top: 315, gears: 6, cyl: 6, sound: 'flat6', turbo: 1.4, drive: 'awd', grip: 1.16, df: .8, front: .40, Len: 4.26, W: 1.84, H: 1.28, wb: 2.275, tyre: .320, shift: .17, v1: 62, colors: ['#b9bdc1', '#b3121c', '#f0f0ee', '#20242c', '#c9b98a'] }),
  real('c930', [2.05, .62, .86, .12, -.84, -1.48, .94, .83, .53, .46], { id: '930', brand: 'Porsche', name: '911 Turbo (1975)', power: 191, torque: 343, mass: 1140, redline: 6900, top: 250, gears: 4, cyl: 6, sound: 'flat6', turbo: 1.5, drive: 'rwd', grip: 1.06, df: .4, front: .39, Len: 4.291, W: 1.775, H: 1.26, wb: 2.272, tyre: .314, shift: .2, v1: 78, colors: ['#c8102e', '#e9e7df', '#17191b', '#b7babd', '#c98a12'] }),
  real('camg', [2.21, .55, .90, -.09, -1.11, -1.93, .94, .90, .58, .79], { id: 'amggtr', brand: 'Mercedes-AMG', name: 'GT R', power: 430, torque: 700, mass: 1630, redline: 7000, top: 318, gears: 7, cyl: 8, sound: 'v8', turbo: 1, drive: 'rwd', grip: 1.42, df: 1.7, front: .47, Len: 4.551, W: 1.939, H: 1.27, wb: 2.642, tyre: .339, shift: .06, v1: 72, colors: ['#3f8a1c', '#c9ccd0', '#15171a', '#d8a900', '#a5121b'], look: { suit: '#3f8a1c' } }),
  real('cgtbs', [2.25, .45, .90, -.02, -1.24, -1.84, 1.00, .92, .59, .76], { id: 'amgblack', brand: 'Mercedes-AMG', name: 'GT Black Series', pipes: [[-.86, .30], [-.72, .30], [.72, .30], [.86, .30]], power: 537, torque: 800, mass: 1615, redline: 7200, top: 325, gears: 7, cyl: 8, sound: 'v8', turbo: 1, drive: 'rwd', grip: 1.52, df: 2.7, front: .48, Len: 4.594, W: 1.98, H: 1.31, wb: 2.633, tyre: .347, shift: .06, v1: 76, colors: ['#e0a80e', '#d8430c', '#101215', '#b9bec3', '#1d5a38'], look: { wing: 'gt' } }),
  real('cm4', [2.33, .80, .96, .15, -1.30, -1.95, 1.05, .97, .62, .82], { id: 'm4', brand: 'BMW', name: 'M4 Wide Body', pipes: [[-.39, .24], [-.26, .24], [.26, .24], [.39, .24]], power: 440, torque: 720, mass: 1680, redline: 7300, top: 300, gears: 8, cyl: 6, sound: 'i6', turbo: 1.2, drive: 'rwd', grip: 1.42, df: 2, front: .53, Len: 4.83, W: 2.02, H: 1.36, wb: 2.855, tyre: .365, shift: .07, v1: 70, colors: ['#a98d64', '#0d0f12', '#eceded', '#2467b0', '#b0141c'], look: { wing: 'gt' } }),
  real('cmus', [2.29, .65, .97, .12, -1.00, -1.69, 1.13, .93, .60, .89], { id: 'mustang67', brand: 'Ford', name: 'Mustang Fastback 1967', power: 265, torque: 569, mass: 1520, redline: 6300, top: 225, gears: 4, cyl: 8, sound: 'v8x', drive: 'rwd', grip: 1.0, df: .2, front: .55, Len: 4.72, W: 1.86, H: 1.38, wb: 2.795, tyre: .321, shift: .2, v1: 84, colors: ['#1c2c4a', '#7d8287', '#8a1018', '#0f3d2a', '#e8e6df'] }),
  real('cae86', [2.05, .73, .88, .14, -1.09, -1.80, .93, .84, .58, .63], { id: 'ae86', brand: 'Toyota', name: 'Sprinter Trueno AE86', power: 103, torque: 152, mass: 940, redline: 7800, top: 200, gears: 5, cyl: 4, sound: 'i4', drive: 'rwd', grip: 1.06, df: .2, front: .53, Len: 4.205, W: 1.625, H: 1.27, wb: 2.388, tyre: .311, shift: .16, v1: 52, four: 1, colors: ['#e9eaeb', '#b5161d', '#2a2d31', '#c9b46a', '#2a5aa8'] }),
  real('csupra', [2.27, .71, .91, .08, -.89, -1.71, 1.02, .86, .57, .69], { id: 'supra', brand: 'Toyota', name: 'Supra MK4 Turbo', power: 385, torque: 640, mass: 1520, redline: 7700, top: 310, gears: 6, cyl: 6, sound: 'i6', turbo: 1.6, drive: 'rwd', grip: 1.24, df: 1, front: .53, Len: 4.515, W: 1.811, H: 1.29, wb: 2.528, tyre: .328, shift: .15, v1: 76, idle: 900, colors: ['#e0661a', '#e9eaeb', '#15171a', '#b5121b', '#2b3f78'], look: { head: 'drop', tail: 'rounds', wing: 'hoop', front: 'supra', rim: 'five', rimC: '#c9cdd1', cal: '#1a1c1e', exhaust: 'single', badge: 'SUPRA' } }),
  { id: '911gt3rs', brand: 'Porsche', name: '911 GT3 RS', power: 386, torque: 465, mass: 1450, redline: 9000, top: 296, gears: 7, cyl: 6, sound: 'flat6', drive: 'rwd', grip: 1.5, df: 3.2, front: .40, Len: 4.572, W: 1.90, H: 1.322, wb: 2.457, fo: 1.0, tyre: .345, shift: .05, v1: 78, idle: 900, colors: ['#e8e9ea', '#58a618', '#d4380d', '#2b62c4', '#17181a'],
    shape: { ...S911, hip: .08 }, look: { head: 'oval', tail: 'bar', wing: 'gt', front: 'gt3', roof: 'carbon', vents: 1, sidevent: 1, rim: 'y', rimC: '#1b1c1e', cal: '#f2c200', exhaust: 'centre', badge: 'GT3 RS' } },
  { id: '911rs27', brand: 'Porsche', name: '911 Carrera RS 2.7', power: 154, torque: 255, mass: 975, redline: 7300, top: 245, gears: 5, cyl: 6, sound: 'flat6', drive: 'rwd', grip: 1.08, df: .3, front: .41, Len: 4.163, W: 1.652, H: 1.32, wb: 2.271, fo: .92, tyre: .315, shift: .18, v1: 60, colors: ['#f3f1ea', '#e9b800', '#c8102e', '#1f6fb2', '#4a7a3a'],
    shape: { ...S911, cowl: .31, rf: .42, rp: .50, yn: .46, yc: .655, yd: .66, yt: .52, belt: .645, fend: .075, roofW: .62, hip: .04 }, look: { head: 'round', tail: 'classic', wing: 'duck', front: 'classic', chrome: 1, rim: 'fuchs', rimC: '#c9ccd0', cal: '#555', exhaust: 'single', badge: 'Carrera RS' } },
  { id: '918', brand: 'Porsche', name: '918 Spyder', power: 652, torque: 1280, mass: 1675, redline: 9150, top: 345, gears: 7, cyl: 8, sound: 'v8', drive: 'awd', grip: 1.5, df: 2.4, front: .43, Len: 4.643, W: 1.94, H: 1.167, wb: 2.73, fo: .95, tyre: .35, shift: .05, v1: 88, colors: ['#b9bdc1', '#f2f2f0', '#b0182a', '#3a3f45', '#1d4e89'],
    shape: { cowl: .25, rf: .40, rp: .45, rr: .53, deck: .72, yn: .50, yc: .70, yd: .84, yt: .73, belt: .70, fend: .09, hip: .08, wa: .27, wc: .60, roofW: .56 }, look: { head: 'blade', tail: 'slim', wing: 'mid', front: 'hyper', roof: 'carbon', sidevent: 2, rim: 'five', rimC: '#8d9298', cal: '#9bdc28', exhaust: 'top', badge: '918 Spyder' } },
  { id: 'taycan', brand: 'Porsche', name: 'Taycan Turbo S', power: 560, torque: 1050, mass: 2295, redline: 16000, top: 260, gears: 1, ev: 1, sound: 'ev', drive: 'awd', grip: 1.3, df: .6, front: .49, hcg: .42, Len: 4.963, W: 1.966, H: 1.378, wb: 2.90, fo: .97, tyre: .355, colors: ['#e9ecee', '#2d4f7c', '#14171a', '#6b2d3c', '#78857b'],
    shape: { cowl: .255, rf: .40, rp: .48, rr: .62, deck: .86, yn: .46, yc: .66, yd: .69, yt: .62, belt: .66, fend: .06, hip: .05, wa: .27, wc: .79, roofW: .60, four: 1 }, look: { head: 'quad', tail: 'bar', wing: 'none', front: 'ev', rim: 'turbine', rimC: '#33373b', cal: '#f2c200', exhaust: 'none', badge: 'Taycan' } },
  { id: 'panamera', brand: 'Porsche', name: 'Panamera Turbo S', power: 463, torque: 820, mass: 2080, redline: 7100, top: 315, gears: 8, cyl: 8, sound: 'v8', turbo: 1, drive: 'awd', grip: 1.26, df: .6, front: .52, Len: 5.049, W: 1.937, H: 1.423, wb: 2.95, fo: .98, tyre: .36, shift: .08, v1: 62, colors: ['#1a1c1f', '#8b8f94', '#f0f0ee', '#5b1f29', '#24476b'],
    shape: { cowl: .285, rf: .42, rp: .50, rr: .64, deck: .875, yn: .48, yc: .69, yd: .71, yt: .64, belt: .68, fend: .045, hip: .05, wa: .30, wc: .80, roofW: .60, four: 1 }, look: { head: 'quad', tail: 'bar', wing: 'none', front: 'sedan', rim: 'five', rimC: '#9ea3a8', cal: '#f2c200', exhaust: 'quad', badge: 'Panamera' } },
  { id: 'cayenne', brand: 'Porsche', name: 'Cayenne Turbo GT', power: 471, torque: 850, mass: 2220, redline: 7100, top: 300, gears: 8, cyl: 8, sound: 'v8', turbo: 1, drive: 'awd', grip: 1.24, df: .8, front: .56, hcg: .6, Len: 4.942, W: 1.995, H: 1.636, wb: 2.895, fo: .93, tyre: .385, shift: .08, v1: 60, colors: ['#6f7a80', '#111315', '#e9e9e6', '#a21620', '#2f5d8a'],
    shape: { cowl: .27, rf: .40, rp: .50, rr: .74, deck: .945, yn: .57, yc: .68, yd: .72, yt: .65, belt: .68, fend: .025, hip: .04, wa: .285, wc: .84, roofW: .64, four: 1, bot: .17 }, look: { head: 'quad', tail: 'bar', wing: 'roof', front: 'sedan', rim: 'five', rimC: '#b58a4a', cal: '#f2c200', exhaust: 'centre', badge: 'Cayenne' } },
  { id: 'macan', brand: 'Porsche', name: 'Macan GTS', power: 324, torque: 550, mass: 1960, redline: 6800, top: 272, gears: 7, cyl: 6, sound: 'v6', turbo: 1, drive: 'awd', grip: 1.16, df: .3, front: .55, hcg: .6, Len: 4.726, W: 1.927, H: 1.585, wb: 2.807, fo: .90, tyre: .375, shift: .09, v1: 58, colors: ['#b4131d', '#f0f0ee', '#16181a', '#3e6f8e', '#8d9196'],
    shape: { cowl: .265, rf: .40, rp: .50, rr: .75, deck: .945, yn: .56, yc: .70, yd: .72, yt: .65, belt: .68, fend: .025, hip: .04, wa: .28, wc: .85, roofW: .64, four: 1, bot: .16 }, look: { head: 'quad', tail: 'bar', wing: 'roof', front: 'sedan', rim: 'turbine', rimC: '#1d1f22', cal: '#c00', exhaust: 'quad', badge: 'Macan GTS' } },
  { id: 'gt350', brand: 'Ford', name: 'Mustang Shelby GT350R', power: 392, torque: 582, mass: 1680, redline: 8250, top: 290, gears: 6, cyl: 8, sound: 'v8x', drive: 'rwd', grip: 1.3, df: 1.1, front: .53, Len: 4.80, W: 1.928, H: 1.36, wb: 2.72, fo: .92, tyre: .345, shift: .14, v1: 80, colors: ['#15171a', '#1b3f8b', '#e9ebec', '#a8121d', '#7d8388'],
    shape: { cowl: .37, rf: .50, rp: .56, rr: .66, deck: .865, yn: .60, yc: .72, yd: .76, yt: .72, belt: .70, fend: .02, hip: .05, wa: .385, wc: .775, roofW: .60 }, look: { head: 'slim', tail: 'tri', wing: 'low', front: 'muscle', vents: 1, rim: 'five', rimC: '#1b1c1e', cal: '#b00', exhaust: 'quad', badge: 'GT350' } },
  { id: 'chiron', brand: 'Bugatti', name: 'Chiron Super Sport', power: 1103, torque: 1600, mass: 1995, redline: 7100, top: 420, gears: 7, cyl: 16, sound: 'w16', turbo: 1, drive: 'awd', grip: 1.5, df: 1.8, front: .43, Len: 4.60, W: 2.038, H: 1.212, wb: 2.711, fo: .96, tyre: .36, shift: .06, v1: 96, colors: ['#e7a900', '#1667c7', '#e6e8ea', '#17191b', '#a5121b'],
    shape: { cowl: .255, rf: .42, rp: .48, rr: .58, deck: .84, yn: .52, yc: .71, yd: .78, yt: .70, belt: .69, fend: .08, hip: .07, wa: .28, wc: .62, roofW: .55 }, look: { head: 'quad', tail: 'slim', wing: 'mid', front: 'horseshoe', roof: 'carbon', twoTone: 1, sidevent: 2, rim: 'y', rimC: '#2a2c2f', cal: '#1667c7', exhaust: 'centre', badge: 'CHIRON' } },
  { id: 'huracan', brand: 'Lamborghini', name: 'Huracan STO', power: 470, torque: 565, mass: 1440, redline: 8500, top: 310, gears: 7, cyl: 10, sound: 'v10', drive: 'rwd', grip: 1.5, df: 2.8, front: .41, Len: 4.549, W: 1.945, H: 1.22, wb: 2.62, fo: 1.0, tyre: .35, shift: .05, v1: 82, colors: ['#5bb7e0', '#f08300', '#78b82a', '#e8e9ea', '#1a1b1d'],
    shape: { cowl: .23, rf: .42, rp: .48, rr: .57, deck: .82, yn: .42, yc: .66, yd: .80, yt: .72, belt: .68, fend: .06, hip: .07, wa: .26, wc: .63, roofW: .55 }, look: { head: 'arrow', tail: 'arrow', wing: 'gt', front: 'wedge', vents: 1, sidevent: 2, rim: 'y', rimC: '#1b1c1e', cal: '#f08300', exhaust: 'centre', badge: 'STO' } },
];
// Everyday traffic
const T = { grip: 1, front: .55 };
export const TRAFFIC = {
  sedan: { ...T, id: 'sedan', Len: 4.75, W: 1.84, H: 1.45, wb: 2.80, fo: .93, tyre: .33, colors: ['#8b9197', '#202326', '#e4e5e4', '#5b1c22', '#27405c', '#b8b2a5'],
    shape: { cowl: .27, rf: .40, rp: .49, rr: .63, deck: .80, yn: .52, yc: .68, yd: .72, yt: .68, belt: .67, fend: .01, hip: .02, wa: .285, wc: .75, roofW: .64, four: 1 }, look: { head: 'slim', tail: 'wrap', wing: 'none', front: 'plain', rim: 'five', rimC: '#a7abaf', exhaust: 'none' } },
  suv: { ...T, id: 'suv', Len: 4.6, W: 1.88, H: 1.70, wb: 2.70, fo: .90, tyre: .36, colors: ['#e7e7e4', '#2a2d30', '#7c2a24', '#3d5147', '#a3a7aa'],
    shape: { cowl: .25, rf: .36, rp: .45, rr: .78, deck: .95, yn: .56, yc: .67, yd: .70, yt: .62, belt: .65, fend: .01, hip: .02, wa: .265, wc: .92, roofW: .70, four: 1, bot: .17 }, look: { head: 'slim', tail: 'wrap', wing: 'roof', front: 'plain', rim: 'five', rimC: '#8c9095', exhaust: 'none' } },
  hatch: { ...T, id: 'hatch', Len: 3.95, W: 1.74, H: 1.50, wb: 2.52, fo: .80, tyre: .31, colors: ['#c22a22', '#e9e9e7', '#3b6ea5', '#8f9499', '#d9d4c4'],
    shape: { cowl: .23, rf: .37, rp: .47, rr: .74, deck: .93, yn: .55, yc: .68, yd: .68, yt: .58, belt: .65, fend: .01, hip: .02, wa: .25, wc: .88, roofW: .68, four: 1, bot: .14 }, look: { head: 'slim', tail: 'wrap', wing: 'roof', front: 'plain', rim: 'five', rimC: '#a7abaf', exhaust: 'none' } },
};
TRAFFIC.cab = { ...TRAFFIC.sedan, id: 'cab', colors: ['#f2b100'], cab: 1 };
// Real models for it. Each: name, model, length, width, height, wheelbase, nose to middle, tyre, drawn stand-in, and the weight of the big ones.
const STREET = ['#e6e8e8', '#cfd3d5', '#a9adb1', '#70757a', '#33373b', '#17191c', '#1d3557', '#6a1719', '#e6e8e8', '#8f979c', '#24282c', '#4a5a5f'];
for (const [id, model, Len, W, H, wb, nose, tyre, as, mass] of [['sedan', 'tsedan', 4.72, 1.84, 1.45, 2.83, 2.35, .33, 'sedan'], ['suv', 'tsuv', 4.65, 1.9, 1.75, 2.75, 2.26, .379, 'suv'], ['hatch', 'thatch', 4.05, 1.76, 1.38, 2.46, 2.06, .307, 'hatch'], ['comp', 'tcomp', 3.75, 1.68, 1.51, 2.40, 1.96, .28, 'hatch'], ['mini', 'tmini', 4.85, 1.95, 1.85, 2.99, 2.36, .335, 'suv'], ['off', 'toff', 4.4, 1.88, 1.75, 2.59, 2.13, .399, 'suv'], ['pick', 'tpick', 5.35, 1.98, 1.75, 3.30, 2.55, .388, 'suv'], ['sport', 'tsport', 4.42, 1.86, 1.17, 2.77, 2.35, .338, 'sedan'], ['wagon', 'twagon', 4.75, 1.83, 1.5, 2.85, 2.35, .33, 'sedan'], ['cab', 'tcab', 4.75, 1.86, 1.4, 2.6, 2.25, .32, 'cab'], ['police', 'tpol', 4.9, 1.9, 1.78, 2.63, 2.36, .324, 'sedan'],
  ['post', 'tpost', 5.6, 2.1, 2.07, 3.39, 2.72, .392, 0, 2600], ['bus', 'tbus', 11.8, 2.6, 2.98, 7.16, 5.86, .515, 0, 9000], ['school', 'tsbus', 9.2, 2.5, 3.1, 5.34, 3.76, .505, 0, 8000], ['garbage', 'tgarb', 8.2, 2.5, 3.03, 4.26, 3.5, .497, 0, 9500], ['ambulance', 'tamb', 6.2, 2.2, 2.31, 3.6, 2.6, .337, 0, 3200], ['service', 'tserv', 5.4, 2.1, 2.24, 3.05, 2.5, .414, 0, 3000]])
  TRAFFIC[id] = { ...(TRAFFIC[as] || T), id, model, Len, W, H, wb, fo: nose - wb / 2, tyre, ...(mass ? { mass, big: mass > 5000, colors: ['#fff'] } : id === 'cab' ? {} : { colors: STREET }) };

/* ---------- curves ---------- */
function curve(pts) { // monotone cubic through [x,y] points
  const n = pts.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  return x => {
    if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return pts[i][1] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + pts[i + 1][1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2);
  };
}
function profile(c) {
  const s = c.shape, L = c.Len, H = c.H, hw = c.W / 2, A = c.fo / L, B = (c.fo + c.wb) / L, bot = s.bot || .115, f = s.fend;
  const Z = a => a.map(([z, y]) => [z, y]);
  const top = curve(Z([[0, s.yn - .10], [.025, s.yn], [s.cowl * .5, mix(s.yn, s.yc, .62)], [s.cowl, s.yc], [mix(s.cowl, s.rf, .55), mix(s.yc, 1, .66)], [s.rf, .965], [s.rp, 1], [s.rr, .965], [mix(s.rr, s.deck, .5), mix(1, s.yd, .46)], [s.deck, s.yd], [.965, s.yt], [1, s.yt - .07]]));
  const edge = curve(Z([[0, s.yn - .11], [.03, s.yn + f * .3], [A * .75, mix(s.yn, s.yc, .4) + f * .8], [A * 1.05, mix(s.yn, s.yc, .62) + f], [s.cowl, s.yc + .012], [mix(s.cowl, s.rf, .55), mix(s.yc, .92, .66)], [s.rf, .90], [s.rp, .935], [s.rr, .895], [mix(s.rr, s.deck, .5), mix(.92, s.yd, .5)], [s.deck, s.yd - .005], [.965, s.yt - .005], [1, s.yt - .08]]));
  const belt = curve(Z([[0, s.yn - .14], [.04, s.yn - .035], [A, mix(s.yn, s.belt, .72)], [s.cowl + .04, s.belt], [s.wc, s.belt + .015], [B, s.belt + .01], [.95, Math.min(s.yt, s.belt) - .05], [1, Math.min(s.yt, s.belt) - .12]]));
  const edgeW = curve(Z([[0, .56], [A * .8, .70], [s.cowl, .73], [mix(s.cowl, s.rf, .55), mix(.73, s.roofW, .62)], [s.rf, s.roofW], [s.rr, s.roofW - .02], [s.deck, s.roofW + .05], [1, .60]]));
  const beltW = curve(Z([[0, .84], [A, .89], [.42, .865], [.55, .865], [B, .895 + s.hip * .7], [1, .84]]));
  const sideW = curve(Z([[0, .93], [A * .9, .985], [(A + B) / 2 - .05, .955], [(A + B) / 2 + .05, .955], [B, 1], [1, .93]]));
  const botY = curve(Z([[0, bot + .03], [.05, bot], [.87, bot], [.94, bot + .05], [1, bot + .15]]));
  const endIn = (z, plan) => { const t = clamp(z / .55, 0, 1), e = clamp(z / .075, 0, 1); return [mix(plan, 1, Math.sqrt(1 - (1 - t) ** 2)) * mix(.95, 1, Math.sqrt(1 - (1 - e) ** 2)), mix(.86, 1, Math.sqrt(1 - (1 - e) ** 2))]; };
  return z => {
    const u = z / L, [pf, yf] = endIn(z, .78), [pr, yr] = endIn(L - z, .86), p = Math.min(pf, pr) * hw, q = Math.min(yf, yr);
    const o = { b: botY(u) * H, belt: belt(u) * H, edge: edge(u) * H, top: top(u) * H, ew: edgeW(u) * p, bw: beltW(u) * p, sw: sideW(u) * p };
    const mid = (o.b + o.top) / 2; if (q < 1) for (const k of ['b', 'belt', 'edge', 'top']) o[k] = mid + (o[k] - mid) * q;
    return o;
  };
}
const cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/* ---------- body mesh ---------- */
function loft(c, sub, stations) {
  const P = profile(c), L = c.Len, wz = [c.fo, c.fo + c.wb], R = c.tyre + .05;
  const ends = [0, .008, .025, .05, .08, .13, .2], zs = [...ends]; const n = stations;
  for (let i = 1; i < n; i++) zs.push(.2 + (L - .4) * i / n); ends.slice().reverse().forEach(e => zs.push(L - e));
  const rows = [], EDGE = 6; let cols = 0;
  for (const z of zs) {
    const lift = clamp((z - c.fo - c.wb - c.tyre * .8) / .28, 0, 1), s = P(z), my = mix(s.b, s.belt, .52), pts = [
      [s.sw * mix(.86, .70, lift), s.b], [s.sw * mix(.965, .93, lift), s.b + mix(.05, .085, lift)], [s.sw, mix(s.b, my, .7)], [s.sw * .995, my + (s.belt - my) * .35], [s.bw, s.belt],
      [mix(s.bw, s.ew, .5) + .012, mix(s.belt, s.edge, .52)], [s.ew, s.edge], [s.ew * .74, mix(s.edge, s.top, .62)], [s.ew * .4, mix(s.edge, s.top, .91)], [0, s.top]];
    const row = [], g = i => i < 0 ? pts[0] : i >= pts.length ? [-pts[pts.length - 2][0], pts[pts.length - 2][1]] : pts[i];
    for (let k = 0; k < pts.length - 1; k++) for (let j = 0; j < sub; j++) { const t = j / sub; row.push([cr(g(k - 1)[0], g(k)[0], g(k + 1)[0], g(k + 2)[0], t), cr(g(k - 1)[1], g(k)[1], g(k + 1)[1], g(k + 2)[1], t)]); }
    row.push([0, s.top]);
    for (const p of row) for (const w of wz) { // wheel-arch lip
      const d = Math.hypot(z - w, p[1] - c.tyre); if (p[1] < s.belt && d < R + .12 && d > R - .06) p[0] += .022 * Math.exp(-(((d - R) / .045) ** 2)) * clamp((s.belt - p[1]) / .1, 0, 1);
    }
    cols = row.length; rows.push(row);
  }
  const off = c.fo + c.wb / 2, pos = [], idxS = [], idxT = [], nR = rows.length, eJ = EDGE * sub, id = (i, j, m) => m && j < cols - 1 ? nR * cols + i * (cols - 1) + j : i * cols + j;
  rows.forEach((r, i) => r.forEach(p => pos.push(p[0], p[1], off - zs[i])));
  rows.forEach((r, i) => r.slice(0, -1).forEach(p => pos.push(-p[0], p[1], off - zs[i])));
  for (const m of [0, 1]) for (let i = 0; i < nR - 1; i++) for (let j = 0; j < cols - 1; j++) {
    const a = id(i, j, m), b = id(i + 1, j, m), d = id(i, j + 1, m), e = id(i + 1, j + 1, m), T = j < eJ ? idxS : idxT;
    m ? T.push(a, d, b, b, d, e) : T.push(a, b, d, b, e, d);
  }
  for (const [i, f] of [[0, 0], [nR - 1, 1]]) { // end caps
    const ctr = pos.length / 3, s = rows[i]; pos.push(0, (s[0][1] + s[cols - 1][1]) / 2, off - zs[i]);
    for (const m of [0, 1]) for (let j = 0; j < cols - 1; j++) { const a = id(i, j, m), b = id(i, j + 1, m); (m ^ f) ? idxS.push(ctr, b, a) : idxS.push(ctr, a, b); }
    const a = id(i, 0, 0), b = id(i, 0, 1); f ? idxS.push(ctr, a, b) : idxS.push(ctr, b, a);
  }
  const full = new THREE.BufferGeometry(); full.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); full.setIndex([...idxS, ...idxT]); full.computeVertexNormals();
  const part = (idx, uvf) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', full.attributes.position); g.setAttribute('normal', full.attributes.normal);
    const uv = new Float32Array(pos.length / 3 * 2); for (let i = 0; i < pos.length / 3; i++) { const [u, v] = uvf(pos[i * 3], pos[i * 3 + 1], off - pos[i * 3 + 2]); uv[i * 2] = u; uv[i * 2 + 1] = v; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); return g; };
  return { P, off, full, side: part(idxS, (x, y, z) => [z / L, y / c.H]), top: part(idxT, (x, y, z) => [z / L, Math.abs(x) / (c.W / 2)]) };
}
// Wraps a flat drawing onto the nose or tail by sampling the depth of the body from that side.
function wrapDecal(full, c, dir, yMax) {
  const gx = 150, gy = 76, W = c.W, dep = new Float32Array(gx * gy).fill(-1e9), p = full.attributes.position.array, ix = full.index.array;
  const X = x => (x / W + .5) * (gx - 1), Y = y => y / yMax * (gy - 1);
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, d] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3], za = p[a + 2] * dir, zb = p[b + 2] * dir, zd = p[d + 2] * dir;
    if (za < c.wb / 2 - .45) continue;
    const ax = X(p[a]), ay = Y(p[a + 1]), bx = X(p[b]), by = Y(p[b + 1]), dx = X(p[d]), dy = Y(p[d + 1]), den = (by - dy) * (ax - dx) + (dx - bx) * (ay - dy);
    if (Math.abs(den) < 1e-9) continue;
    for (let j = Math.max(0, Math.ceil(Math.min(ay, by, dy))); j <= Math.min(gy - 1, Math.max(ay, by, dy)); j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, dx))); i <= Math.min(gx - 1, Math.max(ax, bx, dx)); i++) {
      const u = ((by - dy) * (i - dx) + (dx - bx) * (j - dy)) / den, v = ((dy - ay) * (i - dx) + (ax - dx) * (j - dy)) / den, w = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue; const z = u * za + v * zb + w * zd; if (z > dep[j * gx + i]) dep[j * gx + i] = z;
    }
  }
  const pos = [], uv = [], idx = [];
  for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { const x = (i / (gx - 1) - .5) * W, y = j / (gy - 1) * yMax; pos.push(x, y, (dep[j * gx + i] + .007) * dir); uv.push(dir > 0 ? i / (gx - 1) : 1 - i / (gx - 1), j / (gy - 1)); }
  for (let j = 0; j < gy - 1; j++) for (let i = 0; i < gx - 1; i++) { const a = j * gx + i, q = [a, a + 1, a + gx, a + gx + 1].map(k => dep[k]); if (Math.min(...q) < -1e8 || Math.max(...q) - Math.min(...q) > .3) continue; dir > 0 ? idx.push(a, a + 1, a + gx, a + 1, a + gx + 1, a + gx) : idx.push(a, a + gx, a + 1, a + 1, a + gx, a + gx + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/* ---------- painting ---------- */
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function tex(c, srgb, aniso = 8) { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; return t; }
// Draws the same shapes to colour, roughness/metalness and glow layers, in metres with y up.
class Paint {
  constructor(px, w, h, opaque) {
    const H = Math.round(px * h / w); this.k = px / w; this.h = h; this.w = w;
    this.l = ['c', 'm', 'e'].map(() => { const c = cv(px, H), x = c.getContext('2d'); x.setTransform(this.k, 0, 0, -this.k, 0, H); x.lineJoin = x.lineCap = 'round'; return x; });
    if (opaque) this.all(x => x.fillRect(0, 0, w, h), 'paint');
    this.l[2].fillStyle = '#000'; this.l[2].fillRect(0, 0, w, h);
  }
  all(fn, mat, glow, col) {
    const M = { paint: ['#fff', .34, .45], glass: ['#07090b', .04, 0], trim: ['#101113', .62, 0], gloss: ['#0b0c0e', .16, 0], carbon: ['#1a1c1f', .38, .3], gap: ['#050506', .9, 0], chrome: ['#d5d8db', .12, 1], lens: ['#c9d2da', .08, .2], red: ['#7d0a10', .12, 0], mesh: ['#060607', .8, 0], plate: ['#f3f3ee', .5, 0], amber: ['#c45a08', .15, 0] }[mat];
    this.l.forEach((x, i) => { const s = i === 0 ? col || M[0] : i === 1 ? `rgb(${mat === 'glass' ? 255 : 0},${Math.round(M[1] * 255)},${Math.round(M[2] * 255)})` : glow || '#000'; x.fillStyle = x.strokeStyle = s; x.save(); fn(x); x.restore(); });
  }
  poly(p, mat, o = {}) { const pts = o.mirror ? [p, p.map(([x, y]) => [this.w - x, y])] : [p]; for (const q of pts) this.all(x => { x.beginPath(); smooth(x, q, o.r ?? .03); if (o.line) { x.lineWidth = o.line; x.stroke(); } else x.fill(); }, mat, o.glow, o.col); }
  line(p, w, mat, o = {}) { const pts = o.mirror ? [p, p.map(([x, y]) => [this.w - x, y])] : [p]; for (const q of pts) this.all(x => { x.lineWidth = w; x.beginPath(); q.forEach((a, i) => i ? x.lineTo(...a) : x.moveTo(...a)); x.stroke(); }, mat, o.glow, o.col); }
  oval(cx, cy, rx, ry, mat, o = {}) { for (const X of o.mirror ? [cx, this.w - cx] : [cx]) this.all(x => { x.beginPath(); x.ellipse(X, cy, rx, ry, (X === cx ? 1 : -1) * (o.rot || 0), 0, 7); if (o.line) { x.lineWidth = o.line; x.stroke(); } else x.fill(); }, mat, o.glow, o.col); }
  text(s, cx, cy, size, mat, o = {}) { this.all(x => { x.translate(cx, cy); x.scale(1 / 100, -1 / 100); x.font = `${o.w || 700} ${size * 100}px ${o.f || 'Arial'}`; x.letterSpacing = `${(o.sp || 0) * 100}px`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s, 0, 0); }, mat, o.glow, o.col); }
  cut(fn) { const x = this.l[0]; x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); fn(x); x.fill(); x.restore(); }
  maps() { return { map: tex(this.l[0].canvas, true), orm: tex(this.l[1].canvas), glow: tex(this.l[2].canvas, true) }; }
}
function smooth(x, p, r) { // rounded polygon
  const n = p.length; for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n]; if (!i) x.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); const rr = Math.min(r, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.02, Math.hypot(b[0] - c[0], b[1] - c[1]) / 2.02); x.arcTo(b[0], b[1], (b[0] + c[0]) / 2, (b[1] + c[1]) / 2, rr); } x.closePath();
}
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

function paintSide(c, P, px) {
  const p = new Paint(px, c.Len, c.H, true), s = c.shape, L = c.Len, k = c.look;
  if (k.twoTone) p.poly([...range(.30 * L, .62 * L, 16).map(z => [z, P(z).b + .02]), [.70 * L, P(.7 * L).belt], [.66 * L, c.H], [.40 * L, c.H], [.34 * L, .55 * c.H]], 'gloss', { r: .2 });
  // soft contact darkening towards the sill
  const g = p.l[0].createLinearGradient(0, P(L / 2).b, 0, P(L / 2).b + .3); g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)'); p.l[0].fillStyle = g; p.l[0].fillRect(0, 0, L, .6);
  p.poly([[.12, 0], [L - .12, 0], [L - .12, P(L - .3).b + .03], ...range(L - .3, .2, 20).map(z => [z, P(z).b + .055])], 'trim', { r: .01 });
  // side glass: follows the window line and the roof rail
  const za = s.wa * L, zc = s.wc * L, lo = z => P(z).belt + .018, hi = z => P(z).edge - .028;
  const za2 = za + .02, A = range(za2, zc, 22), shape = i => [...A.map(z => [z, Math.min(lo(z), hi(z) - .004) + i]), ...A.slice().reverse().map(z => [z, Math.max(hi(z) - i, lo(z) + i)])];
  p.poly(shape(-.012), k.chrome ? 'chrome' : 'gloss', { r: .05 }); p.poly(shape(.004), 'glass', { r: .05 });
  const cab = (fn, col) => { p.l[0].save(); p.l[0].beginPath(); smooth(p.l[0], shape(.012), .04); p.l[0].clip(); p.l[0].fillStyle = col; fn(p.l[0]); p.l[0].restore(); };
  if (c.brand) { const gy = p.l[0].createLinearGradient(0, lo(mix(za, zc, .5)), 0, hi(mix(za, zc, .4))); gy.addColorStop(0, 'rgba(70,78,88,.30)'); gy.addColorStop(1, 'rgba(6,8,10,.0)'); cab(x => { x.fillStyle = gy; x.fillRect(za, 0, zc - za, c.H); }, '#000');
    for (const q of s.four ? [.42, .74] : [.56]) cab(x => { const X = mix(za, zc, q), y = lo(X); x.beginPath(); x.roundRect(X - .02, y - .1, .20, .20, .06); x.roundRect(X + .045, y + .08, .13, .155, .05); x.fill(); }, '#23272c'); cab(x => { const X = mix(za, zc, .27), y = lo(X) + .02; x.lineWidth = .022; x.strokeStyle = '#2b3036'; x.beginPath(); x.ellipse(X, y, .05, .15, .35, 0, 7); x.stroke(); }, '#000'); }
  const door = s.four ? mix(za, zc, .47) : mix(za, zc, .60);
  p.line([[door, lo(door) - .02], [door + .03, hi(door) + .02]], s.four ? .075 : .035, 'gloss');
  if (s.four) p.line([[mix(za, zc, .86), lo(zc * .97) - .02], [mix(za, zc, .83), hi(mix(za, zc, .83)) + .02]], .03, 'gloss');
  // door shut lines and handles
  const bl = (z, d = 0) => P(z).belt - d, dz = s.four ? door + .02 : Math.min(door + .10, c.fo + c.wb - c.tyre - .12), d0 = c.fo + c.tyre + .22, b0 = P(L / 2).b;
  p.line([[za + .10, bl(za + .1)], [d0 + .02, bl(d0, .2)], [d0, b0 + .22], [d0 + .07, b0 + .10], [dz - .10, b0 + .10], [dz, b0 + .24], [dz + .02, bl(dz)]], .006, 'gap');
  if (s.four) { const e = c.fo + c.wb - c.tyre - .02; p.line([[dz, b0 + .24], [dz + .08, b0 + .10], [e - .28, b0 + .10], [e - .12, b0 + .34], [e + .10, bl(e, .13)], [e + .12, bl(e + .1)]], .006, 'gap'); p.poly([[e - .20, bl(e, .11)], [e - .01, bl(e, .105)], [e - .01, bl(e, .13)], [e - .2, bl(e, .135)]], 'trim', { r: .01, col: '#555' }); }
  p.poly([[dz - .24, bl(dz, .105)], [dz - .05, bl(dz, .10)], [dz - .05, bl(dz, .125)], [dz - .24, bl(dz, .13)]], k.chrome ? 'chrome' : 'trim', { r: .01, col: k.chrome ? 0 : '#4a4a4a' });
  p.line([[.10, P(.1).belt - .10], [.4, P(.4).belt - .12]], .004, 'gap'); p.line([[c.fo + c.tyre * .9, bl(c.fo, -.02)], [c.fo + c.tyre + .1, bl(c.fo, .06)]], .004, 'gap');
  const rz = c.fo + c.wb - c.tyre - .1;
  if (k.sidevent === 1) p.poly([[rz - .10, .60], [rz + .04, .66], [rz + .09, .50], [rz + .02, .40]], 'mesh', { r: .03 });
  if (k.sidevent === 2) { p.poly([[rz - .34, .72 * c.H - .06], [rz + .12, .72 * c.H], [rz + .06, .40], [rz - .05, .33]], 'mesh', { r: .05 }); p.line([[rz - .28, .72 * c.H - .07], [rz - .02, .36]], .018, 'gloss'); }
  if (c.id === '911rs27') p.all(x => x.fillRect(d0 + .08, b0 + .16, dz - d0 - .2, .03), 'paint', 0, '#c8102e');
  if (k.script) { p.all(x => x.fillRect(d0 + .06, b0 + .12, dz - d0 - .12, .05), 'gloss'); }
  if (c.cab) for (let i = 0; i < 22; i++) p.all(x => x.fillRect(d0 + i * .1, .62 + (i % 2) * .04, .05, .04), 'trim');
  p.poly([[.30, .52 * c.H * .8], [.40, .52 * c.H * .8], [.40, .55 * c.H * .8], [.30, .55 * c.H * .8]], 'amber', { r: .01 });
  // wheel arches are cut right out of the panel
  for (const w of [c.fo, c.fo + c.wb]) { p.all(x => { x.lineWidth = .022; x.beginPath(); x.arc(w, c.tyre, c.tyre + .052, 0, 7); x.stroke(); }, 'trim'); p.cut(x => { x.arc(w, c.tyre, c.tyre + .045, 0, 7); }); p.cut(x => x.rect(w - c.tyre - .045, 0, c.tyre * 2 + .09, c.tyre * .9)); }
  return p.maps();
}
function paintTop(c, P, px) {
  const W2 = c.W / 2, p = new Paint(px, c.Len, W2, true), s = c.shape, L = c.Len, k = c.look;
  if (k.twoTone) p.poly([[.36 * L, 0], [.36 * L, W2], [.70 * L, W2], [L * .97, .34], [L * .97, 0]], 'gloss', { r: .1 });
  const ew = z => P(z).ew;
  if (k.roof === 'carbon') p.poly([[s.rf * L - .02, 0], [s.rf * L - .02, ew(s.rf * L) - .02], [s.rr * L + .02, ew(s.rr * L) - .02], [s.rr * L + .02, 0]], 'carbon', { r: .01 });
  if (k.stripes) p.all(x => x.fillRect(0, .07, L, .20), 'paint', 0, '#e9ecef');
  const za = s.cowl * L, zb = s.rf * L, glass = (z0, z1, bow0, bow1, pil) => { const R = range(0, 1, 14); return [...R.map(t => { const x = t * (ew(z0 + bow0) - pil); return [z0 + bow0 * t * t, x]; }), ...R.reverse().map(t => { const x = t * (ew(z1) - pil); return [z1 + bow1 * t * t, x]; })]; };
  p.poly([[-.1, 0], ...glass(za - .04, zb + .015, .16, .05, .035)], 'gloss', { r: .01 });
  p.all(x => x.fillRect(0, 0, 0, 0), 'paint');
  // repaint the bonnet that the windscreen border path closed over
  p.all(x => { x.beginPath(); x.moveTo(0, -.1); x.lineTo(za - .04, -.1); range(0, 1, 14).forEach(t => x.lineTo(za - .04 + .16 * t * t, t * (ew(za + .12) - .035))); x.lineTo(za, W2); x.lineTo(0, W2); x.fill(); }, 'paint');
  p.poly([[za + .02, 0], ...glass(za + .02, zb - .02, .16, .05, .06).slice(1)], 'glass', { r: .004 });
  // rear window
  const r0 = s.rr * L + .04, r1 = Math.min(s.deck * L, L - .18) - .10;
  if (s.rr < .9) {
    p.poly([[r0 - .02, 0], ...glass(r0 - .02, r1 + .02, -.03, -.12, .03).slice(1)], 'gloss', { r: .004 }); p.poly([[r0, 0], ...glass(r0, r1, -.03, -.12, .055).slice(1)], 'glass', { r: .004 });
    if (c.brand) { const x = p.l[0]; x.save(); x.beginPath(); smooth(x, [[r0, -.2], ...glass(r0, r1, -.03, -.12, .07).slice(1)], .01); x.clip(); x.fillStyle = '#20242a'; x.beginPath(); x.roundRect(r0 + .05, .22, .16, .24, .06); x.fill(); x.fillStyle = 'rgba(120,70,40,.22)'; for (let i = 0; i < 11; i++) x.fillRect(mix(r0 + .12, r1 - .04, i / 10), 0, .004, 1); x.restore(); }
    if (['mid', 'gt'].includes(k.wing) && c.id !== '911gt3rs') for (let i = 0; i < 6; i++) { const z = mix(r0 + .15, r1 + .12, i / 5); p.all(x => x.fillRect(z, 0, .05, ew(z) * .72), 'gloss', 0, '#26282b'); }
  }
  // shut lines
  p.line([[.20, 0], [.22, .45], [.36, .58], [za - .05, ew(za) - .06], [za - .03, 0]], .006, 'gap');
  if (k.vents) { p.poly([[za - .62, .12], [za - .40, .13], [za - .36, .40], [za - .52, .38]], 'mesh', { r: .03 }); p.poly([[za - .98, ew(za) + .06], [za - .72, ew(za) + .06], [za - .72, ew(za) + .12], [za - .98, ew(za) + .12]], 'mesh', { r: .02 }); }
  if (s.deck < .9) { p.line([[r1 + .10, 0], [r1 + .10, ew(r1) - .05], [L - .16, ew(L - .2) - .06], [L - .13, 0]], .006, 'gap'); if (k.tail !== 'wrap' && k.wing !== 'mid' && s.deck > .8) for (let i = 0; i < 5; i++) p.all(x => x.fillRect(r1 + .18 + i * .045, 0, .022, .34), 'mesh'); }
  return p.maps();
}
const WHITE = '#fff', phys2 = c => !!c.brand;
function paintFront(c, P, px, yMax) {
  const W = c.W, p = new Paint(px, W, yMax), k = c.look, m = { mirror: 1 }, C = W / 2, b = P(.1).b, yn = P(.12).belt, H = c.H;
  const hx = W * .145, hy = P(.55).edge - .10;   // headlight centre
  const led = (x, y, r) => p.oval(x, y, r, r, 'lens', { ...m, glow: WHITE });
  const F = { gt3() { p.poly([[C - .62, b + .06], [C + .62, b + .06], [C + .56, b + .25], [C - .56, b + .25]], 'mesh'); p.poly([[.09, b + .08], [.24, b + .08], [.25, b + .27], [.10, b + .30]], 'mesh', m); p.line([[C - .6, b + .155], [C + .6, b + .155]], .016, 'trim', { col: '#2b2d30' }); },
    gts() { p.poly([[C - .40, b + .05], [C + .40, b + .05], [C + .36, b + .17], [C - .36, b + .17]], 'mesh'); p.poly([[.08, b + .05], [C - .43, b + .05], [C - .40, b + .20], [.22, b + .29], [.10, b + .27]], 'gloss', m);
      for (let i = 0; i < 5; i++) p.line([[.15 + i * .075, b + .08], [.17 + i * .07, b + .23 - i * .012]], .014, 'mesh', { ...m, col: '#3a3d41' }); p.line([[.11, b + .05], [W - .11, b + .05]], .03, 'trim'); },
    turbo() { p.poly([[C - .42, b + .07], [C + .42, b + .07], [C + .38, b + .17], [C - .38, b + .17]], 'mesh'); p.poly([[.10, b + .07], [.46, b + .07], [.50, b + .25], [.13, b + .28]], 'mesh', m); p.line([[.14, b + .20], [.48, b + .18]], .014, 'lens', { ...m, glow: WHITE }); },
    classic() { p.poly([[.14, b + .05], [W - .14, b + .05], [W - .16, b + .10], [.16, b + .10]], 'trim', { r: .01 }); p.line([[.05, yn - .19], [W - .05, yn - .19]], .03, 'trim'); p.poly([[.12, yn - .15], [.34, yn - .15], [.34, yn - .10], [.12, yn - .10]], 'amber', { ...m, r: .02 }); p.poly([[C - .3, b + .13], [C + .3, b + .13], [C + .3, b + .20], [C - .3, b + .20]], 'mesh', { r: .02 }); },
    hyper() { p.poly([[C - .5, b + .05], [C + .5, b + .05], [C + .44, b + .15], [C - .44, b + .15]], 'mesh'); p.poly([[.08, b + .06], [.40, b + .06], [.46, b + .20], [.12, b + .33]], 'mesh', m); },
    classicgt() { p.poly([[.12, b + .05], [.60, b + .05], [.62, b + .22], [.18, b + .24]], 'mesh', m); p.poly([[C - .28, b + .05], [C + .28, b + .05], [C + .28, b + .16], [C - .28, b + .16]], 'mesh'); },
    ev() { p.poly([[C - .62, b + .05], [C + .62, b + .05], [C + .58, b + .14], [C - .58, b + .14]], 'mesh'); p.poly([[.10, b + .10], [.19, b + .10], [.22, b + .36], [.12, b + .38]], 'gloss', m); },
    sedan() { p.poly([[C - .64, b + .08], [C + .64, b + .08], [C + .58, b + .27], [C - .58, b + .27]], 'mesh'); p.poly([[.10, b + .08], [.28, b + .08], [.31, b + .26], [.11, b + .30]], 'mesh', m); p.line([[C - .6, b + .18], [C + .6, b + .18]], .02, 'trim', { col: '#33363a' }); p.line([[.12, b + .20], [.30, b + .19]], .012, 'lens', { ...m, glow: WHITE }); },
    muscle() { p.poly([[C - .63, yn - .24], [C + .63, yn - .24], [C + .58, yn - .04], [C - .58, yn - .04]], 'mesh'); p.poly([[C - .55, b + .06], [C + .55, b + .06], [C + .48, b + .22], [C - .48, b + .22]], 'mesh'); p.poly([[.10, b + .10], [.26, b + .10], [.26, b + .28], [.12, b + .28]], 'mesh', m); },
    horseshoe() { p.poly([[C - .17, b + .08], [C + .17, b + .08], [C + .20, b + .30], [C + .12, yn - .02], [C - .12, yn - .02], [C - .20, b + .30]], 'chrome', { r: .12 }); p.poly([[C - .145, b + .105], [C + .145, b + .105], [C + .17, b + .30], [C + .10, yn - .05], [C - .10, yn - .05], [C - .17, b + .30]], 'mesh', { r: .10 }); p.poly([[.12, b + .06], [C - .25, b + .06], [C - .27, b + .24], [.15, b + .32]], 'mesh', m); },
    wedge() { p.poly([[.07, b + .05], [.62, b + .05], [.52, b + .24], [.10, b + .30]], 'mesh', m); p.line([[.30, b + .06], [.36, b + .26]], .03, 'paint', m); p.line([[C - .3, b + .08], [C + .3, b + .08]], .06, 'trim'); },
    plain() { p.poly([[C - .50, yn - .21], [C + .50, yn - .21], [C + .56, yn - .07], [C - .56, yn - .07]], 'mesh'); p.line([[C - .52, yn - .14], [C + .52, yn - .14]], .012, 'chrome'); p.poly([[C - .62, b + .05], [C + .62, b + .05], [C + .55, b + .17], [C - .55, b + .17]], 'mesh'); p.oval(C, yn - .14, .05, .05, 'chrome'); } };
  F.supra = () => { p.poly([[C - .50, b + .04], [C + .50, b + .04], [C + .44, b + .21], [C - .44, b + .21]], 'mesh', { r: .05 }); p.poly([[.12, b + .07], [.30, b + .07], [.32, b + .19], [.15, b + .20]], 'mesh', { ...m, r: .03 }); p.oval(.22, b + .13, .045, .045, 'lens', { ...m, glow: '#8d8468' }); p.poly([[.10, b + .26], [.34, b + .24], [.33, b + .20], [.12, b + .215]], 'amber', { ...m, r: .015 }); p.oval(C, yn - .075, .045, .032, 'chrome'); p.oval(C, yn - .075, .030, .020, 'paint'); };
  F[k.front]();
  const Hd = { oval() { p.oval(hx, hy, .135, .165, 'gap', { ...m, rot: -.25 }); p.oval(hx, hy, .128, .158, 'lens', { ...m, rot: -.25, col: '#2b3138' }); p.oval(hx, hy, .112, .140, 'chrome', { ...m, rot: -.25, line: .006, col: '#8d969f' }); p.oval(hx, hy, .060, .050, 'gloss', m); p.oval(hx, hy, .060, .050, 'chrome', { ...m, line: .005 }); for (const [a, e] of [[-.058, .052], [.058, .052], [-.058, -.052], [.058, -.052]]) { p.oval(hx + a, hy + e, .024, .017, 'chrome', { ...m, col: '#aeb6bd' }); p.oval(hx + a, hy + e, .017, .009, 'lens', { ...m, glow: WHITE }); } p.oval(hx, hy, .030, .020, 'lens', { ...m, glow: WHITE }); },
    round() { p.oval(hx, hy, .115, .135, 'chrome', m); p.oval(hx, hy, .10, .12, 'lens', { ...m, glow: '#8d8468' }); p.oval(hx, hy, .04, .045, 'lens', { ...m, glow: WHITE }); },
    blade() { p.poly([[hx - .14, hy + .13], [hx + .12, hy + .02], [hx + .15, hy - .10], [hx - .02, hy - .12], [hx - .15, hy]], 'lens', { ...m, col: '#4b535b', r: .05 }); for (const [a, e] of [[-.05, .05], [.04, .0], [-.05, -.03], [.05, -.06]]) led(hx + a, hy + e, .024); },
    quad() { p.poly([[hx - .15, hy + .07], [hx + .14, hy + .03], [hx + .17, hy - .06], [hx - .10, hy - .08], [hx - .16, hy - .02]], 'lens', { ...m, col: '#2d3237', r: .04 }); for (const a of [-.09, -.025, .04, .105]) p.poly([[hx + a - .02, hy - .04], [hx + a + .025, hy - .04], [hx + a + .025, hy + .02], [hx + a - .02, hy + .025]], 'lens', { ...m, glow: WHITE, r: .01 }); },
    slim() { p.poly([[hx - .16, hy + .05], [hx + .18, hy + .0], [hx + .20, hy - .08], [hx - .12, hy - .07]], 'lens', { ...m, col: '#59626b', r: .03 }); led(hx - .03, hy - .015, .035); led(hx + .09, hy - .03, .03); p.line([[hx - .13, hy - .06], [hx + .17, hy - .07]], .01, 'lens', { ...m, glow: WHITE }); },
    arrow() { p.poly([[hx - .15, hy + .10], [hx + .16, hy - .02], [hx + .10, hy - .10], [hx - .12, hy - .02]], 'lens', { ...m, col: '#2d3237', r: .02 }); p.line([[hx - .10, hy + .05], [hx + .02, hy - .03], [hx + .10, hy - .05]], .02, 'lens', { ...m, glow: WHITE }); p.line([[hx + .02, hy - .03], [hx - .06, hy - .03]], .02, 'lens', { ...m, glow: WHITE }); } };
  Hd.drop = () => { p.poly([[hx - .17, hy + .12], [hx + .06, hy + .07], [hx + .20, hy - .05], [hx + .10, hy - .11], [hx - .10, hy - .07], [hx - .18, hy + .02]], 'lens', { ...m, col: '#39414a', r: .06 }); p.oval(hx - .07, hy + .02, .060, .056, 'chrome', { ...m, col: '#9aa3ab' }); p.oval(hx - .07, hy + .02, .044, .040, 'lens', { ...m, glow: WHITE }); p.oval(hx + .075, hy - .035, .050, .044, 'chrome', { ...m, col: '#9aa3ab' }); p.oval(hx + .075, hy - .035, .035, .030, 'lens', { ...m, glow: WHITE }); };
  Hd[k.head]();
  if (c.brand === 'Porsche') { const y = P(.3).top - .035; p.poly([[C - .03, y + .04], [C + .03, y + .04], [C + .026, y - .02], [C, y - .045], [C - .026, y - .02]], 'chrome', { r: .008, col: '#c9a13a' }); p.oval(C, y, .011, .014, 'trim'); }
  if (k.front !== 'gt3' && k.front !== 'horseshoe' || 1) { const y = k.front === 'muscle' ? b + .03 : b + .02; p.line([[.16, b + .015], [W - .16, b + .015]], .03, 'trim'); }
  return p.maps();
}
function paintRear(c, P, px, yMax) {
  const W = c.W, L = c.Len, p = new Paint(px, W, yMax), k = c.look, m = { mirror: 1 }, C = W / 2, b = P(L - .1).b, yt = P(L - .10).belt, R = { glow: '#ff1408' };
  const ly = yt - .035;
  p.poly(phys2(c) ? [[.0, b - .08], [W, b - .08], [W - .06, b + .10], [W - .40, b + .20], [.40, b + .20], [.06, b + .10]] : [[.12, b - .02], [W - .12, b - .02], [W - .20, b + .13], [.20, b + .13]], 'trim', { r: .04 });
  for (const x of range(.36, W - .36, 4)) p.line([[x, b - .02], [x, b + .09]], .012, 'gloss', { col: '#2b2d30' });
  const Tl = { bar() { p.line([[.10, ly], [W - .10, ly]], .058, 'red'); p.line([[.11, ly + .006], [W - .11, ly + .006]], .017, 'red', R); p.poly([[.07, ly + .035], [.36, ly + .03], [.33, ly - .04], [.09, ly - .055]], 'red', { ...m, r: .02 }); p.line([[.10, ly + .006], [.34, ly + .006]], .03, 'red', { ...m, ...R }); },
    classic() { p.poly([[.08, ly + .02], [.40, ly + .02], [.40, ly - .09], [.09, ly - .09]], 'red', { ...m, r: .02, glow: '#a01008' }); p.poly([[.08, ly + .02], [.18, ly + .02], [.18, ly - .09], [.09, ly - .09]], 'amber', { ...m, r: .02 }); p.line([[.05, ly - .15], [W - .05, ly - .15]], .035, 'trim'); },
    slim() { p.line([[.10, ly], [W - .10, ly]], .05, 'gloss'); p.line([[.12, ly], [W - .12, ly]], .018, 'red', R); if (c.id === 'chiron') { p.line([[C, ly], [C, b + .2]], .02, 'gloss'); p.poly([[.12, ly - .06], [C - .2, ly - .06], [C - .24, b + .2], [.18, b + .2]], 'mesh', m); } else p.poly([[.30, ly - .05], [C - .12, ly - .05], [C - .16, ly - .17], [.34, ly - .17]], 'mesh', m); },
    oval() { p.oval(.27, ly - .03, .15, .06, 'gloss', m); p.oval(.21, ly - .03, .045, .045, 'red', { ...m, ...R }); p.oval(.33, ly - .03, .045, .045, 'red', { ...m, ...R }); p.poly([[C - .5, ly - .02], [C + .5, ly - .02], [C + .46, ly - .12], [C - .46, ly - .12]], 'mesh'); },
    tri() { p.poly([[.07, ly + .03], [W - .07, ly + .03], [W - .12, ly - .15], [.12, ly - .15]], 'gloss', { r: .02 }); for (const x of [.14, .24, .34]) p.poly([[x, ly + .01], [x + .065, ly + .01], [x + .075, ly - .13], [x + .015, ly - .13]], 'red', { ...m, ...R, r: .01 }); },
    arrow() { p.line([[.12, ly + .01], [.30, ly - .03], [.42, ly - .03]], .024, 'red', { ...m, ...R }); p.line([[.30, ly - .03], [.20, ly - .07]], .024, 'red', { ...m, ...R }); p.poly([[.48, ly], [C - .05, ly], [C - .05, ly - .16], [.52, ly - .16]], 'mesh', m); },
    wrap() { p.poly([[.05, ly + .05], [.36, ly + .02], [.34, ly - .10], [.07, ly - .10]], 'red', { ...m, r: .03 }); p.line([[.10, ly], [.31, ly - .01]], .03, 'red', { ...m, ...R }); p.poly([[.24, ly - .05], [.33, ly - .05], [.32, ly - .09], [.24, ly - .09]], 'plate', { ...m, r: .01 }); } };
  Tl.rounds = () => { p.poly([[.07, ly + .035], [.56, ly + .02], [.55, ly - .115], [.10, ly - .125]], 'gloss', { ...m, r: .05, col: '#170405' }); for (const [x, r, t] of [[.155, .056, 'red'], [.275, .052, 'red'], [.385, .047, 'red'], [.485, .041, 'amber']]) { p.oval(x, ly - .045, r, r, 'chrome', { ...m, col: '#5a1518' }); p.oval(x, ly - .045, r * .84, r * .84, t, t === 'red' ? { ...m, ...R } : m); } };
  Tl[k.tail]();
  const py = mix(b, ly, k.tail === 'bar' ? .44 : .46);
  p.line([[.1, b + (phys2(c) ? .25 : .17)], [W - .1, b + (phys2(c) ? .25 : .17)]], .004, 'gap');
  if (['gt3', 'turbo', 'hyper'].includes(k.front)) p.poly([[.14, b + .19], [.24, b + .19], [.23, b + .36], [.16, b + .36]], 'mesh', m);
  p.poly([[C - .26, py - .058], [C + .26, py - .058], [C + .26, py + .058], [C - .26, py + .058]], 'plate', { r: .012 });
  if (phys2(c)) { for (const x of [.22, W - .22]) p.poly([[x - .07, b + .18], [x + .07, b + .18], [x + .07, b + .205], [x - .07, b + .205]], 'red', { r: .006, glow: '#3a0402' }); for (const x of [.30, .42]) p.oval(x, b + .225, .011, .011, 'gap', m); p.line([[.12, ly - .10], [W - .12, ly - .10]], .003, 'gap'); p.text(c.look.badge || '', W - .34, ly - .062 - (k.tail === 'bar' ? 0 : .06), .036, 'chrome', { sp: .004, w: 800 }); }
  p.text(c.plate || 'APX 911', C, py - .004, .085, 'plate', { col: '#1b2a4a', f: '"Arial Narrow",Arial', sp: .006 });
  if (c.brand === 'Porsche') p.text('PORSCHE', C, k.tail === 'bar' ? ly - .062 : ly - .20 < py ? ly + .035 : ly - .02, .05, 'chrome', { sp: .045, w: 800 });
  else if (c.brand) p.text(c.brand.toUpperCase(), C, k.tail === 'tri' ? ly - .06 : ly - .055, .05, 'chrome', { sp: .03 });
  return p.maps();
}

/* ---------- parts ---------- */
const M = {};
function mats() {
  if (M.black) return M;
  M.black = new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: .6 });
  M.well = new THREE.MeshBasicMaterial({ color: '#030304', side: THREE.DoubleSide });
  M.metal = new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: .22, metalness: 1 });
  M.tyre = tyreMat();
  M.disc = discMat();
  return M;
}
function airfoil(w, chord, thick) { const s = new THREE.Shape(); s.moveTo(0, 0).bezierCurveTo(chord * .1, thick, chord * .5, thick * 1.2, chord, thick * .25).bezierCurveTo(chord * .6, -thick * .1, chord * .2, -thick * .4, 0, 0); const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 10 }); g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); return g; }   // chord runs to -z

// Real openings for the windows: the body is cut away where glass is drawn, and a clear tinted pane takes its place.
const open = s => { s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif(texelRoughness.r>.5)discard;'); };
const shut = s => { s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif(texelRoughness.r<.45)discard;roughnessFactor=.03;')
  .replace('#include <opaque_fragment>', 'float gF=1.-pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),5.);float gA=1.-.66*gF;gl_FragColor=vec4((totalSpecular+vec3(.0012,.002,.0018))/gA,gA);'); };
const pane = t => { const m = new THREE.MeshPhysicalMaterial({ color: '#05070a', roughness: 1, metalness: 0, ior: 1.75, roughnessMap: t.orm, transparent: true, depthWrite: false }); m.onBeforeCompile = shut; m.customProgramCacheKey = () => 'pane'; return m; };
const liner = t => { const m = new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 1, roughnessMap: t.orm, side: THREE.BackSide, envMapIntensity: .5 }); m.onBeforeCompile = s => { open(s); s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse*=0.;reflectedLight.directSpecular*=0.;'); }; m.customProgramCacheKey = () => 'liner'; return m; };
// What you see through the glass: seats, dashboard, steering wheel and a driver. The driver sits at +x; mirror the group for right-hand drive.
function furnish(c, P, off, G) {
  const s = c.shape, L = c.Len, zb = s.cowl * L + .10, zf = s.rf * L, B = P(zf), list = [], ex = Math.min(.37, B.ew * .60), ey = B.top - .205, ez = zf + Math.max(.34, (s.rp - s.rf) * L + .10), A = P(zb), ty = Math.min(A.edge, ey - .235) - .012;
  const seatC = '#24262a', trim = c.look.cabin || '#4a3226', put = (g, col, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, off - z); list.push([g, col]); };
  const pad = (w, h, d, r) => { const a = new THREE.Shape(), x = w / 2, y = h / 2; a.moveTo(-x + r, -y); a.lineTo(x - r, -y); a.quadraticCurveTo(x, -y, x, -y + r); a.lineTo(x * .86, y - r); a.quadraticCurveTo(x * .84, y, x * .84 - r, y); a.lineTo(-x * .84 + r, y); a.quadraticCurveTo(-x * .84, y, -x * .86, y - r); a.lineTo(-x, -y + r); a.quadraticCurveTo(-x, -y, -x + r, -y); const g = new THREE.ExtrudeGeometry(a, { depth: d, bevelEnabled: true, bevelSize: .03, bevelThickness: .035, bevelSegments: 4, curveSegments: 5 }); g.translate(0, 0, -d / 2); return g; };
  const seat = (x, z, y, w) => { put(pad(w, .60, .05, .08), seatC, x, y - .40, z + .17, -.20); put(pad(w * .56, .50, .05, .05), trim, x, y - .42, z + .145, -.20); put(pad(w * .50, .13, .04, .05), seatC, x, y - .02, z + .27, -.12); for (const q of [1, -1]) put(pad(.06, .46, .09, .025), seatC, x + q * w * .47, y - .44, z + .11, -.20); put(pad(w, .46, .06, .07), seatC, x, y - .74, z - .12, 1.42); };
  for (const x of [ex, -ex]) seat(x, ez, ey, .44);
  const back = ez + .92; if (s.four) for (const x of [ex, -ex]) seat(x, back, P(back).top - .24, .46);
  const dz = Math.max(.34, ez - zb - .72), dw = A.bw * 2 - .2; put(new THREE.CylinderGeometry(.12, .12, dw, 14).rotateZ(Math.PI / 2).scale(1, .5, dz / .24), '#17181b', 0, ty - .06, zb + dz / 2); put(new THREE.BoxGeometry(dw, .3, dz * .7), '#141518', 0, ty - .22, zb + dz * .4); put(new THREE.BoxGeometry(.22, .2, .9), '#17181b', 0, ty - .42, ez - .1);
  const wy = Math.min(ey - .275, ty - .035), wz = ez - .47; 
  const o = noMirror(new THREE.Mesh(tinted(list), seats())); o.userData.cabin = 1; o.receiveShadow = false; o.renderOrder = -1; G.add(o); G.userData.inside = { seats: o, out: [o] };
  const w = G.userData.sw, d = G.userData.driver = new Driver({ coat: c.look.coat, ...(w ? { ex: w.x, ey: c.seat[0], ez: c.seat[1], wy: w.y, wz: w.z, tilt: w.tilt, wr: w.r - .016, own: w.spin, hold: c.hold } : { ex, ey, ez: off - ez, wy, wz: off - wz }) }); G.add(d.root);
}
const seats = () => M.seats ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .72, envMapIntensity: .75, side: THREE.DoubleSide });

// A real model with the game's own driver, shadow and inside view fitted to it.
function buildReal(c, color, near) {
  const P = near ? profile(c) : null, off = c.fo + c.wb / 2, sh = new THREE.Mesh(new THREE.PlaneGeometry(c.W * 1.5, c.Len * 1.22).rotateX(-Math.PI / 2), shadowMat()); sh.position.set(0, .022, off - c.Len / 2); sh.renderOrder = 1;
  const G = realCar(c.model, color, near, sh), ud = G.userData; ud.spec = c; ud.P = P; ud.off = off; ud.pipes = c.pipes; if (opens(c.model)) ud.roof = new Roof(c.model, G, ud.of, near); if (!near) { const m = ud.roof && ud.wheel && farMan(c, ud.wheel); if (m) G.add(m); return G; }
  const { out, in: own } = ud.inside; furnish(c, P, off, G); if (c.bare) out.push(ud.inside.seats); else { G.remove(ud.inside.seats); ud.inside.seats = new THREE.Group(); } ud.inside.out = out; ud.inside.in = own; if (ud.sw) return G;   // you sit in its own interior, with the whole body around you
  // seen from the driver's seat the body is not drawn, so the door mirrors need housings of their own
  const z = c.shape.wa * c.Len + .16, p = P(z), shell = new THREE.MeshPhysicalMaterial({ color, roughness: .36, metalness: .4, clearcoat: 1, clearcoatRoughness: .03 }), black = new THREE.MeshStandardMaterial({ color: '#0e0f11', roughness: .5 }), g = new THREE.SphereGeometry(1, 20, 14).scale(.10, .062, .055), st = new THREE.BoxGeometry(.12, .018, .04); ud.paints.push(shell); const set = ud.setColor; ud.setColor = k => { set(k); shell.color.set(k); };
  for (const q of [1, -1]) { const a = new THREE.Mesh(g, shell), b = new THREE.Mesh(st, black); a.position.set(q * (p.bw + .115), p.belt + .095, off - z); a.rotation.y = -q * .18; b.position.set(q * (p.bw + .03), p.belt + .045, off - z); b.rotation.z = q * .35; for (const o of [a, b]) { o.visible = false; o.userData.cabin = 1; noMirror(o); G.add(o); own.push(o); } }
  return G;
}

const bodyCache = {};
// quality: 2 showroom/player, 1 traffic. Returns a Group with .ud holding the moving bits.
export function buildCar(c, color, quality = 2) {
  if (c.model && has(c.model, quality > 1 ? 0 : 1)) return buildReal(c, color, quality > 1);
  const m = mats(), G = new THREE.Group(), key = c.id + quality;
  const B = bodyCache[key] ||= (() => {
    const l = quality > 1 ? loft(c, 5, 110) : loft(c, 3, 46), px = quality > 1 ? 2048 : 1024, yMax = Math.min(.98, c.H * .74);
    return { ...l, yMax, ts: paintSide(c, l.P, px), tt: paintTop(c, l.P, px), tf: paintFront(c, l.P, px / 2, yMax), tr: paintRear(c, l.P, px / 2, yMax), gf: wrapDecal(l.full, c, 1, yMax), gr: wrapDecal(l.full, c, -1, yMax) };
  })();
  const { P, off } = B, L = c.Len, phys = quality > 1, Mat = phys ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial, coat = phys ? { clearcoat: 1, clearcoatRoughness: .03 } : {};
  const paint = t => new Mat({ color, map: t.map, roughnessMap: t.orm, metalnessMap: t.orm, roughness: phys ? 1 : .8, metalness: phys ? 1 : .6, ...coat });
  const ps = paint(B.ts), pt = paint(B.tt); ps.alphaTest = .5;
  if (phys) for (const p of [ps, pt]) { p.onBeforeCompile = open; p.customProgramCacheKey = () => 'open'; }
  const solid = new Mat({ color, roughness: .34, metalness: .45, ...coat });
  const decal = (t, e) => new Mat({ map: t.map, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1, emissive: '#fff', emissiveMap: t.glow, emissiveIntensity: e, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, ...coat });
  const df = decal(B.tf, 1.2), dr = decal(B.tr, 1), carbon = new Mat({ color: '#17191b', roughness: .35, metalness: .3, ...coat });
  const add = (g, mat, shadow = true) => { const o = new THREE.Mesh(g, mat); o.castShadow = shadow; o.receiveShadow = true; G.add(o); return o; };
  add(B.side, ps); add(B.top, pt); if (phys) { furnish(c, P, off, G); for (const [g, t] of [[B.side, B.ts], [B.top, B.tt]]) { const lin = add(g, liner(t), false), o = add(g, pane(t), false); o.renderOrder = 3; o.receiveShadow = false; lin.renderOrder = -1; G.userData.inside.out.push(lin); } } add(B.gf, df, false).renderOrder = 2; add(B.gr, dr, false).renderOrder = 2;
  // dark floor and inner structure, so wheel arches look into shadow rather than daylight
  const box = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }, tw = c.W > 1.8 ? (phys ? .27 : .22) : .20, bb = P(L / 2).b, wh = [c.wb / 2, -c.wb / 2];
  const deep = Math.min(P(c.fo).belt, P(.8).top, P(L - .7).top) - .09;
  add(box(c.W - 2 * tw - .10, deep - bb, L - 1.5, 0, (deep + bb) / 2, off - L / 2), m.well, false);
  add(box(c.W * .88, .10, c.wb - 2 * c.tyre - .12, 0, bb + .06, 0), m.black);
  for (const z of wh) { const g = new THREE.CylinderGeometry(c.tyre + .05, c.tyre + .05, c.W - .10, 28, 1, true, -.25, Math.PI + .5); g.rotateZ(Math.PI / 2); g.translate(0, c.tyre, z); add(g, m.well, false); }
  const ud = G.userData; ud.wheels = []; ud.spec = c; ud.tail = dr; ud.head = df; ud.paints = [ps, pt, solid];
  const tr = phys && c.W > 1.8 ? .315 : tw, WG = [wheelGeo(c.tyre, tw, c.look.rim, phys ? 1 : 0), wheelGeo(c.tyre, tr, c.look.rim, phys ? 1 : 0)], innerM = new THREE.MeshStandardMaterial({ color: '#1a1c1e', roughness: .5, metalness: .6, side: 2 }), rimM = new THREE.MeshStandardMaterial({ color: c.look.rimC, roughness: .22, metalness: .9 }), calM = new THREE.MeshStandardMaterial({ color: c.look.cal || '#333', roughness: .4 });
  for (const [i, z] of wh.entries()) for (const sd of [1, -1]) {
    const W = WG[i], w = i ? tr : tw, hub = new THREE.Group(), spin = new THREE.Group(), flip = new THREE.Group(); hub.position.set(sd * (c.W / 2 - w / 2 - .010 - (i ? 0 : .014)), c.tyre, z); if (sd < 0) flip.rotation.y = Math.PI;
    for (const [g, mt] of [[W.tyre, m.tyre], [W.rim, rimM], [W.barrel, innerM], ...(phys ? [[W.disc, m.disc]] : [])]) { const o = new THREE.Mesh(g, mt); o.castShadow = mt === m.tyre; o.receiveShadow = phys; flip.add(o); }
    spin.add(flip);
    if (phys) { const cal = new THREE.Mesh(W.cal, calM), cg = new THREE.Group(); cg.add(cal); if (sd < 0) cg.scale.x = -1; cg.rotation.x = i ? 1.35 : -1.35; hub.add(cg); }
    hub.add(spin); G.add(hub); ud.wheels.push({ hub, spin, front: !i });
  }
  // mirrors
  const s = c.shape, mz = s.wa * L + .16, mp = P(mz), mg = new THREE.SphereGeometry(1, 18, 12); mg.scale(.10, .062, .055);
  for (const sd of [1, -1]) { const o = add(mg, solid); o.position.set(sd * (mp.bw + .115), mp.belt + .095, off - mz); o.rotation.y = -sd * .18; const st = add(box(.12, .018, .04, 0, 0, 0), m.black); st.position.set(sd * (mp.bw + .03), mp.belt + .045, off - mz); st.rotation.z = sd * .35; }
  // aero
  const k = c.look, tz = z => off - z, yd = z => P(z).top;
  const wing = (y, z, w, ch, up, end, mat = carbon, tilt = .12) => {
    const g = airfoil(w, ch, .035); const o = add(g, mat); o.position.set(0, y, z); o.rotation.x = tilt;
    if (end) for (const sd of [1, -1]) { const e = add(box(.012, .13, ch + .03, 0, -.02, -ch / 2), mat); e.position.set(sd * w / 2, y, z); }
    if (up) for (const sd of [1, -1]) { const yb = yd(off - z + .05) - .02, hgt = y - yb + .05, e = add(box(.014, hgt, .14, 0, hgt / 2, 0), m.black); e.position.set(sd * w * .28, yb, z + .03); e.rotation.x = -.22; }
  };
  if (k.wing === 'gt') wing(P(L * s.rr).top + (c.id === '911gt3rs' ? .06 : .0), tz(L - .40), c.W * .96, .34, 1, 1);
  if (k.wing === 'mid') wing(yd(L - .2) + .13, tz(L - .34), c.W * .80, .25, 1, 0, c.id === '918' ? carbon : solid, .08);
  if (k.wing === 'lip') wing(yd(L - .42) + .012, tz(L - .42), c.W * .66, .24, 0, 0, solid, .10);
  if (k.wing === 'low') wing(yd(L - .2) + .085, tz(L - .26), c.W * .80, .20, 1, 1);
  if (k.wing === 'duck') { const o = add(airfoil(c.W * .60, .52, .05), solid); o.position.set(0, yd(L - .62) - .02, tz(L - .60)); o.rotation.x = .26; }
  if (k.wing === 'hoop') { const y = yd(L - .2) + .235, z = tz(L - .40), w = c.W * .84; wing(y, z, w, .24, 0, 0, solid, .10); for (const sd of [1, -1]) { const yb = yd(L - .3) - .03, h = y - yb + .012, e = add(box(.032, h, .17, 0, h / 2, 0), solid); e.position.set(sd * (w / 2 - .02), yb, z - .06); e.rotation.x = -.24; e.rotation.z = sd * .05; } const b3 = add(box(w * .40, .012, .02, 0, 0, 0), m.red || m.black); b3.position.set(0, y - .012, z - .20); }
  if (k.wing === 'roof') wing(P(s.rr * L).top - .035, tz(s.rr * L - .06), c.W * .62, .34, 0, 0, solid, .02);
  if (phys) {
    const w = c.W * .80, o = add(airfoil(w, .34, .02), m.black); o.position.set(0, P(.1).b - .012, off + .025); o.rotation.x = -.02;   // front splitter
    for (const sd of [1, -1]) add(box(.05, .035, c.wb - 2 * c.tyre - .16, sd * (P(L / 2).sw - .01), bb + .012, 0), m.black);
    for (const x of [-.36, -.18, 0, .18, .36]) { const f = add(box(.014, .10, .34, 0, 0, 0), m.black); f.position.set(x * c.W / 1.9, P(L - .12).b - .015, tz(L - .20)); f.rotation.x = .16; }
    const ex = { centre: [-.075, .075], quad: [-.60, -.50, .50, .60], dual: [-.45, .45], single: [.45], top: [], none: [] }[k.exhaust], eg = new THREE.LatheGeometry([[.041, -.09], [.052, -.09], [.054, -.083], [.054, .09]].map(a => new THREE.Vector2(...a)), 28).rotateX(Math.PI / 2);
    for (const x of ex) { const e = add(eg, m.metal); e.position.set(x * c.W / 1.9, P(L - .1).b + .062, tz(L - .03)); const i = add(new THREE.CircleGeometry(.043, 20).rotateY(Math.PI), m.well, false); i.position.copy(e.position).z -= .05; }
    if (k.exhaust === 'top') for (const x of [-.2, .2]) { const e = add(new THREE.CylinderGeometry(.06, .06, .10, 22, 1, true), m.metal); e.position.set(x, yd(s.deck * L) + .01, tz(s.deck * L + .02)); }
  }
  if (c.cab) { const o = add(box(.62, .15, .22, 0, 0, 0), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffe9b0', emissiveIntensity: .7 })); o.position.set(0, c.H + .06, tz(s.rp * L)); }
  // soft contact shadow
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(c.W * 1.5, L * 1.22).rotateX(-Math.PI / 2), shadowMat()); sh.position.set(0, .022, off - L / 2); sh.renderOrder = 1; G.add(sh); ud.contact = sh;
  ud.setColor = col => ud.paints.forEach(p => p.color.set(col));
  ud.off = off; ud.P = P; if (phys) ud.disc = m.disc;
  return mergeCar(G, !phys);
}
let _sm; function shadowMat() {
  if (_sm) return _sm; const c = cv(128, 256), x = c.getContext('2d'), d = x.createImageData(128, 256);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 128; i++) { const u = Math.max(0, (Math.abs(i - 63.5) / 64 - .52) / .48), v = Math.max(0, (Math.abs(j - 127.5) / 128 - .70) / .30), a = clamp(1 - Math.hypot(u, v), 0, 1); d.data[(j * 128 + i) * 4 + 3] = 205 * a * a * (3 - 2 * a); }
  x.putImageData(d, 0, 0); return _sm = new THREE.MeshBasicMaterial({ map: tex(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -8 });
}
// Box truck for traffic: plain haulage, or painted like an Indian highway lorry.
export function buildTruck(style) {
  const m = mats(), G = new THREE.Group(), ud = G.userData, L = 7.6, india = style === 'india';
  const face = (w, h, fn) => { const c = cv(512, Math.round(512 * h / w)), x = c.getContext('2d'); fn(x, c.width, c.height); return new THREE.MeshStandardMaterial({ map: tex(c, true), roughness: .55 }); };
  const add = (w, h, d, x, y, z, mat) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; G.add(o); return o; };
  const bands = ['#d7261e', '#f4b400', '#1a7f3c', '#1661b0', '#f2f2ee'];
  const sideM = face(5.4, 2.3, (x, w, h) => { x.fillStyle = india ? '#c8542b' : '#e6e7e6'; x.fillRect(0, 0, w, h); if (india) { for (let i = 0; i < 9; i++) { x.fillStyle = bands[i % 5]; x.fillRect(i * w / 9 + 6, 18, w / 9 - 12, h - 70); x.fillStyle = '#fff6d6'; x.beginPath(); x.arc((i + .5) * w / 9, h * .42, 15, 0, 7); x.fill(); x.fillStyle = bands[(i + 2) % 5]; x.beginPath(); x.arc((i + .5) * w / 9, h * .42, 8, 0, 7); x.fill(); } x.fillStyle = '#f4b400'; x.fillRect(0, h - 40, w, 24); } else { x.strokeStyle = '#c9cbca'; for (let i = 0; i < w; i += 16) x.strokeRect(i, 0, 16, h); x.fillStyle = '#23518a'; x.font = '700 64px Arial'; x.textAlign = 'center'; x.fillText('COASTLINE FREIGHT', w / 2, h / 2 + 20, w - 60); } });
  const rearM = face(2.3, 2.4, (x, w, h) => { x.fillStyle = india ? '#1a7f3c' : '#dcdddc'; x.fillRect(0, 0, w, h); x.strokeStyle = india ? '#f4b400' : '#b9bbba'; x.lineWidth = 12; x.strokeRect(14, 14, w - 28, h - 28); x.beginPath(); x.moveTo(w / 2, 20); x.lineTo(w / 2, h - 20); x.lineWidth = 5; x.stroke(); if (india) { x.fillStyle = '#f4b400'; x.font = '800 74px Arial'; x.textAlign = 'center'; x.fillText('HORN OK', w / 2, h * .40); x.fillText('PLEASE', w / 2, h * .58); } });
  const cab = new THREE.MeshStandardMaterial({ color: india ? '#e8a11c' : '#d9dbdb', roughness: .4, metalness: .1 }), glass = new THREE.MeshStandardMaterial({ color: '#0a0c0f', roughness: .05 });
  add(2.3, 2.35, 5.4, 0, 2.1, -1.0, [sideM, sideM, cab, cab, sideM, rearM]);
  add(2.2, 1.5, 1.75, 0, 1.35, 2.75, cab); add(2.1, .95, 1.45, 0, 2.5, 2.6, cab);
  const ws = add(1.9, .78, .05, 0, 2.42, 3.34, glass); ws.rotation.x = -.05; for (const s of [1, -1]) { add(.04, .66, .9, s * 1.06, 2.45, 2.65, glass); add(.08, .42, .2, s * 1.28, 2.35, 3.2, m.black); }
  add(1.5, .5, .06, 0, 1.2, 3.62, m.black); add(2.25, .28, .12, 0, .68, 3.64, m.black); add(1.0, .3, 6.9, 0, .72, -.2, m.black);
  if (india) { add(2.25, .42, .5, 0, 3.2, 2.85, cab); for (let i = 0; i < 9; i++) add(.16, .16, .05, -.9 + i * .225, 3.2, 3.12, new THREE.MeshStandardMaterial({ color: bands[i % 5] })); }
  ud.head = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#fff', emissiveIntensity: 1 }); ud.tail = new THREE.MeshStandardMaterial({ color: '#700', emissive: '#ff1408', emissiveIntensity: 1 });
  for (const s of [1, -1]) { add(.3, .2, .05, s * .88, 1.0, 3.64, ud.head); add(.26, .14, .05, s * .95, .86, -3.72, ud.tail); }
  ud.wheels = []; const W = wheelGeo(.50, .30, 'steel', 0), rm = new THREE.MeshStandardMaterial({ color: '#9b9fa3', roughness: .5, metalness: .5 });
  for (const z of [2.55, -1.9, -3.0]) for (const s of [1, -1]) { const hub = new THREE.Group(), spin = new THREE.Group(); hub.position.set(s * 1.0, .5, z); if (s < 0) spin.scale.x = -1; spin.add(new THREE.Mesh(W.tyre, m.tyre), new THREE.Mesh(W.rim, rm)); spin.children[0].castShadow = true; hub.add(spin); G.add(hub); ud.wheels.push({ hub, spin, front: z > 2 }); }
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 9).rotateX(-Math.PI / 2), shadowMat()); sh.position.y = .022; G.add(sh);
  ud.spec = { id: 'truck', W: 2.3, Len: L, tyre: .5, H: 3.3 }; return mergeCar(G, true);
}
// Auto-rickshaw
export function buildRickshaw() {
  const m = mats(), G = new THREE.Group(), ud = G.userData, Y = new THREE.MeshStandardMaterial({ color: '#f0b400', roughness: .4 }), Gn = new THREE.MeshStandardMaterial({ color: '#14692f', roughness: .4 }), gl = new THREE.MeshStandardMaterial({ color: '#0d1013', roughness: .06 });
  const ex = (pts, w, mat, x = 0) => { const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p)); const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelSize: .04, bevelThickness: .04, bevelSegments: 3 }); g.translate(0, 0, -w / 2); g.rotateY(-Math.PI / 2); const o = new THREE.Mesh(g, mat); o.position.x = x; o.castShadow = true; G.add(o); return o; };
  ex([[-1.25, .30], [.75, .30], [1.15, .55], [1.02, .98], [.72, .98], [.55, .48], [-.35, .48], [-.45, .95], [-1.25, .95]], 1.16, Gn); ex([[-1.25, .95], [-1.18, 1.6], [.35, 1.68], [.62, 1.6], [.42, 1.56], [-.95, 1.5], [-1.0, .95]], 1.14, Y);
  ex([[.98, .98], [.56, 1.58], [.52, 1.56], [.94, .98]], 1.0, gl); for (const s of [.55, -.55]) ex([[-.45, .95], [-.45, 1.5], [-.38, 1.5], [-.38, .95]], .05, Y, s);
  ud.head = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#fff', emissiveIntensity: 1 }); ud.tail = new THREE.MeshStandardMaterial({ color: '#700', emissive: '#ff1408', emissiveIntensity: 1 });
  const b = (w, h, d, x, y, z, mt) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mt); o.position.set(x, y, z); G.add(o); }; b(.2, .16, .05, 0, .8, 1.14, ud.head); for (const s of [.5, -.5]) b(.12, .1, .04, s, .7, -1.3, ud.tail);
  ud.wheels = []; const W = wheelGeo(.24, .11, 'steel', 0); for (const [x, z] of [[0, .95], [.56, -.8], [-.56, -.8]]) { const hub = new THREE.Group(), spin = new THREE.Group(); hub.position.set(x, .24, z); spin.add(new THREE.Mesh(W.tyre, m.tyre), new THREE.Mesh(W.rim, m.disc)); hub.add(spin); G.add(hub); ud.wheels.push({ hub, spin, front: z > 0 }); }
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(2, 3.4).rotateX(-Math.PI / 2), shadowMat()); sh.position.y = .022; G.add(sh);
  ud.spec = { id: 'rickshaw', W: 1.25, Len: 2.6, tyre: .24, H: 1.7 }; return mergeCar(G, true);
}
