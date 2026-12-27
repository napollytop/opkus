import { describe, expect, test } from "bun:test";
import {
  calculateRemaining,
  PembayaranError,
  preparePayment,
} from "../../src/services/pembayaran.service";

describe("offline payment validation", () => {
  test("calculates cash change on the server", () => {
    expect(
      preparePayment({
        nominal: 25_000,
        metode: "TUNAI",
        uang_diterima: 50_000,
      }),
    ).toEqual({
      nominal: 25_000,
      metode: "TUNAI",
      uangDiterima: 50_000,
      kembalian: 25_000,
    });
  });

  test("rejects insufficient cash and overpayment", () => {
    expect(() =>
      preparePayment({
        nominal: 25_000,
        metode: "TUNAI",
        uang_diterima: 20_000,
      }),
    ).toThrow(PembayaranError);

    expect(() => calculateRemaining(25_000, 30_000)).toThrow(PembayaranError);
  });

  test("rejects fractional rupiah and cash tender for QRIS", () => {
    expect(() =>
      preparePayment({
        nominal: 10_000.5,
        metode: "QRIS",
      }),
    ).toThrow(PembayaranError);

    expect(() =>
      preparePayment({
        nominal: 10_000,
        metode: "QRIS",
        uang_diterima: 10_000,
      }),
    ).toThrow(PembayaranError);
  });

  test("allows partial settlement without making the balance negative", () => {
    expect(calculateRemaining(25_000, 10_000)).toBe(15_000);
  });
});
