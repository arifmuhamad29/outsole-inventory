export const TRACKING_IMAGE_API_PREFIX = "/api/images/tracking/"

const ALLOWED_RASTER_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
])

export function isTrackingImageProxyUrl(url?: string | null): boolean {
  return typeof url === "string" && url.startsWith(TRACKING_IMAGE_API_PREFIX)
}

export function buildTrackingImageUrl(
  batchId: string,
  updatedAt?: Date | string | null
): string {
  const basePath = `${TRACKING_IMAGE_API_PREFIX}${encodeURIComponent(batchId)}`
  if (!updatedAt) {
    return basePath
  }

  const timestamp =
    updatedAt instanceof Date
      ? updatedAt.getTime()
      : new Date(updatedAt).getTime()

  if (!Number.isFinite(timestamp)) {
    return basePath
  }

  return `${basePath}?v=${timestamp}`
}

export function resolvePublicTrackingImageUrl(params: {
  batchId: string
  hasImage: boolean
  externalImageUrl?: string | null
  updatedAt?: Date | string | null
}): string | null {
  const external = params.externalImageUrl?.trim()
  if (
    external &&
    (external.startsWith("http://") ||
      external.startsWith("https://") ||
      external.startsWith("/")) &&
    !external.startsWith("data:")
  ) {
    return external
  }

  if (params.hasImage) {
    return buildTrackingImageUrl(params.batchId, params.updatedAt)
  }

  return null
}

export function parseBase64ImageDataUri(
  dataUri: string
): { mimeType: string; buffer: Buffer } | null {
  const trimmed = dataUri.trim()
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(trimmed)
  if (!match) {
    return null
  }

  let mimeType = match[1].toLowerCase()
  if (mimeType === "image/jpg") {
    mimeType = "image/jpeg"
  }

  if (!ALLOWED_RASTER_IMAGE_MIMES.has(mimeType)) {
    return null
  }

  const base64Payload = match[2].replace(/\s+/g, "")
  if (!base64Payload) {
    return null
  }

  const buffer = Buffer.from(base64Payload, "base64")
  if (buffer.length === 0) {
    return null
  }

  return { mimeType, buffer }
}

