const CROP_SIZE = 256
const JPEG_QUALITY = 0.85
const BACKGROUND = '#ffffff'

const PICTURE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])

interface LoadedImage {
  source: CanvasImageSource
  width: number
  height: number
  release: () => void
}

async function loadImage(file: File): Promise<LoadedImage> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() }
  }

  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('The image could not be read.'))
      element.src = url
    })
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

/**
 * Centre-crops a picture to a 256 × 256 square on white and returns a JPEG (quality 0.85). Rejects when the browser
 * cannot read the file as an image.
 */
export async function cropPicture(file: File): Promise<Blob> {
  if (file.type && !PICTURE_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Unsupported picture type.')
  }
  const image = await loadImage(file)
  try {
    if (image.width <= 0 || image.height <= 0) throw new Error('The image has no size.')
    const canvas = document.createElement('canvas')
    canvas.width = CROP_SIZE
    canvas.height = CROP_SIZE
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Drawing pictures is not available in this browser.')

    context.fillStyle = BACKGROUND
    context.fillRect(0, 0, CROP_SIZE, CROP_SIZE)

    const side = Math.min(image.width, image.height)
    const sx = (image.width - side) / 2
    const sy = (image.height - side) / 2
    context.drawImage(image.source, sx, sy, side, side, 0, 0, CROP_SIZE, CROP_SIZE)

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
    if (!blob) throw new Error('The picture could not be prepared.')
    return blob
  } finally {
    image.release()
  }
}
