import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Search, Users } from 'lucide-react';
import { useI18n } from '../i18n';
import { addDays, todayISO } from '../lib/format';
import { defaultSearch, searchToQuery, type SearchParams } from '../lib/booking';
import { cn } from '../lib/cn';

/** Date + guests search bar used on the home hero, the booking page and stay detail pages. */
export function BookingBar({
  initial,
  onSearch,
  className,
  title,
  idPrefix = 'bb',
}: {
  initial?: Partial<SearchParams>;
  onSearch?: (search: SearchParams) => void;
  className?: string;
  title?: string;
  idPrefix?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const base = { ...defaultSearch(), ...initial };
  const today = todayISO();
  const [checkIn, setCheckIn] = useState(base.checkIn);
  const [checkOut, setCheckOut] = useState(base.checkOut);
  const [adults, setAdults] = useState(base.adults);
  const [children, setChildren] = useState(base.children);

  const onCheckInChange = (value: string) => {
    setCheckIn(value);
    if (value && checkOut <= value) setCheckOut(addDays(value, 3));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const safeIn = checkIn >= today ? checkIn : today;
    const safeOut = checkOut > safeIn ? checkOut : addDays(safeIn, 1);
    const search: SearchParams = { checkIn: safeIn, checkOut: safeOut, adults, children };
    if (onSearch) onSearch(search);
    else navigate(`/book?${new URLSearchParams(searchToQuery(search)).toString()}`);
  };

  return (
    <form onSubmit={submit} className={cn('booking-bar', className)} aria-label={t.home.search.aria}>
      {title ? (
        <div className="mb-2 flex items-center gap-2 px-2 text-[11px] font-bold tracking-[0.16em] text-navy-900/55 uppercase">
          <CalendarDays size={13} aria-hidden /> {title}
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-[1.15fr_1.15fr_0.8fr_0.8fr_auto] lg:items-center">
        <div className="bar-field">
          <label htmlFor={`${idPrefix}-in`}>{t.common.checkIn}</label>
          <input
            id={`${idPrefix}-in`}
            className="bar-input"
            type="date"
            value={checkIn}
            min={today}
            onChange={(e) => onCheckInChange(e.target.value)}
            required
          />
        </div>
        <div className="bar-field">
          <label htmlFor={`${idPrefix}-out`}>{t.common.checkOut}</label>
          <input
            id={`${idPrefix}-out`}
            className="bar-input"
            type="date"
            value={checkOut}
            min={addDays(checkIn, 1)}
            onChange={(e) => setCheckOut(e.target.value)}
            required
          />
        </div>
        <div className="bar-field">
          <label htmlFor={`${idPrefix}-adults`}>
            <span className="inline-flex items-center gap-1"><Users size={11} aria-hidden /> {t.common.adults}</span>
          </label>
          <select id={`${idPrefix}-adults`} className="bar-input" value={adults} onChange={(e) => setAdults(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <div className="bar-field">
          <label htmlFor={`${idPrefix}-children`}>{t.common.children}</label>
          <select id={`${idPrefix}-children`} className="bar-input" value={children} onChange={(e) => setChildren(Number(e.target.value))}>
            {[0, 1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <div className="p-1 lg:pl-2">
          <button type="submit" className="btn btn-clay w-full lg:w-auto">
            <Search size={16} aria-hidden />
            {t.common.search}
          </button>
        </div>
      </div>
    </form>
  );
}
