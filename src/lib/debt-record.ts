import {
  debtDetailsSchema,
  debtSchema,
  type ForecastDebt,
} from "./debt-domain";
export function toForecastDebt(d: {
  id: string;
  name: string;
  balancePence: number;
  minimumPence: number;
  aprBasisPoints: number;
  promotionalEndDate: Date | null;
  details: unknown;
  status: string;
  updatedAt: Date;
}): ForecastDebt {
  const details = d.details
    ? debtDetailsSchema.parse(d.details)
    : debtDetailsSchema.parse({
        originalPence: d.balancePence,
        balanceAsOf: d.updatedAt.toISOString().slice(0, 10),
        annualRate: d.aprBasisPoints / 100,
        rateType: d.aprBasisPoints > 0 ? "apr" : "unknown",
        promotionalEnd: d.promotionalEndDate?.toISOString().slice(0, 10),
      });
  return debtSchema.parse({
    id: d.id,
    name: d.name,
    balancePence: d.balancePence,
    scheduledPence: d.minimumPence,
    status: d.status,
    details,
  });
}
