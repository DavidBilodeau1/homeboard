import React, { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { CloseIcon } from '../../icons'
import { useStore } from '../../store'
import { shareCard } from './share'
import { buildSlides, recapHighlights, type Slide } from './slides'
import { useRecap } from './useRecap'

const SLIDE_MS = 7000
/** Holding longer than this pauses instead of moving on. */
const HOLD_MS = 220
const SWIPE_CLOSE_PX = 90

interface Props {
  year: number
  onClose: () => void
  /** shown on the last slide when the story was opened from the header chip */
  onHideChip?: () => void
  /** skip the server's hour-long cache, for a preview right after changing settings */
  fresh?: boolean
}

/** The year's recap as full-screen stories: tap right or left, hold to pause, swipe down to close. */
export function WrappedStory({ year, onClose, onHideChip, fresh = false }: Props) {
  const { t, locale } = useStore()
  const { recap, error } = useRecap(year, fresh)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [sharing, setSharing] = useState(false)
  const press = useRef<{ x: number; y: number; held: boolean; timer: number } | null>(null)
  const frame = useRef<HTMLDivElement>(null)

  const slides = useMemo<Slide[]>(() => {
    if (!recap) return []
    const story = buildSlides(recap, t, locale)
    const highlights = recapHighlights(recap, t, locale)
    const favourite = recap.calendar?.top[0]?.title
    const share = async () => {
      setSharing(true)
      await shareCard({ year, title: t('wrapped.share.title'), highlights, footer: favourite && t('wrapped.outro.favourite', { title: favourite }) })
      setSharing(false)
    }
    story.push({
      id: 'outro',
      theme: 'outro',
      content: (
        <>
          <p className="wr-kicker wr-in">{t('wrapped.outro.kicker', { year })}</p>
          {highlights.length ? (
            <div className="wr-card wr-in" style={{ '--d': '0.3s' } as React.CSSProperties}>
              {highlights.map(({ value, label }) => (
                <div key={label} className="wr-card-stat"><b>{value}</b><small>{label}</small></div>
              ))}
              {favourite && <p className="wr-card-foot">{t('wrapped.outro.favourite', { title: favourite })}</p>}
            </div>
          ) : (
            <p className="wr-lead wr-in">{t('wrapped.outro.empty')}</p>
          )}
          <div className="wr-actions wr-in" style={{ '--d': '0.8s' } as React.CSSProperties}>
            {highlights.length > 0 && <button className="wr-btn wr-btn-main" disabled={sharing} onClick={share}>{t('wrapped.outro.share')}</button>}
            <button className="wr-btn" onClick={() => setIndex(0)}>{t('wrapped.outro.replay')}</button>
            {onHideChip && <button className="wr-btn wr-btn-quiet" onClick={onHideChip}>{t('wrapped.outro.hideChip')}</button>}
          </div>
        </>
      ),
    })
    return story
  }, [recap, t, locale, year, sharing, onHideChip])

  const last = slides.length - 1
  const next = useCallback(() => setIndex((i) => Math.min(i + 1, Math.max(last, 0))), [last])
  const prev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') next()
      else if (e.key === 'ArrowLeft') prev()
      else if (e.key === ' ') setPaused((p) => !p)
    }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose, next, prev])

  const release = () => {
    if (press.current) clearTimeout(press.current.timer)
    press.current = null
    setPaused(false)
  }

  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    const timer = window.setTimeout(() => {
      if (press.current) press.current.held = true
      setPaused(true)
    }, HOLD_MS)
    press.current = { x: e.clientX, y: e.clientY, held: false, timer }
  }

  const onPointerUp = (e: PointerEvent) => {
    const start = press.current
    release()
    if (!start) return
    if (e.clientY - start.y > SWIPE_CLOSE_PX) return onClose()
    if (start.held) return
    const rect = frame.current?.getBoundingClientRect()
    if (rect && e.clientX - rect.left < rect.width / 3) prev()
    else next()
  }

  const slide = slides[index]
  return createPortal(
    <div className="wr-overlay" role="dialog" aria-modal="true" aria-label={t('wrapped.share.title')}>
      <div ref={frame} className={`wr-frame wr-theme-${slide?.theme ?? 'intro'}`}
        onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={release}>
        <div className="wr-progress">
          {(slides.length ? slides : [null]).map((_, i) => (
            <span key={i} className={i < index ? 'done' : ''}>
              {i === index && slides.length > 0 && (
                <i key={index} className={i === last ? 'last' : ''} style={{ animationDuration: `${SLIDE_MS}ms`, animationPlayState: paused ? 'paused' : 'running' }}
                  onAnimationEnd={() => i !== last && next()} />
              )}
            </span>
          ))}
        </div>
        <button className="wr-close" aria-label={t('wrapped.close')} onClick={onClose}><CloseIcon size={22} /></button>
        <div className="wr-slide" key={slide?.id ?? 'loading'}>
          {slide?.content ?? (
            <p className="wr-lead wr-loading">{error ? t('wrapped.error', { error }) : t('wrapped.loading', { year })}</p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
