"use strict";

const HEADER_NAMES = new Set(["serial", "serial_number", "serialnumber", "sn"]);
const SERIAL_RE = /^[A-Z0-9][A-Z0-9._-]{0,63}$/;
const MAX_BOXES = 5000;
const MAX_CARTONS = 50;

function stripQuotes(s) {
  const t = s.trim();
  if (t.length >= 2 && ((t[0] === '"' && t[t.length - 1] === '"') || (t[0] === "'" && t[t.length - 1] === "'"))) {
    return t.slice(1, -1);
  }
  return t;
}

/**
 * Canonical serial CSV parser (spec 3.2). Pure function.
 * @param {string} text
 * @param {number} [cartonSize] on-chain carton size of the manufacturer (enables divisibility/carton-count rules)
 * @returns {{ serials: string[], errors: {code:string,line:number|null,serial:string|null,message:string,lines?:number[]}[] }}
 */
function parseSerialCsv(text, cartonSize) {
  const errors = [];
  const serials = [];
  const err = (code, line, serial, message, extra) => errors.push({ code, line, serial, message, ...(extra || {}) });

  let src = typeof text === "string" ? text : "";
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  const rawLines = src.split(/\r?\n/);
  // trailing empty lines are ignored
  let end = rawLines.length;
  while (end > 0 && rawLines[end - 1].trim() === "") end--;
  const cells = [];
  for (let i = 0; i < end; i++) {
    cells.push({ line: i + 1, cell: stripQuotes(rawLines[i].split(/[,;]/)[0]) });
  }
  // skip leading blank lines, then optional header
  let start = 0;
  while (start < cells.length && rawLines[cells[start].line - 1].trim() === "") start++;
  if (start < cells.length && HEADER_NAMES.has(cells[start].cell.trim().toLowerCase())) start++;

  const seen = new Map(); // serial -> [lines]
  for (let i = start; i < cells.length; i++) {
    const { line, cell } = cells[i];
    const serial = cell.trim().toUpperCase();
    if (serial === "") {
      err("BLANK_SERIAL", line, null, `Line ${line}: blank serial`);
      continue;
    }
    serials.push(serial);
    if (!SERIAL_RE.test(serial)) {
      err("INVALID_SERIAL_FORMAT", line, serial, `Line ${line}: "${serial}" does not match /^[A-Z0-9][A-Z0-9._-]{0,63}$/`);
    }
    if (!seen.has(serial)) seen.set(serial, []);
    seen.get(serial).push(line);
  }
  for (const [serial, lines] of seen) {
    if (lines.length > 1) {
      err("DUPLICATE_IN_CSV", lines[1], serial, `Serial "${serial}" appears ${lines.length} times (lines ${lines.join(", ")})`, { lines });
    }
  }

  const count = serials.length;
  if (count === 0 || count > MAX_BOXES) {
    err("COUNT_OUT_OF_RANGE", null, null, `Serial count must be between 1 and ${MAX_BOXES} (got ${count})`);
  }
  if (cartonSize !== undefined && cartonSize !== null) {
    if (!Number.isInteger(cartonSize) || cartonSize <= 0) throw new TypeError("cartonSize must be a positive integer");
    if (count > 0 && count % cartonSize !== 0) {
      err("NOT_DIVISIBLE", null, null, `Serial count ${count} is not divisible by the manufacturer carton size ${cartonSize}`);
    }
    if (count > 0 && Math.ceil(count / cartonSize) > MAX_CARTONS) {
      err("TOO_MANY_CARTONS", null, null, `${Math.ceil(count / cartonSize)} cartons exceed the maximum of ${MAX_CARTONS} per batch`);
    }
  }
  return { serials, errors };
}

module.exports = { parseSerialCsv, SERIAL_RE, MAX_BOXES, MAX_CARTONS };
