/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  csvLimit,
  largeCsvLimit,
  assayCsvLimit,
  rasterLimit,
  sizeLabel,
} from "./limits.js";
import { plotDefinitions } from "./plots.js";

const plotKinds = new Set(plotDefinitions.map(([kind]) => kind));
// No signed URL, file ID or host error text should reach the visible error or model context.
export function downloadLimit({ kind, blockProperty }, role) {
  if (kind === "geophysics-raster")
    return {
      ...rasterLimit,
      error: `Each raster file must be at most ${sizeLabel(rasterLimit)}.`,
    };
  if (kind === "3d-scene" && blockProperty)
    return {
      ...largeCsvLimit,
      error: `This block model exceeds ${sizeLabel(largeCsvLimit)}. Export a smaller area or fewer columns.`,
    };
  const limit =
    kind === "3d-scene" && role === "assay"
      ? assayCsvLimit
      : (kind === "3d-scene" && role === "companion") || plotKinds.has(kind)
        ? largeCsvLimit
        : csvLimit;
  return {
    ...limit,
    error: `This CSV exceeds ${sizeLabel(limit)}. Export fewer rows or columns.`,
  };
}
export function decode(bytes) {
  if (!bytes.byteLength) throw Error("The selected file is empty.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error("This file is not valid UTF-8. Check the file format.");
  }
}
// Files reach the widget through OpenAI's signed links, never via a Worker proxy.
export async function readAttachment(
  fileId,
  host,
  fetcher = fetch,
  suppliedUrl,
) {
  return decode(
    await readBytes(fileId, host, fetcher, suppliedUrl, downloadLimit({})),
  );
}
export async function downloadInputs(attachment, host, fetcher = fetch) {
  // Keep geometry first, followed by the optional survey, then the assay table.
  const read = ({ fileId, downloadUrl }, role) =>
    readBytes(
      fileId,
      host,
      fetcher,
      downloadUrl,
      downloadLimit(attachment.options, role),
    );
  const files = [read(attachment)];
  if (attachment.companion) files.push(read(attachment.companion, "companion"));
  if (attachment.assay) files.push(read(attachment.assay, "assay"));
  return Promise.all(files);
}
async function readBytes(fileId, host, fetcher, suppliedUrl, limit) {
  if (suppliedUrl) {
    try {
      return await downloadFile(suppliedUrl, fetcher, limit);
    } catch (error) {
      if (![401, 403].includes(error.status) || !host?.getFileDownloadUrl)
        throw error;
    }
  }
  // Refresh expired links and support older tool results containing only an ID.

  if (!host?.getFileDownloadUrl)
    throw Error("ChatGPT file access is unavailable in this view.");
  let link, timer;
  try {
    link = await Promise.race([
      host.getFileDownloadUrl({ fileId }),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new DOMException("", "TimeoutError")),
          12000,
        );
      }),
    ]);
  } catch (error) {
    if (error?.name === "TimeoutError")
      throw Error("ChatGPT file access timed out.");
    throw Error("ChatGPT could not provide a fresh attachment link.");
  } finally {
    clearTimeout(timer);
  }
  return downloadFile(link, fetcher, limit);
}
async function downloadFile(link, fetcher, limit) {
  let u;
  try {
    u = new URL(
      typeof link === "string"
        ? link
        : (link?.downloadUrl ?? link?.download_url),
    );
  } catch {
    throw Error("ChatGPT did not return a usable file link.");
  }
  const trustedHost =
    /(^|\.)oaiusercontent\.com$/.test(u.hostname) ||
    (u.hostname === "chatgpt.com" && u.pathname.startsWith("/backend-api/"));
  const localBlob =
    u.protocol === "blob:" &&
    u.origin !== "null" &&
    u.origin === globalThis.location?.origin;
  if (
    !localBlob &&
    (!trustedHost ||
      u.protocol !== "https:" ||
      u.port ||
      u.username ||
      u.password)
  )
    throw Error("The attachment link uses an unsupported download host.");
  let response;
  try {
    response = await fetcher(u, {
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: AbortSignal.timeout(limit.timeout ?? 12000),
    });
  } catch (error) {
    throw Error(
      error?.name === "TimeoutError"
        ? "The attachment download timed out."
        : "The widget could not reach the attachment. The download may be blocked by the browser or sandbox.",
    );
  }
  if (!response.ok) {
    const error = Error(
      "The attachment download returned HTTP " + response.status + ".",
    );
    error.status = response.status;
    throw error;
  }
  if (response.headers.get("content-type")?.startsWith("text/html"))
    throw Error(
      "The attachment link returned a web page instead of file data.",
    );
  if (!response.body) throw Error("The attachment response was empty.");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    let chunk;
    try {
      chunk = await reader.read();
    } catch {
      throw Error("The attachment download was interrupted.");
    }
    if (chunk.done) break;
    if (size + chunk.value.length > limit.bytes) {
      await reader.cancel().catch(() => {});
      throw Error(limit.error);
    }
    chunks.push(chunk.value);
    size += chunk.value.length;
  }
  if (!size) throw Error("The selected file is empty.");
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.length;
  }
  return buffer;
}
