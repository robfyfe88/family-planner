import { moneySchema } from "./debt-domain";
import { z } from "zod";

/** AER converted to an effective monthly rate; deposits arrive at month end. */
export function forecastSavings(
  openingPence: number,
  annualRate: number,
  months: { month: string; contribution: number }[],
) {
  moneySchema.parse(openingPence);
  z.number().min(0).max(100).parse(annualRate);
  const monthlyRate = Math.pow(1 + annualRate / 100, 1 / 12) - 1;
  let balance = openingPence;
  let contributions = 0;
  let interestTotal = 0;
  const schedule: {
    month: string;
    opening: number;
    contribution: number;
    interest: number;
    closing: number;
  }[] = [];
  for (const { month, contribution } of months) {
    moneySchema.parse(contribution);
    const opening = balance;
    const interest = Math.round(opening * monthlyRate);
    const closing = balance + interest + contribution;
    if (!Number.isSafeInteger(closing)) break;
    balance = closing;
    contributions += contribution;
    interestTotal += interest;
    schedule.push({ month, opening, contribution, interest, closing: balance });
  }
  return {
    complete: schedule.length === months.length,
    openingPence,
    annualRate,
    months: schedule,
    contributions,
    interest: interestTotal,
    closing: balance,
  };
}
