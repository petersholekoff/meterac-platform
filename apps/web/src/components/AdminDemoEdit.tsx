import { useEffect, useMemo, useState } from 'react';
import type { AdminAlertsResponse, ApiNode } from '../types';
import { fetchAdminAlerts, fetchNodes } from '../api';
import { useI18n } from '../i18n';
import { readHashParams, updateHashParams } from '../router';

const inputCls =
  'w-full rounded-xl border border-line/70 bg-alt px-3 py-2 text-sm text-ink outline-none transition placeholder-subtle disabled:cursor-not-allowed disabled:opacity-70';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold text-muted">{label}</span>
      {children}
    </label>
  );
}

function Section({
  title,
  note,
  children
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line/50 bg-card p-4">
      <h3 className="font-semibold">{title}</h3>
      {note && <p className="mt-0.5 text-[11px] text-subtle">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

const METRIC_KEYS = ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'pm10', 'cpm'] as const;

export function AdminDemoEdit() {
  const { t } = useI18n();
  const [nodes, setNodes] = useState<ApiNode[] | null>(null);
  const [alerts, setAlerts] = useState<AdminAlertsResponse | null>(null);
  const [stationId, setStationId] = useState<string>(() => readHashParams().get('station') ?? '');
  const [ruleId, setRuleId] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    fetchNodes()
      .then((list) => {
        if (cancelled) return;
        setNodes(list);
        setStationId((cur) => {
          if (cur && list.some((n) => n.id === cur)) return cur;
          return list.find((n) => n.id === 'N25')?.id ?? list[0]?.id ?? '';
        });
      })
      .catch(() => {
        if (!cancelled) setNodes([]);
      });
    fetchAdminAlerts()
      .then((a) => {
        if (cancelled) return;
        setAlerts(a);
        setRuleId((cur) => cur || a.rules[0]?.id || '');
      })
      .catch(() => {
        if (!cancelled) setAlerts({ configured: false, rules: [], recent: [], push: { subscriptions: 0, watchedTotal: 0, langs: { bg: 0, en: 0 }, lastUpdatedAt: null } });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const sortedNodes = useMemo(
    () =>
      [...(nodes ?? [])].sort((a, b) =>
        String(a.name ?? a.id).localeCompare(String(b.name ?? b.id))
      ),
    [nodes]
  );
  const station = nodes?.find((n) => n.id === stationId) ?? null;
  const rule = alerts?.rules.find((r) => r.id === ruleId) ?? null;
  const ruleCfg = rule?.config;

  const stationMode = station
    ? station.active === 1
      ? 'active'
      : station.online === 1
        ? 'online'
        : 'offline'
    : 'offline';

  const selectStation = (id: string) => {
    setStationId(id);
    updateHashParams('/admin/edit', { station: id });
  };

  const demoInputCls = `${inputCls} cursor-not-allowed`;

  return (
    <div className="space-y-4">
      <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-500">
        🧪 {t('admin.edit.banner')}
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* ---------------- Редакция на станция ---------------- */}
        <Section title={t('admin.edit.station')} note={t('admin.edit.stationNote')}>
          <Field label={t('admin.edit.chooseStation')}>
            <select
              value={stationId}
              onChange={(e) => selectStation(e.target.value)}
              className={inputCls}
            >
              {sortedNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.id} · {n.name}
                  {n.location ? ` · ${n.location}` : ''}
                </option>
              ))}
            </select>
          </Field>

          {!station ? (
            <p className="mt-4 text-xs text-subtle">{t('common.loading')}</p>
          ) : (
            <fieldset disabled className="mt-3 space-y-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-subtle">
                  {t('admin.edit.basic')}
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <Field label={t('admin.edit.field.id')}>
                    <input readOnly value={station.id} className={demoInputCls} />
                  </Field>
                  <Field label={t('admin.edit.field.name')}>
                    <input readOnly value={station.name ?? ''} className={demoInputCls} />
                  </Field>
                  <Field label={t('admin.edit.field.location')}>
                    <input readOnly value={station.location ?? ''} className={demoInputCls} />
                  </Field>
                  <Field label={t('admin.edit.field.sensors')}>
                    <input readOnly value={station.sensors ?? ''} className={demoInputCls} />
                  </Field>
                  <Field label={t('admin.edit.field.lat')}>
                    <input
                      readOnly
                      value={station.lat != null ? station.lat.toFixed(5) : ''}
                      className={demoInputCls}
                    />
                  </Field>
                  <Field label={t('admin.edit.field.lon')}>
                    <input
                      readOnly
                      value={station.lon != null ? station.lon.toFixed(5) : ''}
                      className={demoInputCls}
                    />
                  </Field>
                  <Field label={t('admin.edit.field.altitude')}>
                    <input
                      readOnly
                      value={station.altitude != null ? String(Math.round(station.altitude)) : ''}
                      className={demoInputCls}
                    />
                  </Field>
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-subtle">
                  {t('admin.edit.status')}
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <Field label={t('admin.edit.field.status')}>
                    <select value={stationMode} onChange={() => {}} className={demoInputCls}>
                      <option value="active">{t('admin.edit.status.active')}</option>
                      <option value="online">{t('admin.edit.status.online')}</option>
                      <option value="offline">{t('admin.edit.status.offline')}</option>
                      <option value="maintenance">{t('admin.edit.status.maintenance')}</option>
                    </select>
                  </Field>
                  <div className="flex flex-col justify-end gap-1.5 pb-1 text-xs text-muted">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={station.active === 1} readOnly />
                      {t('admin.edit.field.active')}
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={false} readOnly />
                      {t('admin.edit.field.hidden')}
                    </label>
                  </div>
                  <div className="sm:col-span-2">
                    <Field label={t('admin.edit.field.note')}>
                      <textarea
                        readOnly
                        rows={2}
                        value={station.status_text ?? ''}
                        className={demoInputCls}
                      />
                    </Field>
                  </div>
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-subtle">
                  {t('admin.edit.calibration')}
                </p>
                <p className="mt-0.5 text-[10px] text-subtle">
                  {t('admin.edit.calibrationNote')}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <Field label={t('admin.edit.field.offsetT')}>
                    <input readOnly value="0" className={demoInputCls} />
                  </Field>
                  <Field label={t('admin.edit.field.offsetRh')}>
                    <input readOnly value="0" className={demoInputCls} />
                  </Field>
                  <Field label={t('admin.edit.field.offsetP')}>
                    <input readOnly value="0" className={demoInputCls} />
                  </Field>
                  <Field label={t('admin.edit.field.mulPm25')}>
                    <input readOnly value="1.00" className={demoInputCls} />
                  </Field>
                  <Field label={t('admin.edit.field.mulPm10')}>
                    <input readOnly value="1.00" className={demoInputCls} />
                  </Field>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-magenta/50 bg-magenta/15 px-3 py-1.5 text-xs font-semibold text-magenta opacity-60"
                >
                  {t('admin.edit.save')}
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-line/70 bg-alt px-3 py-1.5 text-xs font-semibold text-muted opacity-60"
                >
                  {t('admin.edit.cancel')}
                </button>
              </div>
            </fieldset>
          )}
        </Section>

        {/* ---------------- Редакция на правило ---------------- */}
        <Section title={t('admin.edit.rule')} note={t('admin.edit.ruleNote')}>
          {!alerts ? (
            <p className="text-xs text-subtle">{t('common.loading')}</p>
          ) : alerts.rules.length === 0 ? (
            <p className="text-xs text-subtle">{t('admin.edit.rule.none')}</p>
          ) : (
            <Field label={t('admin.edit.chooseRule')}>
              <select
                value={ruleId}
                onChange={(e) => setRuleId(e.target.value)}
                className={inputCls}
              >
                {alerts.rules.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} · {r.summary}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {rule && (
            <fieldset disabled className="mt-3 space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label={t('admin.edit.rule.id')}>
                  <input readOnly value={rule.id} className={demoInputCls} />
                </Field>
                <Field label={t('admin.edit.rule.type')}>
                  <select value={rule.type} onChange={() => {}} className={demoInputCls}>
                    <option value="offline">offline</option>
                    <option value="threshold">threshold</option>
                    <option value="record">record</option>
                    <option value="stuck">stuck</option>
                  </select>
                </Field>
                {(rule.type === 'threshold' ||
                  rule.type === 'record' ||
                  rule.type === 'stuck') && (
                  <Field label={t('admin.edit.rule.metric')}>
                    <select
                      value={ruleCfg?.metric ?? ''}
                      onChange={() => {}}
                      className={demoInputCls}
                    >
                      {METRIC_KEYS.map((m) => (
                        <option key={m} value={m}>
                          {t('metric.' + m)}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {rule.type === 'threshold' && (
                  <>
                    <Field label={t('admin.edit.rule.op')}>
                      <select
                        value={ruleCfg?.op ?? '>'}
                        onChange={() => {}}
                        className={demoInputCls}
                      >
                        {['>', '>=', '<', '<='].map((op) => (
                          <option key={op} value={op}>
                            {op}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('admin.edit.rule.value')}>
                      <input readOnly value={ruleCfg?.value ?? ''} className={demoInputCls} />
                    </Field>
                  </>
                )}
                {rule.type === 'record' && (
                  <Field label={t('admin.edit.rule.dir')}>
                    <select
                      value={ruleCfg?.dir ?? 'high'}
                      onChange={() => {}}
                      className={demoInputCls}
                    >
                      <option value="high">{t('admin.edit.rule.dir.high')}</option>
                      <option value="low">{t('admin.edit.rule.dir.low')}</option>
                    </select>
                  </Field>
                )}
                {rule.type === 'offline' && (
                  <Field label={t('admin.edit.rule.afterMin')}>
                    <input readOnly value={ruleCfg?.afterMin ?? 15} className={demoInputCls} />
                  </Field>
                )}
                {rule.type === 'stuck' && (
                  <>
                    <Field label={t('admin.edit.rule.windowMin')}>
                      <input readOnly value={ruleCfg?.windowMin ?? 60} className={demoInputCls} />
                    </Field>
                    <Field label={t('admin.edit.rule.minSamples')}>
                      <input readOnly value={ruleCfg?.minSamples ?? 8} className={demoInputCls} />
                    </Field>
                  </>
                )}
                <Field label={t('admin.edit.rule.scope')}>
                  <select
                    value={rule.scope === 'all' ? 'all' : 'station'}
                    onChange={() => {}}
                    className={demoInputCls}
                  >
                    <option value="all">{t('admin.ops.alerts.scope.all')}</option>
                    <option value="station">
                      {rule.scope === 'station'
                        ? t('admin.ops.alerts.scope.station', { id: rule.station ?? '' })
                        : t('admin.ops.alerts.scope.station', { id: '…' })}
                    </option>
                  </select>
                </Field>
                <Field label={t('admin.edit.rule.cooldown')}>
                  <input readOnly value={ruleCfg?.cooldownMin ?? 60} className={demoInputCls} />
                </Field>
                <Field label={t('admin.edit.rule.repeat')}>
                  <input readOnly value={ruleCfg?.repeatMin ?? 0} className={demoInputCls} />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={ruleCfg?.notifyRecovery !== false}
                  readOnly
                />
                {t('admin.edit.rule.notifyRecovery')}
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-line/70 bg-alt px-3 py-1.5 text-xs font-semibold text-muted opacity-60"
                >
                  {t('admin.edit.rule.new')}
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-magenta/50 bg-magenta/15 px-3 py-1.5 text-xs font-semibold text-magenta opacity-60"
                >
                  {t('admin.edit.save')}
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-red-400/40 bg-red-400/10 px-3 py-1.5 text-xs font-semibold text-red-400 opacity-60"
                >
                  {t('admin.edit.rule.delete')}
                </button>
              </div>
            </fieldset>
          )}
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* ---------------- Прагове за качество ---------------- */}
        <Section title={t('admin.edit.thresholds')} note={t('admin.edit.thresholdsNote')}>
          <fieldset disabled className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(
              [
                ['tRange', '-45', '60'],
                ['dewRange', '-60', '60'],
                ['rhRange', '1', '100'],
                ['prawRange', '450', '1100'],
                ['pseaRange', '900', '1100'],
                ['pmRange', '0', '2000'],
                ['cpmRange', '0', '5000'],
                ['spatialT', '10', '×3 med'],
                ['spatialP', '8', '×4 med'],
                ['pmHigh', '300', '×8 med'],
                ['cpmFlag', '150', '×5 med'],
                ['stuck', '60', 'min']
              ] as const
            ).map(([key, a, b]) => (
              <Field key={key} label={t('admin.edit.th.' + key)}>
                <div className="flex gap-1.5">
                  <input readOnly value={a} className={demoInputCls} />
                  <input readOnly value={b} className={demoInputCls} />
                </div>
              </Field>
            ))}
          </fieldset>
        </Section>

        <div className="space-y-4">
          {/* ---------------- Ръчни операции ---------------- */}
          <Section title={t('admin.edit.manual')} note={t('admin.edit.manualNote')}>
            <div className="flex flex-wrap gap-2">
              {(
                ['current', 'daily', 'cameras', 'backfill', 'backup', 'health', 'snapshot'] as const
              ).map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled
                  className="rounded-lg border border-line/70 bg-alt px-3 py-1.5 text-xs font-semibold text-muted opacity-50"
                >
                  {t('admin.edit.manual.' + k)}
                </button>
              ))}
            </div>
          </Section>

          {/* ---------------- Достъп и роли ---------------- */}
          <Section title={t('admin.edit.access')} note={t('admin.edit.accessNote')}>
            <fieldset disabled className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label={t('admin.edit.access.user')}>
                  <input readOnly value="admin@example.com" className={demoInputCls} />
                </Field>
                <Field label={t('admin.edit.access.role')}>
                  <select value="admin" onChange={() => {}} className={demoInputCls}>
                    <option value="admin">{t('admin.edit.access.role.admin')}</option>
                    <option value="editor">{t('admin.edit.access.role.editor')}</option>
                    <option value="viewer">{t('admin.edit.access.role.viewer')}</option>
                  </select>
                </Field>
              </div>
              <div className="rounded-xl border border-line/40 bg-alt px-3 py-2 text-[11px] text-subtle">
                <p className="font-semibold text-muted">{t('admin.edit.access.audit')}</p>
                <p className="mt-0.5">{t('admin.edit.access.auditNote')}</p>
              </div>
            </fieldset>
          </Section>
        </div>
      </div>
    </div>
  );
}
