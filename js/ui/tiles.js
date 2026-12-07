// Every figure on the panel, defined once. To add one, add a line here.
// `graph` names the record field plotted when the tile is tapped.
import {
  fmtCadence, fmtClock, fmtDistance, fmtDuration, fmtElevation, fmtHeartRate,
  fmtPercent, fmtPower, fmtSpeed, fmtTemperature,
} from '../format.js';

export const STAT_TILES = [
  { id: 's-dist', label: 'Distance', value: ({ summary }) => fmtDistance(summary.dist) },
  { id: 's-time', label: 'Ride time', value: ({ summary }) => fmtDuration(summary.time) },
  { id: 's-speed', label: 'Speed', graph: 'speed', value: ({ summary }) => fmtSpeed(summary.speed) },
  { id: 's-avg', label: 'Avg speed', value: ({ summary }) => fmtSpeed(summary.avgSpeed) },
  { id: 's-alt', label: 'Elevation', graph: 'alt', value: ({ summary }) => fmtElevation(summary.alt) },
  { id: 's-asc', label: 'Climbed', value: ({ summary }) => fmtElevation(summary.ascent) },
  { id: 's-hr', label: 'Heart rate', graph: 'hr', value: ({ summary }) => fmtHeartRate(summary.hr) },
  { id: 's-pwr', label: 'Power', graph: 'power', value: ({ summary }) => fmtPower(summary.power) },
  { id: 's-cad', label: 'Cadence', graph: 'cad', value: ({ summary }) => fmtCadence(summary.cad) },
  { id: 's-temp', label: 'Temp', graph: 'temp', value: ({ summary }) => fmtTemperature(summary.temp) },
];

export const INFO_TILES = [
  { id: 'i-eta', label: 'Est. finish', routeOnly: true, value: ({ finishAt }) => fmtClock(finishAt) },
  { id: 'i-climb', label: 'Route climb', routeOnly: true, value: ({ route }) => fmtElevation(route?.ascent) },
  { id: 'i-stopped', label: 'Stopped', value: ({ summary }) => fmtDuration(summary.stopped) },
  { id: 'i-grade', label: 'Grade', value: ({ summary }) => fmtPercent(summary.grade, 1) },
  { id: 'i-batt', label: 'ELEMNT battery', value: ({ summary }) => fmtPercent(summary.battery) },
  { id: 'i-gps', label: 'GPS accuracy', value: ({ summary }) => (summary.gpsAcc == null ? '—' : '±' + fmtElevation(summary.gpsAcc)) },
];
