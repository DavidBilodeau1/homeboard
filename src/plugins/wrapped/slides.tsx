import React, { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { Translate } from '../../i18n'
import { fmtDay, fmtDegrees, fmtMonthName, fmtNumber, fmtWeekday } from './recapYear'
import type { Recap } from './types'

export interface Slide {
  id: string
  /** background theme, a `wr-theme-*` class */
  theme: string
  content: ReactNode
}

const COUNT_MS = 1100
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** A number that counts up from zero when its slide appears. */
export function CountUp({ value, locale }: { value: number; locale: string }) {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0))
  useEffect(() => {
    if (reducedMotion()) return setShown(value)
    let frame = 0
    const start = performance.now()
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / COUNT_MS)
      setShown(Math.round(value * (1 - (1 - progress) ** 3)))
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return <>{fmtNumber(shown, locale)}</>
}

/** Children appear one after another, by `order`. */
function In({ order = 0, className = '', as: Tag = 'div', children }: { order?: number; className?: string; as?: 'div' | 'li'; children: ReactNode }) {
  return <Tag className={`wr-in ${className}`} style={{ '--d': `${0.15 + order * 0.25}s` } as CSSProperties}>{children}</Tag>
}

function Bars({ values, highlight, labels }: { values: number[]; highlight: number; labels: string[] }) {
  const max = Math.max(1, ...values)
  return (
    <div className="wr-bars">
      {values.map((value, i) => (
        <div key={i} className={`wr-bar${i === highlight ? ' on' : ''}`}>
          <span style={{ height: `${Math.max(4, (value / max) * 100)}%`, animationDelay: `${0.5 + i * 0.05}s` }} />
          <small>{labels[i]}</small>
        </div>
      ))}
    </div>
  )
}

const initial = (text: string) => text.slice(0, 1).toUpperCase()

