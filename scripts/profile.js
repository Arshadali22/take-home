import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const DAY_MS = 86_400_000;
const defaultFile = fileURLToPath(new URL('../data/service-usage.json', import.meta.url));
const file = process.argv[2] || defaultFile;
const input = file === '-' ? 0 : file;

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function isObject(value) {
  return typeOf(value) === 'object';
}

function loadRows(data) {
  if (Array.isArray(data)) return { recordsAt: '$', rows: data };
  const arrays = Object.entries(isObject(data) ? data : {})
    .filter(([, value]) => Array.isArray(value));
  const recordArrays = arrays.filter(([, values]) => values.some(isObject));
  const candidates = recordArrays.length > 0 ? recordArrays : arrays;
  if (candidates.length === 1) {
    const [[key, rows]] = candidates;
    return { recordsAt: `$[${JSON.stringify(key)}]`, rows };
  }
  throw new Error(`Cannot identify a unique record array. Candidate keys: ${candidates.map(([key]) => key).join(', ') || 'none'}`);
}

function keyOf(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pick(record, aliases) {
  const keys = Object.keys(record);
  for (const alias of aliases) {
    const field = keys.find((key) => keyOf(key) === alias);
    if (field !== undefined) return [field, record[field]];
  }
  return [null, undefined];
}

function numberOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function inspectDate(value) {
  if (typeof value !== 'string') return { format: typeOf(value), zone: null, day: null };
  const trimmed = value.trim();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  const timestamp = /^(\d{4}-\d{2}-\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?([Zz]|[+-]\d{2}:?\d{2})?$/.exec(trimmed);
  if (!dateOnly && !timestamp) {
    const slash = /^(\d{1,4})\/\d{1,2}\/\d{1,4}$/.exec(trimmed);
    const format = slash ? (slash[1].length === 4 ? 'YYYY/M/D' : 'slash date with unknown day/month order') : 'unrecognized string';
    return { format, zone: null, day: null };
  }
  const format = dateOnly ? 'YYYY-MM-DD' : 'ISO-like timestamp';
  const zone = dateOnly ? null : (timestamp[5]?.toUpperCase() || 'unspecified');
  const day = trimmed.slice(0, 10);
  const time = Date.parse(`${day}T00:00:00Z`);
  const validDay = Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
  const validClock = !timestamp || (+timestamp[2] < 24 && +timestamp[3] < 60 && +(timestamp[4] || 0) < 60);
  const offset = /^[+-](\d{2}):?(\d{2})$/.exec(zone || '');
  const validOffset = !offset || (+offset[1] < 24 && +offset[2] < 60);
  return { format, zone, day: validDay && validClock && validOffset ? day : null };
}

function histogram(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return Object.fromEntries(counts);
}

function isoDay(dayNumber) {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

function gaps(days, firstDay, lastDay) {
  const ranges = [];
  let next = firstDay;
  for (const day of [...days, lastDay + 1].sort((a, b) => a - b)) {
    if (day > next) ranges.push({ from: isoDay(next), to: isoDay(day - 1), count: day - next });
    next = day + 1;
  }
  return { missingDays: ranges.reduce((sum, range) => sum + range.count, 0), ranges };
}

function percentile(sorted, fraction) {
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower);
}

function profile(data) {
  const { recordsAt, rows } = loadRows(data);
  const fields = new Map();
  const issues = new Map();
  const rawServices = new Map();
  const serviceDays = new Map();
  const days = new Set();
  const formats = [];
  const zones = [];
  const matchedFields = { service: new Set(), date: new Set(), requests: new Set(), errors: new Set() };

  function flag(issue, example) {
    if (!issues.has(issue)) issues.set(issue, { count: 0, examples: [] });
    const entry = issues.get(issue);
    entry.count += 1;
    if (entry.examples.length < 5) entry.examples.push(example);
  }

  let objectRows = 0;
  for (const [index, row] of rows.entries()) {
    const rowNumber = index + 1;
    if (!isObject(row)) {
      flag('non-object row', { row: rowNumber, type: typeOf(row) });
      continue;
    }
    objectRows += 1;
    const [serviceField, service] = pick(row, ['service', 'servicename', 'serviceid']);
    const [dateField, date] = pick(row, ['date', 'day', 'usagedate', 'timestamp', 'datetime']);
    const [requestField, requests] = pick(row, ['requests', 'requestcount', 'totalrequests', 'requestvolume']);
    const [errorField, errors] = pick(row, ['errors', 'errorcount', 'totalerrors', 'failedrequests', 'failures']);
    for (const [kind, field] of Object.entries({ service: serviceField, date: dateField, requests: requestField, errors: errorField })) {
      if (field !== null) matchedFields[kind].add(field);
    }

    for (const [field, value] of Object.entries(row)) {
      if (!fields.has(field)) fields.set(field, { types: [], numbers: [] });
      const stats = fields.get(field);
      stats.types.push(typeOf(value));
      const example = { row: rowNumber, field, value };
      if (value === null) flag('null', example);
      if (typeof value === 'string' && value.trim() === '') flag('empty or whitespace-only string', example);
      const numeric = numberOf(value);
      if (numeric === null) continue;
      stats.numbers.push({ row: rowNumber, value: numeric });
      if (typeof value === 'string') flag('numeric string', example);
      if (numeric < 0) flag('negative numeric value', example);
      if (/(rate|ratio)$/.test(keyOf(field)) && (numeric < 0 || numeric > 1)) flag('unscaled rate or ratio outside [0, 1]', example);
      if (/(percent|pct|percentage)$/.test(keyOf(field)) && (numeric < 0 || numeric > 100)) flag('percentage outside [0, 100]', example);
      if ((field === requestField || field === errorField) && !Number.isInteger(numeric)) flag('fractional request or error count', example);
    }

    const requestCount = numberOf(requests);
    const errorCount = numberOf(errors);
    if (requestCount !== null && errorCount !== null && requestCount >= 0 && errorCount > requestCount) {
      flag('errors exceed requests', { row: rowNumber, requests, errors });
    }

    if (typeof service === 'string') rawServices.set(service, (rawServices.get(service) || 0) + 1);
    const serviceKey = typeof service === 'string' ? service.trim().toLowerCase() : '';
    if (!serviceKey) flag('missing or unusable service', { row: rowNumber, value: service ?? null });
    if (serviceKey && !serviceDays.has(serviceKey)) serviceDays.set(serviceKey, new Map());

    const { format, zone, day } = inspectDate(date);
    formats.push(format);
    if (zone !== null) zones.push(zone);
    if (day === null) {
      flag('date cannot be grouped', { row: rowNumber, value: date ?? null, format });
      continue;
    }
    const dayNumber = Date.parse(`${day}T00:00:00Z`) / DAY_MS;
    days.add(dayNumber);
    if (!serviceKey) continue;
    const byDate = serviceDays.get(serviceKey);
    if (!byDate.has(dayNumber)) byDate.set(dayNumber, []);
    byDate.get(dayNumber).push(rowNumber);
  }

  const normalizedVariants = new Map();
  for (const [name, count] of rawServices) {
    const normalized = name.trim().toLowerCase();
    if (!normalizedVariants.has(normalized)) normalizedVariants.set(normalized, []);
    normalizedVariants.get(normalized).push({ name, count });
  }

  const firstDay = days.size ? Math.min(...days) : null;
  const lastDay = days.size ? Math.max(...days) : null;
  const byService = [...serviceDays].map(([service, byDate]) => {
    const duplicates = [...byDate].filter(([, records]) => records.length > 1)
      .map(([day, records]) => ({ date: isoDay(day), rows: records, extraRows: records.length - 1 }));
    return {
      service,
      observedDays: byDate.size,
      coverage: days.size ? gaps(byDate.keys(), firstDay, lastDay) : null,
      duplicates,
    };
  });

  const fieldProfiles = Object.fromEntries([...fields].map(([field, { types, numbers }]) => {
    const values = numbers.map(({ value }) => value).sort((a, b) => a - b);
    const result = { observedTypes: histogram(types), missing: objectRows - types.length };
    if (values.length) result.numericRange = { min: values[0], max: values.at(-1) };
    if (values.length >= 4) {
      const q1 = percentile(values, 0.25);
      const q3 = percentile(values, 0.75);
      const spread = q3 - q1;
      const low = q1 - 3 * spread;
      const high = q3 + 3 * spread;
      const outliers = numbers.filter(({ value }) => value < low || value > high);
      result.extremeOutliers = { low, high, count: outliers.length, examples: outliers.slice(0, 5) };
    }
    return [field, result];
  }));

  return {
    topLevel: { type: typeOf(data), keys: isObject(data) ? Object.keys(data) : undefined, recordsAt },
    recordCount: rows.length,
    objectRows,
    fields: fieldProfiles,
    matchedFields: Object.fromEntries(Object.entries(matchedFields).map(([kind, fields]) => [kind, [...fields]])),
    services: {
      rawNames: [...rawServices].map(([name, count]) => ({ name, count })),
      casingOrWhitespaceVariants: [...normalizedVariants].filter(([key, names]) => key && (names.length > 1 || names.some(({ name }) => name.trim() !== name)))
        .map(([normalizedName, names]) => ({ normalizedName, names })),
      normalizedCount: serviceDays.size,
      expectedCount: 8,
      differenceFromBrief: serviceDays.size - 8,
    },
    dates: {
      first: firstDay === null ? null : isoDay(firstDay),
      last: lastDay === null ? null : isoDay(lastDay),
      distinctDays: days.size,
      calendarSpanDays: firstDay === null ? 0 : lastDay - firstDay + 1,
      formats: histogram(formats),
      timestampZones: histogram(zones),
      grouping: 'Duplicates and gaps use trimmed, lowercase service labels and the date written in recognizable ISO-style values. Gaps are measured across the observed global date span.',
      duplicateGroups: byService.reduce((sum, service) => sum + service.duplicates.length, 0),
      extraDuplicateRows: byService.reduce((sum, service) => sum + service.duplicates.reduce((count, group) => count + group.extraRows, 0), 0),
      byService,
    },
    issues: Object.fromEntries(issues),
    outlierMethod: 'Per field, at least four numeric values, outside Q1 - 3 IQR or Q3 + 3 IQR. Candidate flags only.',
  };
}

try {
  const data = JSON.parse(fs.readFileSync(input, 'utf8').replace(/^\uFEFF/, ''));
  console.log(JSON.stringify(profile(data), null, 2));
} catch (error) {
  const details = error.code === 'ENOENT' ? 'file not found' : error.message;
  console.error(`Profile failed for ${file}: ${details}`);
  process.exitCode = 1;
}
