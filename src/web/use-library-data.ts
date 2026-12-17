import { useEffect, useState } from 'react'
import { sendLibraryRequest, sendMovieDetailRequest, sendSeriesDetailRequest } from './api'
import type { LibraryAnswer, MovieDetail, SeriesDetail } from './api'
import type { RequestResult } from './request-errors'
import type { Route } from './route'

/** The last answer stays when a later request fails. The error text then shows only on a page without an answer. */
type Loaded<Answer> = { answer: Answer | null; errorText: string | null }

const NOTHING: Loaded<never> = { answer: null, errorText: null }

function applyResult<Answer>(current: Loaded<Answer>, result: RequestResult<Answer>): Loaded<Answer> {
  return 'answer' in result ? { answer: result.answer, errorText: null } : { ...current, errorText: result.errorText }
}

/**
 * The answers of the Library page and of a detail page of a series or a movie. The page asks again with each new
 * state answer, so a tile and a strip show the same episodes as the main page.
 */
export function useLibraryData(route: Route, answerNumber: number) {
  const [library, setLibrary] = useState<Loaded<LibraryAnswer>>(NOTHING)
  const [detail, setDetail] = useState<Loaded<SeriesDetail> & { seriesId: number | null }>({
    ...NOTHING,
    seriesId: null,
  })
  const [movieDetail, setMovieDetail] = useState<Loaded<MovieDetail> & { movieId: number | null }>({
    ...NOTHING,
    movieId: null,
  })
  const [reloadCount, setReloadCount] = useState(0)
  const [isReloading, setIsReloading] = useState(false)
  const isLibrary = route.page === 'library'
  const seriesId = route.page === 'seriesDetail' ? route.seriesId : null
  const movieId = route.page === 'movieDetail' ? route.movieId : null

  useEffect(() => {
    let isCurrent = true
    const end = () => setIsReloading(false)
    if (isLibrary) {
      void sendLibraryRequest().then((result) => {
        if (isCurrent) setLibrary((current) => applyResult(current, result))
        end()
      })
    }
    if (seriesId !== null) {
      void sendSeriesDetailRequest(seriesId).then((result) => {
        end()
        if (!isCurrent) return
        setDetail((current) => {
          const ofSeries = current.seriesId === seriesId ? current : NOTHING
          return { ...applyResult(ofSeries, result), seriesId }
        })
      })
    }
    if (movieId !== null) {
      void sendMovieDetailRequest(movieId).then((result) => {
        end()
        if (!isCurrent) return
        setMovieDetail((current) => {
          const ofMovie = current.movieId === movieId ? current : NOTHING
          return { ...applyResult(ofMovie, result), movieId }
        })
      })
    }
    return () => {
      isCurrent = false
    }
  }, [isLibrary, seriesId, movieId, answerNumber, reloadCount])

  // The answer and the error of another series never show, also not for the time of the first request.
  const shownDetail: Loaded<SeriesDetail> = detail.seriesId === seriesId ? detail : NOTHING
  const shownMovieDetail: Loaded<MovieDetail> = movieDetail.movieId === movieId ? movieDetail : NOTHING

  return {
    library,
    detail: shownDetail,
    movieDetail: shownMovieDetail,
    isReloading,
    reload: () => {
      setIsReloading(true)
      setReloadCount((count) => count + 1)
    },
    /** Shows a change of a monitored season at once. The next answer replaces it. */
    setSeasonMonitored: (seasonNumber: number, isMonitored: boolean) =>
      setDetail((current) => {
        if (current.answer === null) return current
        const strips = current.answer.strips.map((strip) =>
          strip.seasonNumber === seasonNumber ? { ...strip, isMonitored } : strip,
        )
        return { ...current, answer: { ...current.answer, strips } }
      }),
  }
}
