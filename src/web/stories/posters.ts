const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 390">
  <rect width="250" height="390" fill="#27405f"/>
  <circle cx="178" cy="92" r="34" fill="#f3e9c6"/>
  <path d="M0 300l70-80 60 50 50-40 70 70v90H0z" fill="#15263b"/>
</svg>`

/** An invented poster with the ratio of 250 by 390. It loads without a request. */
export const POSTER_URL = `data:image/svg+xml,${encodeURIComponent(DRAWING)}`

/** The data of this address is no image, so the browser reports a failed load without a request. */
export const FAILING_POSTER_URL = 'data:image/png;base64,AAAA'

/**
 * Storybook holds a request to this path open, so the image never arrives.
 * The file .storybook/main.ts sets the path.
 */
export const PENDING_IMAGE_PATH = '/pending-image'
