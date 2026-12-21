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
  if (!/^(?:\d{6}|\d{8})$/.test(bin)) throw Error("Укажите BIN из 6 или 8 цифр.");
  if (!Number.isInteger(length) || length < 12 || length > 19)
    throw Error("Длина номера должна быть от 12 до 19 цифр.");
  return 10 ** (length - bin.length - 1);
}

function createBatch(bin, length, count) {
  const capacity = numberSpace(bin, length);
  if (!Number.isSafeInteger(count) || count < 1 || count > capacity)
    throw Error(`Укажите от 1 до ${capacity.toLocaleString("ru-RU")} уникальных номеров.`);
  const width = length - bin.length - 1;
  // A stride coprime to 10 visits every suffix once before repeating.
  const start = Math.floor(Math.random() * capacity);
  let stride = Math.floor(Math.random() * capacity);
  while (stride % 2 === 0 || stride % 5 === 0) stride++;
  return {
    count,
    slice(offset, size) {
      // Only the random-access multiplication may exceed Number.MAX_SAFE_INTEGER.
      let suffix = Number((BigInt(start) + BigInt(offset) * BigInt(stride)) % BigInt(capacity));
      const lines = [];
      for (let i = offset; i < Math.min(offset + size, count); i++) {
        const body = bin + String(suffix).padStart(width, "0");
        lines.push(body + checkDigit(body));
        suffix = (suffix + stride) % capacity;
      }
      return lines;
    }
  };
}
