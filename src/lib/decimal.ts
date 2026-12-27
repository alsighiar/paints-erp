import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type DecimalInput = Decimal.Value;

export function toDecimal(value: DecimalInput): Decimal {
  return new Decimal(value);
}

export function addDecimal(left: DecimalInput, right: DecimalInput): Decimal {
  return toDecimal(left).plus(right);
}

export function subtractDecimal(
  left: DecimalInput,
  right: DecimalInput,
): Decimal {
  return toDecimal(left).minus(right);
}

export function multiplyDecimal(
  left: DecimalInput,
  right: DecimalInput,
): Decimal {
  return toDecimal(left).times(right);
}

export function divideDecimal(
  numerator: DecimalInput,
  denominator: DecimalInput,
): Decimal {
  const divisor = toDecimal(denominator);
  if (divisor.isZero()) {
    throw new RangeError("Cannot divide by zero");
  }

  return toDecimal(numerator).dividedBy(divisor);
}

export function roundMoney(value: DecimalInput): Decimal {
  return toDecimal(value).toDecimalPlaces(4);
}

export function roundQuantity(value: DecimalInput): Decimal {
  return toDecimal(value).toDecimalPlaces(6);
}

export function weightedAverageCost(
  currentQuantity: DecimalInput,
  currentUnitCost: DecimalInput,
  incomingQuantity: DecimalInput,
  incomingUnitCost: DecimalInput,
): Decimal {
  const currentQty = toDecimal(currentQuantity);
  const currentCost = toDecimal(currentUnitCost);
  const incomingQty = toDecimal(incomingQuantity);
  const incomingCost = toDecimal(incomingUnitCost);

  if (currentQty.isNegative() || incomingQty.isNegative()) {
    throw new RangeError("Weighted average quantities cannot be negative");
  }
  if (currentCost.isNegative() || incomingCost.isNegative()) {
    throw new RangeError("Weighted average costs cannot be negative");
  }

  const totalQuantity = currentQty.plus(incomingQty);
  if (totalQuantity.isZero()) {
    return new Decimal(0);
  }

  return currentQty
    .times(currentCost)
    .plus(incomingQty.times(incomingCost))
    .dividedBy(totalQuantity);
}
