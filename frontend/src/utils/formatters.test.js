import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatCurrency,
  formatUnitPrice,
  formatNumber,
  formatDate,
  formatDateTime,
  formatDateOuTraco,
  formatDateTimeOuTraco,
  formatMoneyOuTraco,
  lastMonthsIsoRange,
} from "./formatters.js";

test("formatCurrency e formatNumber tratam nulos", () => {
  assert.equal(formatCurrency(null), "R$ 0,00");
  assert.match(formatCurrency(10.5), /R\$/);
  assert.equal(formatNumber(null), "0");
  assert.equal(formatNumber(1500), "1.500");
});

test("formatUnitPrice preserva até 4 casas (combustível)", () => {
  assert.equal(formatUnitPrice(null), "—");
  assert.match(formatUnitPrice(5.899), /5,899/);
  assert.match(formatUnitPrice(6.1997), /6,1997/);
  assert.match(formatUnitPrice(10), /10,00/);
});

test("formatDate não atrasa DATE UTC em um dia", () => {
  assert.equal(formatDate("2026-12-16"), "16/12/2026");
  assert.equal(formatDate("2026-12-16T00:00:00.000Z"), "16/12/2026");
});

test("formatDateTime inclui hora", () => {
  const formatted = formatDateTime("2026-07-01T15:30:00-03:00");
  assert.match(formatted, /01\/07\/2026/);
  assert.match(formatted, /15:30/);
});

test("lastMonthsIsoRange cobre N meses até a data local", () => {
  const range = lastMonthsIsoRange(6, new Date(2026, 8, 8));
  assert.equal(range.startDate, "2026-04-01");
  assert.equal(range.endDate, "2026-09-08");
});

test("formatMoneyOuTraco: traço sem valor e moeda com valor", () => {
  assert.equal(formatMoneyOuTraco(null), "—");
  assert.equal(formatMoneyOuTraco(""), "—");
  assert.equal(formatMoneyOuTraco("1234.5").replace(/\s/g, " "), "R$ 1.234,50");
});

test("formatDateOuTraco: data sem hora não volta um dia", () => {
  assert.equal(formatDateOuTraco("2026-12-20T00:00:00.000Z"), "20/12/2026");
  assert.equal(formatDateOuTraco("2026-12-20"), "20/12/2026");
  assert.equal(formatDateOuTraco(null), "—");
});

test("formatDateTimeOuTraco: horário de Brasília", () => {
  assert.match(formatDateTimeOuTraco("2026-12-20T15:30:00.000Z"), /^20\/12\/2026,? 12:30$/);
  assert.equal(formatDateTimeOuTraco(""), "—");
});
