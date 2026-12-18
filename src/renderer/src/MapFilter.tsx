import { Check, ChevronDown, LayoutGrid } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatMapName, type DisplayLanguage } from '../../shared/mapRotation';
import { backgroundClass } from './MapDisplay';
import { copy } from './language';
import './mapFilter.css';

export function MapFilter({ maps, value, onChange, language }: {
  maps: string[]; value: string; onChange: (map: string) => void; language: DisplayLanguage;
}) {
  const t = copy[language];
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // null closes the popup. The empty string is a real option (all maps).
  const [highlight, setHighlight] = useState<string | null>(null);
  const options = ['', ...maps];
  const active = highlight && !maps.includes(highlight) ? value : highlight;
  const open = active !== null && maps.length > 0;
  const index = active === null ? -1 : options.indexOf(active);
  const label = (map: string) => map ? formatMapName(map, language) : t.all;

  useEffect(() => {
    if (!open) {
      setHighlight(null);
      return;
    }
    const dismiss = () => setHighlight(null);
    window.addEventListener('blur', dismiss);
    return () => window.removeEventListener('blur', dismiss);
  }, [open]);

  useLayoutEffect(() => {
    if (open) list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [open, index]);

  function choose(map: string) {
    onChange(map);
    setHighlight(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Tab') {
      setHighlight(null);
      return;
    }
    switch (event.key) {
      case 'Escape':
        if (!open) return;
        event.stopPropagation();
        setHighlight(null);
        break;
      case 'Enter':
      case ' ':
        if (event.repeat) break;
        if (open) choose(options[index]);
        else setHighlight(value);
        break;
      case 'ArrowDown':
      case 'ArrowUp': {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlight(open ? options[(index + step + options.length) % options.length] : value);
        break;
      }
      case 'Home': setHighlight(''); break;
      case 'End': setHighlight(options[options.length - 1]); break;
      default: return;
    }
    event.preventDefault();
  }

  return (
    <>
      <div aria-hidden className="filter-shade" data-open={open} onClick={() => setHighlight(null)} />
      <div className="filter">
        <button ref={trigger} type="button" className="filter-toggle" role="combobox" aria-label={t.filter}
          aria-controls={listId} aria-expanded={open} aria-haspopup="listbox"
          aria-activedescendant={open ? `${listId}-${index}` : undefined}
          disabled={!maps.length} onClick={() => setHighlight(open ? null : value)}
          onKeyDown={keyDown} onBlur={() => setHighlight(null)}>
          <span>{label(value)}</span>
          <ChevronDown size={14} aria-hidden />
        </button>
        <div ref={list} id={listId} role="listbox" aria-label={t.filter} aria-hidden={!open}
          className="filter-options" onMouseDown={event => event.preventDefault()}>
          {options.map((map, i) => (
            <div key={map} id={`${listId}-${i}`} role="option" aria-selected={value === map}
              data-active={i === index} onClick={() => choose(map)}
              onPointerMove={event => { if (event.pointerType === 'mouse') setHighlight(map); }}>
              {map ? <span className={`thumbnail ${backgroundClass(map)}`} /> : <LayoutGrid size={15} aria-hidden />}
              <span>{label(map)}</span>
              {value === map && <Check size={15} aria-hidden />}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
