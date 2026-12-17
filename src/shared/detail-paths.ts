export const LIBRARY_PATH = '/library'

export function getSeriesDetailPath(seriesId: number): string {
  return `${LIBRARY_PATH}/series/${seriesId}`
}

export function getMovieDetailPath(movieId: number): string {
  return `${LIBRARY_PATH}/movies/${movieId}`
}
