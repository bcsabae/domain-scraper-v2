const TAX_CHECK_WEIGHTS = [9, 7, 3, 1, 9, 7, 3];
const TAX_AREA_CODES = ['02', '03', '05', '07', '08', '09', '13', '14', '17', '20', '41', '42', '43', '44'];
const REG_FORM_LIMITED_COMPANY = '09';

function taxCheckDigit(base) {
  const total = TAX_CHECK_WEIGHTS.reduce((sum, weight, index) => sum + weight * Number(base[index]), 0);
  return String((10 - (total % 10)) % 10);
}

function taxNumber(random) {
  const base = `${random.int(1, 9)}${random.digits(6)}`;
  return `${base}${taxCheckDigit(base)}-2-${random.pick(TAX_AREA_CODES)}`;
}

function regNumber(random) {
  const court = String(random.int(1, 20)).padStart(2, '0');
  return `${court}-${REG_FORM_LIMITED_COMPANY}-${random.int(100000, 999999)}`;
}

function unique(make, taken) {
  for (;;) {
    const value = make();
    if (!taken.has(value)) {
      taken.add(value);
      return value;
    }
  }
}

export function identifierSource(random, takenTaxNumbers, takenRegNumbers) {
  return {
    taxNumber: () => unique(() => taxNumber(random), takenTaxNumbers),
    regNumber: () => unique(() => regNumber(random), takenRegNumbers),
  };
}

export function taxNumberDigits(taxNumberText) {
  return taxNumberText.slice(0, 8);
}
