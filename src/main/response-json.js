// Bound the decoded bytes even for compressed or chunked provider responses.
const MAX_RESPONSE_BYTES = 1024 * 1024;

async function readResponseJson(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) throw new Error("Response too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
}

module.exports = { readResponseJson };
