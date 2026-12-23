import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { dayCount } from './activity';
import type { StudyDay, StudyStats } from './activity';
import { Icon } from './components';
import { midnight } from './progress-data';

const periods = [[3, '3 месяца'], [6, 'Полгода'], [12, 'Год']] as const;
const monthLabel = new Intl.DateTimeFormat('ru', { month: 'short' });
const dateLabel = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const fullDate = new Intl.DateTimeFormat('ru', { dateStyle: 'long' });
const rangeDate = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' });

function intensity(day?: StudyDay) {
  if (!day) return 0;
  return day.total < 5 ? 1 : day.total < 10 ? 2 : day.total < 20 ? 3 : 4;
}

function monthsAgo(today: number, months: number) {
  const end = new Date(today);
  const year = end.getFullYear();
  const month = end.getMonth() - months;
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(lastDay, end.getDate())).getTime();
}

// Calculate each boundary from the same date to avoid gaps after February.
export function calendarRange(today: number, months: number, page = 0) {
  const last = monthsAgo(today, page * months);
  const first = midnight(monthsAgo(today, (page + 1) * months), 1);
  const start = new Date(first);
  const monday = midnight(first, -(start.getDay() + 6) % 7);
  const weeks = [];
  for (let at = monday; at <= last; at = midnight(at, 7)) {
    const dates = Array.from({ length: 7 }, (_, i) => midnight(at, i));
    const label = dates.find(date => new Date(date).getDate() === 1 && date >= first && date <= last);
    const showMonth = label || (at === monday && start.getDate() <= 14 ? first : null);
    weeks.push({ at, dates, month: showMonth ? monthLabel.format(showMonth).replace('.', '') : '' });
  }
  return { first, last, weeks };
}

function details(day?: StudyDay) {
  return day ? 'Верно ' + day.known + ' из ' + day.total : 'Без занятий';
}

export function ActivityCalendar({ stats }: { stats: StudyStats }) {
  const [months, setMonths] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 620px)').matches ? 3 : 6);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const { days, today, longest } = stats;
  const { first, last, weeks } = useMemo(() => calendarRange(today, months, page), [today, months, page]);
  const dates = [...days.keys()];
  const active = dates.filter(at => at >= first && at <= last).length;
  const older = dates.some(at => at < first);
  const chosen = selected && selected >= first && selected <= last ? selected : last;
  const shown = hover ?? chosen;
  const scroller = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const view = scroller.current;
    if (view) view.scrollLeft = view.scrollWidth;
  }, [months, last]);

  function show(nextPage: number) {
    setPage(nextPage);
    setSelected(null);
    setHover(null);
  }

  function move(event: KeyboardEvent<HTMLButtonElement>, date: number) {
    const steps: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };
    if (!Object.hasOwn(steps, event.key) && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const at = event.key === 'Home' ? first : event.key === 'End' ? last : midnight(date, steps[event.key]);
    const next = Math.min(last, Math.max(first, at));
    scroller.current?.querySelector<HTMLButtonElement>('[data-at="' + next + '"]')?.focus();
  }

  return <section className="profile-section activity-calendar" aria-labelledby="activity-heading">
    <header className="profile-bar">
      <h2 id="activity-heading">Активность</h2>
      <div className="calendar-controls">
        {(older || page > 0) && <button type="button" className="icon-button" aria-label="Предыдущий период"
          disabled={!older} onClick={() => show(page + 1)}><Icon name="previous" /></button>}
        <select aria-label="Период активности" value={months} onChange={event => {
          setMonths(Number(event.target.value));
          show(0);
        }}>
          {periods.map(([value, name]) => <option value={value} key={value}>{name}</option>)}
        </select>
        {(older || page > 0) && <button type="button" className="icon-button" aria-label="Следующий период"
          disabled={!page} onClick={() => show(page - 1)}><Icon name="chevron" /></button>}
      </div>
    </header>
    {page > 0 && <p className="calendar-summary">{rangeDate.formatRange(first, last)}</p>}
    <p className="calendar-summary">{active ? <>Вы занимались <strong>{dayCount(active)}</strong>
      <span>Рекорд — <strong>{dayCount(longest)} подряд</strong></span></>
      : longest ? 'За этот период занятий нет. Рекорд — ' + dayCount(longest) + ' подряд.'
        : 'Завершите тренировку, чтобы отметить первый день.'}</p>
    <div className="calendar-body" data-months={months}>
      <div className="calendar-labels" aria-hidden="true"><span>Пн</span><span>Ср</span><span>Пт</span><span>Вс</span></div>
      <div className="calendar-scroll" ref={scroller} role="group" aria-label="Дни занятий. Для выбора дня используйте стрелки."
        onMouseLeave={() => setHover(null)}>
        {weeks.map(week => <div className="calendar-week" key={week.at}>
          <span className="calendar-month" aria-hidden="true">{week.month}</span>
          {week.dates.map(at => {
            if (at < first || at > last) return <span key={at} />;
            const day = days.get(at);
            return <button type="button" key={at} data-at={at} data-level={intensity(day)}
              tabIndex={at === chosen ? 0 : -1} aria-pressed={at === chosen}
              aria-label={fullDate.format(at) + '. ' + details(day)}
              aria-current={at === today ? 'date' : undefined}
              onMouseEnter={() => setHover(at)}
              onKeyDown={event => move(event, at)}
              onFocus={() => { setSelected(at); setHover(null); }}
              onClick={() => setSelected(at)} />;
          })}
        </div>)}
      </div>
    </div>
    <div className="calendar-bottom">
      <span role="status"><strong>{shown === today ? 'Сегодня' : dateLabel.format(shown)}</strong> {details(days.get(shown))}</span>
      <span className="calendar-key" aria-label="Число ответов за день">
        Меньше {[0, 1, 2, 3, 4].map((level, i) =>
          <i key={level} data-level={level} title={['Без занятий', '1–4 ответа', '5–9 ответов', '10–19 ответов', '20 и больше'][i]} />)} Больше
      </span>
    </div>
  </section>;
}