/** The slides a recap can fill, in story order; a section without data has none. */
export function buildSlides(recap: Recap, t: Translate, locale: string): Slide[] {
  const { year, calendar, photos, outdoor, meals } = recap
  const month = (m: number) => fmtMonthName(m, locale)
  const slides: Slide[] = [{
    id: 'intro',
    theme: 'intro',
    content: (
      <>
        <In><p className="wr-kicker">{t('wrapped.slide.intro.kicker')}</p></In>
        <In order={1}><h1 className="wr-huge">{year}</h1></In>
        <In order={2}><p className="wr-lead">{t('wrapped.slide.intro.lead')}</p></In>
        <In order={4}><p className="wr-hint">{t('wrapped.slide.intro.hint')}</p></In>
      </>
    ),
  }]

  if (calendar) {
    slides.push({
      id: 'calendar',
      theme: 'calendar',
      content: (
        <>
          <In><p className="wr-kicker">{t('wrapped.slide.calendar.kicker')}</p></In>
          <In order={1}><p className="wr-big"><CountUp value={calendar.total} locale={locale} /></p></In>
          <In order={1}><p className="wr-label">{t('wrapped.slide.calendar.label', { count: calendar.total })}</p></In>
          <In order={2}><Bars values={calendar.months} highlight={calendar.busiestMonth} labels={calendar.months.map((_, m) => initial(month(m)))} /></In>
          <In order={3}>
            <p className="wr-note">{t('wrapped.slide.calendar.month', { month: month(calendar.busiestMonth), count: calendar.months[calendar.busiestMonth] })}</p>
          </In>
        </>
      ),
    }, {
      id: 'weekday',
      theme: 'weekday',
      content: (
        <>
          <In><p className="wr-kicker">{t('wrapped.slide.weekday.kicker')}</p></In>
          <In order={1}><p className="wr-title">{fmtWeekday(calendar.busiestWeekday, locale)}</p></In>
          <In order={2}>
            <Bars values={calendar.weekdays} highlight={calendar.busiestWeekday} labels={calendar.weekdays.map((_, w) => initial(fmtWeekday(w, locale)))} />
          </In>
          <In order={3}>
            <p className="wr-note">{t('wrapped.slide.weekday.record', { day: fmtDay(calendar.busiestDay.day, locale), count: calendar.busiestDay.count })}</p>
          </In>
        </>
      ),
    })
    if (calendar.top.length >= 3) {
      slides.push({
        id: 'top',
        theme: 'top',
        content: (
          <>
            <In><p className="wr-kicker">{t('wrapped.slide.top.kicker')}</p></In>
            <In order={1}><p className="wr-title wr-title-sm">{t('wrapped.slide.top.title', { count: calendar.top.length })}</p></In>
            <ol className="wr-rank">
              {calendar.top.map((entry, i) => (
                <In key={entry.title} as="li" order={2 + i * 0.5} className="wr-rank-row">
                  <b>{i + 1}</b>
                  <span>{entry.title}</span>
                  <small>{t('wrapped.times', { count: entry.count })}</small>
                </In>
              ))}
            </ol>
          </>
        ),
      })
    }
    if (calendar.trips.length) {
      slides.push({
        id: 'trips',
        theme: 'trips',
        content: (
          <>
            <In><p className="wr-kicker">{t('wrapped.slide.trips.kicker')}</p></In>
            <In order={1}><p className="wr-title wr-title-sm">{t('wrapped.slide.trips.title')}</p></In>
            {calendar.trips.map((trip, i) => (
              <In key={`${trip.title}${trip.start}`} order={2 + i * 0.6} className="wr-trip">
                <span>{trip.title}</span>
                <small>{t('wrapped.slide.trips.days', { count: trip.days, date: fmtDay(trip.start, locale) })}</small>
              </In>
            ))}
          </>
        ),
      })
    }
  }

  if (photos) {
    slides.push({
      id: 'photos',
      theme: 'photos',
      content: (
        <>
          <In><p className="wr-kicker">{t('wrapped.slide.photos.kicker')}</p></In>
          <In order={1}><p className="wr-big"><CountUp value={photos.total} locale={locale} /></p></In>
          <In order={1}><p className="wr-label">{t('wrapped.slide.photos.label', { count: photos.total })}</p></In>
          <In order={2}><p className="wr-note">{t('wrapped.slide.photos.days', { count: photos.days, month: month(photos.busiestMonth) })}</p></In>
          {photos.cities.count > 1 && (
            <In order={3}><p className="wr-note">{t('wrapped.slide.photos.cities', { count: photos.cities.count, top: photos.cities.top.join(', ') })}</p></In>
          )}
        </>
      ),
    })
    if (photos.busiestDay.urls.length) {
      slides.push({
        id: 'photoDay',
        theme: 'photoDay',
        content: (
          <>
            <In><p className="wr-kicker">{t('wrapped.slide.photoDay.kicker')}</p></In>
            <In order={1}><p className="wr-title wr-title-sm">{fmtDay(photos.busiestDay.day, locale)}</p></In>
            <div className="wr-mosaic">
              {photos.busiestDay.urls.map((url, i) => (
                <In key={`${url}${i}`} order={1.5 + i * 0.3} className="wr-mosaic-tile"><img src={url} alt="" draggable={false} /></In>
              ))}
            </div>
            <In order={4}><p className="wr-note">{t('wrapped.slide.photoDay.note', { count: photos.busiestDay.count })}</p></In>
          </>
        ),
      })
    }
  }

  if (outdoor) {
    const { temperature, pool, air } = outdoor
    const rows: { key: string; label: string; value: string; detail: string }[] = []
    if (temperature?.hottest) rows.push({ key: 'hot', label: t('wrapped.slide.outdoor.hottest'), value: fmtDegrees(temperature.hottest.value, locale), detail: fmtDay(temperature.hottest.day, locale) })
    if (temperature?.coldest) rows.push({ key: 'cold', label: t('wrapped.slide.outdoor.coldest'), value: fmtDegrees(temperature.coldest.value, locale), detail: fmtDay(temperature.coldest.day, locale) })
    if (pool?.warmest) rows.push({ key: 'pool', label: t('wrapped.slide.outdoor.pool'), value: fmtDegrees(pool.warmest.value, locale), detail: fmtDay(pool.warmest.day, locale) })
    if (air) {
      rows.push({
        key: 'air',
        label: t('wrapped.slide.outdoor.air', { threshold: air.threshold }),
        value: t('wrapped.days', { count: air.badDays }),
        detail: air.worst ? t('wrapped.slide.outdoor.worst', { value: fmtNumber(air.worst.value, locale), day: fmtDay(air.worst.day, locale) }) : '',
      })
    }
    slides.push({
      id: 'outdoor',
      theme: 'outdoor',
      content: (
        <>
          <In><p className="wr-kicker">{t('wrapped.slide.outdoor.kicker')}</p></In>
          <In order={0.5}><p className="wr-small">{t('wrapped.slide.outdoor.since', { day: fmtDay(outdoor.from, locale) })}</p></In>
          {rows.map((row, i) => (
            <In key={row.key} order={1 + i * 0.6} className="wr-stat">
              <small>{row.label}</small>
              <b>{row.value}</b>
              {row.detail && <span>{row.detail}</span>}
            </In>
          ))}
        </>
      ),
    })
  }

  if (meals) {
    slides.push({
      id: 'meals',
      theme: 'meals',
      content: (
        <>
          <In><p className="wr-kicker">{t('wrapped.slide.meals.kicker')}</p></In>
          <In order={1}><p className="wr-big"><CountUp value={meals.total} locale={locale} /></p></In>
          <In order={1}><p className="wr-label">{t('wrapped.slide.meals.label', { count: meals.total, day: fmtDay(meals.from, locale) })}</p></In>
          <In order={2}><p className="wr-note">{t('wrapped.slide.meals.distinct', { count: meals.distinct })}</p></In>
          {meals.top.length > 0 && (
            <ol className="wr-rank">
              {meals.top.map((meal, i) => (
                <In key={meal.name} as="li" order={3 + i * 0.5} className="wr-rank-row">
                  <b>{i + 1}</b>
                  <span>{meal.name}</span>
                  <small>{t('wrapped.times', { count: meal.count })}</small>
                </In>
              ))}
            </ol>
          )}
        </>
      ),
    })
  }

  return slides
}

/** The outro's headline numbers, also drawn on the shared image. */
export function recapHighlights(recap: Recap, t: Translate, locale: string): { value: string; label: string }[] {
  const highlights: { value: string; label: string }[] = []
  if (recap.calendar) highlights.push({ value: fmtNumber(recap.calendar.total, locale), label: t('wrapped.outro.events', { count: recap.calendar.total }) })
  if (recap.photos) highlights.push({ value: fmtNumber(recap.photos.total, locale), label: t('wrapped.outro.photos', { count: recap.photos.total }) })
  if (recap.meals) highlights.push({ value: fmtNumber(recap.meals.total, locale), label: t('wrapped.outro.meals', { count: recap.meals.total }) })
  const hottest = recap.outdoor?.temperature?.hottest
  if (hottest) highlights.push({ value: fmtDegrees(hottest.value, locale), label: t('wrapped.outro.hottest') })
  return highlights
}
