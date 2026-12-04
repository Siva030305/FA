import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { Cake, PartyPopper, Gift } from 'lucide-react';

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

const whenLabel = (days) => {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
};

export default function CelebrationsCard({ days = 30 }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        setData(await api.getCelebrations(days));
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [days]);

  const events = data?.all || [];

  return (
    <div className="section-card">
      <div className="section-card-header">
        <div>
          <h3 className="section-card-title">Birthdays & Work Anniversaries</h3>
          <p className="section-card-desc">Upcoming celebrations over the next {days} days</p>
        </div>
        {data?.today?.length > 0 && (
          <span className="badge badge-present" style={{ gap: 4 }}>
            <PartyPopper size={12} /> {data.today.length} today
          </span>
        )}
      </div>

      {loading ? (
        <div className="empty-state">Loading celebrations...</div>
      ) : events.length === 0 ? (
        <div className="empty-state">
          No upcoming celebrations. Add dates of birth and joining to employee profiles to see them here.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {events.map((ev, i) => {
            const isBirthday = ev.event_type === 'birthday';
            const Icon = isBirthday ? Cake : Gift;
            const tone = isBirthday
              ? { bg: 'var(--blue-light)', fg: 'var(--blue)' }
              : { bg: 'var(--green-light)', fg: 'var(--green)' };
            const isToday = ev.days_until === 0;

            return (
              <div
                key={`${ev.user_id}-${ev.event_type}-${i}`}
                className="activity-row"
                style={isToday ? { background: tone.bg, borderColor: tone.fg } : undefined}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div
                    style={{
                      width: 38, height: 38, borderRadius: '50%', display: 'flex',
                      alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                      background: tone.bg, color: tone.fg,
                    }}
                  >
                    <Icon size={18} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--fg)' }}>
                      {ev.full_name}
                      <span style={{ color: 'var(--fg-4)', fontWeight: 400, marginLeft: 6, fontSize: '0.75rem' }}>
                        {ev.employee_code}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>
                      {isBirthday
                        ? `Birthday${isToday ? ' today!' : ''}`
                        : `${ordinal(ev.years_count)} work anniversary`}
                      {' · '}
                      {ev.department || 'Team'}
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div
                    style={{
                      fontSize: '0.8125rem', fontWeight: 700,
                      color: isToday ? tone.fg : 'var(--fg-2)',
                    }}
                  >
                    {whenLabel(ev.days_until)}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>
                    {new Date(ev.event_date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
