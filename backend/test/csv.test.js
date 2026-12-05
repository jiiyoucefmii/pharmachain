"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseSerialCsv } = require("../src/csv");

const codes = (r) => r.errors.map((e) => e.code);
const gen = (n, p = "S") => Array.from({ length: n }, (_, i) => `${p}${String(i + 1).padStart(4, "0")}`);

test("header detection skips serial/serial_number/serialnumber/sn (any case)", () => {
  for (const h of ["serial", "SERIAL", "Serial_Number", "serialnumber", "sn"]) {
    const r = parseSerialCsv(`${h}\nAAA1\nAAA2\n`, 2);
    assert.deepEqual(r.errors, [], h);
    assert.deepEqual(r.serials, ["AAA1", "AAA2"], h);
  }
});

test("no header: first row is data", () => {
  const r = parseSerialCsv("AAA1\nAAA2\n", 2);
  assert.deepEqual(r.serials, ["AAA1", "AAA2"]);
  assert.equal(r.errors.length, 0);
});

test("UTF-8 BOM and CRLF are handled", () => {
  const r = parseSerialCsv("﻿serial\r\nAAA1\r\nAAA2\r\n\r\n", 2);
  assert.deepEqual(r.serials, ["AAA1", "AAA2"]);
  assert.equal(r.errors.length, 0);
});

test("values are trimmed, uppercased, quotes stripped, only first column used (comma and semicolon)", () => {
  const r = parseSerialCsv('serial,extra\n  abc-1 ,x\n"def-2";y\n\'ghi.3\'\n', 3);
  assert.deepEqual(r.serials, ["ABC-1", "DEF-2", "GHI.3"]);
  assert.equal(r.errors.length, 0);
});

test("trailing empty lines ignored, blank line inside data -> BLANK_SERIAL with line number", () => {
  const ok = parseSerialCsv("serial\nA1\nA2\n\n\n", 2);
  assert.equal(ok.errors.length, 0);
  const bad = parseSerialCsv("serial\nA1\n\nA2\n", 2);
  const e = bad.errors.find((x) => x.code === "BLANK_SERIAL");
  assert.ok(e);
  assert.equal(e.line, 3);
  const blankCell = parseSerialCsv("serial\nA1\n,foo\nA2\n", 2);
  assert.ok(codes(blankCell).includes("BLANK_SERIAL"));
});

test("invalid format -> INVALID_SERIAL_FORMAT (symbols, leading dash, too long)", () => {
  const r = parseSerialCsv(`serial\nOK1\nbad serial\n-LEAD\nA$B\n${"X".repeat(65)}\n`, 5);
  const bad = r.errors.filter((e) => e.code === "INVALID_SERIAL_FORMAT");
  assert.equal(bad.length, 4);
  assert.deepEqual(bad.map((e) => e.line), [3, 4, 5, 6]);
  const maxOk = parseSerialCsv(`serial\n${"X".repeat(64)}\n`, 1);
  assert.equal(maxOk.errors.length, 0);
});

test("intra-file duplicates (case-insensitive) -> DUPLICATE_IN_CSV listing lines", () => {
  const r = parseSerialCsv("serial\nA1\nB2\na1\nC3\nA1\n", 5);
  const d = r.errors.filter((e) => e.code === "DUPLICATE_IN_CSV");
  assert.equal(d.length, 1);
  assert.equal(d[0].serial, "A1");
  assert.deepEqual(d[0].lines, [2, 4, 6]);
});

test("count bounds: empty file and > 5000", () => {
  assert.ok(codes(parseSerialCsv("", 10)).includes("COUNT_OUT_OF_RANGE"));
  assert.ok(codes(parseSerialCsv("serial\n", 10)).includes("COUNT_OUT_OF_RANGE"));
  const big = parseSerialCsv(gen(5001).join("\n"), 1);
  assert.ok(codes(big).includes("COUNT_OUT_OF_RANGE"));
  const exact = parseSerialCsv(gen(5000).join("\n"), 100);
  assert.ok(!codes(exact).includes("COUNT_OUT_OF_RANGE"));
});

test("divisibility by cartonSize -> NOT_DIVISIBLE", () => {
  assert.ok(codes(parseSerialCsv(gen(15).join("\n"), 10)).includes("NOT_DIVISIBLE"));
  assert.equal(parseSerialCsv(gen(20).join("\n"), 10).errors.length, 0);
});

test("more than 50 cartons -> TOO_MANY_CARTONS", () => {
  assert.ok(codes(parseSerialCsv(gen(510).join("\n"), 10)).includes("TOO_MANY_CARTONS")); // 51 cartons
  assert.ok(!codes(parseSerialCsv(gen(500).join("\n"), 10)).includes("TOO_MANY_CARTONS")); // 50 cartons
});

test("serials are returned in file order", () => {
  const r = parseSerialCsv("serial\nZ9\nA1\nM5\n", 3);
  assert.deepEqual(r.serials, ["Z9", "A1", "M5"]);
});
