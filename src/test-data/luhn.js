function checkDigit(body) {
  let sum = 0;
  for (let i = body.length - 1; i >= 0; i--) {
    let digit = body.charCodeAt(i) - 48;
    if ((body.length - i) % 2) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return String((10 - sum % 10) % 10);
}

function validateNumber(input) {
  const number = input.replace(/[\s-]/g, "");
  if (!/^\d{2,}$/.test(number)) return {number:input, valid:false, reason:"неверный формат"};
  const valid = checkDigit(number.slice(0, -1)) === number.at(-1);
  return {number, valid, reason:valid ? "" : "контрольная сумма"};
}

function numberSpace(bin, length) {
  if (!Number.isInteger(length) || length < 12 || length > 19)
    throw Error("Длина номера должна быть от 12 до 19 цифр.");
  if (!/^\d+$/.test(bin) || bin.length >= length)
    throw Error(`Введите от 1 до ${length - 1} цифр префикса. Последняя цифра номера — контрольная.`);
  return 10n ** BigInt(length - bin.length - 1);
}

function createBatch(bin, length, count) {
  const capacity = numberSpace(bin, length);
  const limit = Math.min(Number(capacity), Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(count) || count < 1 || count > limit)
    throw Error(`Допустимое количество: от 1 до ${limit.toLocaleString("ru-RU")}.`);
  const width = length - bin.length - 1;
  // A stride coprime to 10 visits every suffix once before repeating.
  const randomSuffix = () => BigInt(Math.floor(Math.random() * Number(capacity)));
  const start = randomSuffix();
  let stride = randomSuffix();
  while (stride % 2n === 0n || stride % 5n === 0n) stride++;
  return {
    count,
    slice(offset, size) {
      let suffix = (start + BigInt(offset) * stride) % capacity;
      const lines = [];
      for (let i = offset; i < Math.min(offset + size, count); i++) {
        const body = width ? bin + String(suffix).padStart(width, "0") : bin;
        lines.push(body + checkDigit(body));
        suffix = (suffix + stride) % capacity;
      }
      return lines;
    }
  };
}
