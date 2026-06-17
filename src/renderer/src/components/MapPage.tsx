import type { ReactNode, PointerEventHandler } from 'react';
import { Clock3 } from 'lucide-react';
import { type DisplayLanguage, formatMapName, type RotationEntry } from '../../../shared/mapRotation';

type MapPageCopy = {
  currentMap: string;
  noMapData: string;
  loading: string;
  nextMap: string;
  waitingData: string;
  startsAt: (time: string) => string;
};

type MapPageProps = {
  currentMapClass: string;
  nextMapClass: string;
  transitionNextMapClass: string;
  transitionCurrentMapClass: string;
  current?: RotationEntry;
  next?: RotationEntry;
  transitionNext?: RotationEntry;
  transitionCurrent?: RotationEntry;
  rotationError: string | null;
  language: DisplayLanguage;
  showExpandedChrome: boolean;
  isActive: boolean;
  copy: MapPageCopy;
  countdown: ReactNode;
  onCurrentPanelPointerDown: PointerEventHandler<HTMLElement>;
  onCurrentPanelPointerMove: PointerEventHandler<HTMLElement>;
  onCurrentPanelPointerUp: PointerEventHandler<HTMLElement>;
  onCurrentPanelPointerCancel: PointerEventHandler<HTMLElement>;
  onCurrentPanelDoubleClick: () => void;
};

export function MapPage({
  currentMapClass,
  nextMapClass,
  transitionNextMapClass,
  transitionCurrentMapClass,
  current,
  next,
  transitionNext,
  transitionCurrent,
  rotationError,
  language,
  showExpandedChrome,
  isActive,
  copy,
  countdown,
  onCurrentPanelPointerDown,
  onCurrentPanelPointerMove,
  onCurrentPanelPointerUp,
  onCurrentPanelPointerCancel,
  onCurrentPanelDoubleClick
}: MapPageProps): JSX.Element {
  const previewEntry = transitionNext ?? next;
  const previewMapClass = transitionNext ? transitionNextMapClass : nextMapClass;

  return (
    <section className={`page-panel map-page ${isActive ? 'active' : ''}`}>
      <div className={`map-stack ${showExpandedChrome ? 'expanded' : 'compact'}`} data-map-stack>
        <section
          className={`current-panel ${currentMapClass}`}
          aria-live="polite"
          data-map-current-card
          onPointerDown={onCurrentPanelPointerDown}
          onPointerMove={onCurrentPanelPointerMove}
          onPointerUp={onCurrentPanelPointerUp}
          onPointerCancel={onCurrentPanelPointerCancel}
          onDoubleClick={onCurrentPanelDoubleClick}
        >
          {!showExpandedChrome && transitionCurrent && (
            <div
              className={`compact-transition-bg ${transitionCurrentMapClass}`}
              data-map-compact-transition-bg
              aria-hidden="true"
            />
          )}
          <div className="current-copy">
            <div className="current-copy-content" data-map-current-copy>
              <div className="section-label">{copy.currentMap}</div>
              <h1>{current ? formatMapName(current.map, language) : rotationError ? copy.noMapData : copy.loading}</h1>
              {showExpandedChrome && (
                <div className="time-row">
                  <Clock3 size={15} />
                  <span>{current ? `${current.start} - ${current.end}` : rotationError ?? '--:-- - --:--'}</span>
                </div>
              )}
            </div>
            {!showExpandedChrome && transitionCurrent && (
              <div className="compact-transition-copy" data-map-compact-transition-copy aria-hidden="true">
                <div className="section-label">{copy.currentMap}</div>
                <h1>{formatMapName(transitionCurrent.map, language)}</h1>
              </div>
            )}
          </div>
          {countdown}
        </section>

        {showExpandedChrome && previewEntry && (
          <section
            className={`stack-preview-card ${previewMapClass}`}
            data-map-preview-card
          >
            <div className="stack-preview-copy" data-map-preview-copy>
              <div className="stack-preview-inline">
                <div className="section-label">{copy.nextMap}</div>
                <strong>{formatMapName(previewEntry.map, language)}</strong>
              </div>
              <div className="stack-preview-meta">
                <Clock3 size={13} />
                <span>{copy.startsAt(previewEntry.start)}</span>
              </div>
            </div>
          </section>
        )}

        {showExpandedChrome && transitionCurrent && (
          <section
            className={`stack-transition-layer ${transitionCurrentMapClass}`}
            data-map-transition-layer
            aria-hidden="true"
          >
            <div className="stack-transition-scrim" data-map-transition-scrim />
            <div className="current-copy stack-transition-copy" data-map-transition-copy>
              <div className="section-label">{copy.currentMap}</div>
              <h1>{formatMapName(transitionCurrent.map, language)}</h1>
              <div className="time-row">
                <Clock3 size={15} />
                <span>{`${transitionCurrent.start} - ${transitionCurrent.end}`}</span>
              </div>
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
