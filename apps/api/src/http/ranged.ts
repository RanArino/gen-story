import type { IncomingMessage, ServerResponse } from "node:http";

/** Sends bytes with Range support, which browsers need to seek in a video. */
export function sendRanged(
  req: IncomingMessage,
  res: ServerResponse,
  data: Buffer,
  extraHeaders: Record<string, string>,
): void {
  const headers = { ...extraHeaders, "accept-ranges": "bytes" };
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    let start = match?.[1] ? Number(match[1]) : 0;
    let end = match?.[2] ? Number(match[2]) : data.length - 1;
    if (match && !match[1] && match[2]) {
      start = Math.max(0, data.length - Number(match[2]));
      end = data.length - 1;
    }
    if (
      !match ||
      (!match[1] && !match[2]) ||
      start > end ||
      start >= data.length
    ) {
      res.writeHead(416, { "content-range": `bytes */${data.length}` });
      res.end();
      return;
    }
    end = Math.min(end, data.length - 1);
    res.writeHead(206, {
      ...headers,
      "content-range": `bytes ${start}-${end}/${data.length}`,
      "content-length": end - start + 1,
    });
    res.end(data.subarray(start, end + 1));
  } else {
    res.writeHead(200, { ...headers, "content-length": data.length });
    res.end(data);
  }
}
