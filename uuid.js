function generateUUID(version) {
  const random = crypto.randomUUID();
  if (version === 4) return random;
  // RFC 9562: 48 timestamp bits, version 7, and the same variant and
  // 74 remaining random bits as the suffix of a v4 UUID.
  const ms = Date.now().toString(16).padStart(12, "0");
  return `${ms.slice(0, 8)}-${ms.slice(8)}-7${random.slice(15)}`;
}

function validateUUID(number, version) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(number))
    return {number, valid:false, reason:"неверный формат UUID"};
  if (number[14] !== String(version))
    return {number, valid:false, reason:`ожидается UUID v${version}`};
  if (!/[89ab]/i.test(number[19]))
    return {number, valid:false, reason:"неверный вариант UUID"};
  const row = {number, valid:true};
  if (version === 7) {
    const ms = parseInt(number.slice(0, 8) + number.slice(9, 13), 16);
    row.timestamp = new Date(ms).toISOString();
  }
  return row;
}
