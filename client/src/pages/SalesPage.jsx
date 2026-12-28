import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarRange, CircleDollarSign, HandCoins, Plus, Receipt, TrendingUp, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { METHOD_MAP, STATUS_MAP } from '../lib/constants';
import { addDaysISO, dateBR, daysUntil, money, todayISO } from '../lib/format';
import PaymentsModal from '../components/PaymentsModal';
import { useToast } from '../components/ui';

const pad = (n) => String(n).padStart(2, '0');

/** atalhos de período */
function presets() {
  const t = todayISO();
  const [y, m] = t.split('-').map(Number);
  const firstThis = `${y}-${pad(m)}-01`;
  const prev = new Date(y, m - 2, 1);
  const firstPrev = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-01`;
  const lastPrev = addDaysISO(firstThis, -1);
  return [
    { id: 'mes', label: 'Este mês', from: firstThis, to: t },
    { id: 'anterior', label: 'Mês passado', from: firstPrev, to: lastPrev },
    { id: '30d', label: 'Últimos 30 dias', from: addDaysISO(t, -29), to: t },
    { id: 'ano', label: 'Este ano', from: `${y}-01-01`, to: t },
  ];
}

function Stat({ icon, label, value, sub, tone }) {
  const tones = {
    emerald: 'border-emerald-400/50 text-emerald-300',
    amber: 'border-amber-400/50 text-amber-300',
    sky: 'border-sky-400/50 text-sky-300',
  };
  return (
    <div className={`card flex min-w-0 items-center gap-3 border-l-4 p-3 sm:p-4 ${tones[tone]}`}>
      <div className="hidden shrink-0 rounded-xl bg-zinc-950 p-3 sm:block">{icon}</div>
      <div className="min-w-0">
        <div className="truncate text-[11px] font-bold uppercase tracking-wide text-zinc-400 sm:text-xs">{label}</div>
        <div className="truncate font-mono text-lg font-black text-white tabular-nums sm:text-2xl">{value}</div>
        {sub && <div className="truncate text-[11px] text-zinc-500 sm:text-xs">{sub}</div>}
      </div>
    </div>
  );
}

export default function SalesPage() {
  const toast = useToast();
  const opts = useMemo(presets, []);
  const [period, setPeriod] = useState({ id: 'mes', from: opts[0].from, to: opts[0].to });
  const [data, setData] = useState(null);
  const [payOrder, setPayOrder] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api.get(`/api/sales?from=${period.from}&to=${period.to}`));
    } catch (e) {
      toast(e.message, 'error');
    }
  }, [period.from, period.to, toast]);

  useEffect(() => { load(); }, [load]);

  const maxMethod = Math.max(...(data?.by_method || []).map((m) => m.total), 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-black text-white sm:text-2xl"><TrendingUp className="text-amber-400" /> Vendas</h1>
          <p className="text-sm text-zinc-400">Recebimentos lançados nos pedidos e o que ainda falta receber.</p>
        </div>
      </div>

      {/* período */}
      <div className="card flex min-w-0 flex-col gap-3 overflow-hidden p-3 lg:flex-row lg:items-center">
        <div className="flex flex-wrap gap-1.5">
          {opts.map((p) => (
            <button key={p.id} type="button" onClick={() => setPeriod({ id: p.id, from: p.from, to: p.to })}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${period.id === p.id ? 'bg-amber-400 text-on-primary' : 'border border-zinc-700 text-zinc-300 hover:bg-zinc-800'}`}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex min-w-0 items-center gap-2 lg:ml-auto">
          <CalendarRange size={16} className="hidden shrink-0 text-zinc-500 sm:block" />
          <input type="date" className="input min-w-0 flex-1 lg:w-40 lg:flex-none" value={period.from} max={period.to}
            onChange={(e) => e.target.value && setPeriod({ id: 'custom', from: e.target.value, to: period.to })} />
          <span className="text-sm text-zinc-500">até</span>
          <input type="date" className="input min-w-0 flex-1 lg:w-40 lg:flex-none" value={period.to} min={period.from}
            onChange={(e) => e.target.value && setPeriod({ id: 'custom', from: period.from, to: e.target.value })} />
        </div>
      </div>

      {/* números */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
        <Stat tone="emerald" icon={<CircleDollarSign className="text-emerald-300" />} label="Recebido no período"
          value={money(data?.total)} sub={`${dateBR(period.from)} a ${dateBR(period.to)}`} />
        <Stat tone="sky" icon={<Receipt className="text-sky-300" />} label="Recebimentos"
          value={data?.count ?? 0} sub={`${data?.orders_count ?? 0} pedido(s)`} />
        <div className="col-span-2 lg:col-span-1">
          <Stat tone="amber" icon={<Wallet className="text-amber-300" />} label="A receber (hoje)"
            value={money(data?.receivable_total)} sub={`${data?.receivables?.length ?? 0} pedido(s) com saldo`} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.6fr]">
        {/* por forma de pagamento */}
        <section className="card p-4">
          <h2 className="mb-3 font-bold text-white">Por forma de pagamento</h2>
          {data?.by_method?.length ? (
            <div className="space-y-3">
              {data.by_method.map((m) => (
                <div key={m.method}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="text-zinc-200">{METHOD_MAP[m.method] || 'Não informado'} <span className="text-xs text-zinc-500">· {m.count}x</span></span>
                    <span className="font-mono font-bold text-white">{money(m.total)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                    <div className="h-full rounded-full bg-emerald-400" style={{ width: `${(m.total / maxMethod) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-zinc-500">Nenhum recebimento no período.</p>
          )}
        </section>

        {/* recebimentos do período */}
        <section className="card overflow-hidden">
          <h2 className="border-b border-zinc-800 px-4 py-3 font-bold text-white">Recebimentos do período</h2>
          {data?.items?.length ? (
            <div className="max-h-[420px] divide-y divide-zinc-800 overflow-y-auto">
              {data.items.map((i) => (
                <div key={i.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="w-20 shrink-0 text-zinc-400">{dateBR(i.paid_at)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-zinc-100">
                      <span className="mr-1 font-mono text-xs text-zinc-500">#{i.order_id}</span>{i.order_title}
                    </span>
                    <span className="block truncate text-xs text-zinc-500">
                      {i.client_name || (i.client_type === 'balcao' ? 'Cliente avulso' : '—')} · {METHOD_MAP[i.method] || 'Não informado'}
                      {i.notes ? ` · ${i.notes}` : ''}
                    </span>
                  </span>
                  <span className="font-mono font-bold text-emerald-300">{money(i.amount)}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="p-6 text-center text-sm text-zinc-500">Nenhum recebimento lançado neste período.</p>
          )}
        </section>
      </div>

      {/* a receber */}
      <section className="card overflow-hidden">
        <h2 className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3 font-bold text-white">
          <HandCoins size={18} className="text-amber-300" /> A receber
        </h2>
        {data?.receivables?.length ? (
          <div className="divide-y divide-zinc-800">
            {data.receivables.map((r) => {
              const d = daysUntil(r.due_date);
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate font-semibold text-zinc-100">
                      <span className="mr-1 font-mono text-xs text-zinc-500">#{r.id}</span>{r.title}
                    </span>
                    <span className="block truncate text-xs text-zinc-500">
                      {r.client_name || (r.client_type === 'balcao' ? 'Cliente avulso' : '—')} · {STATUS_MAP[r.status]?.label}
                      {r.due_date && (
                        <span className={d < 0 ? 'text-red-400' : ''}> · previsão {dateBR(r.due_date)}</span>
                      )}
                    </span>
                  </span>
                  <span className="text-xs text-zinc-400">{money(r.amount_paid)} de {money(r.amount_due)}</span>
                  <span className="font-mono font-bold text-amber-300">falta {money(r.balance)}</span>
                  <button type="button" onClick={() => setPayOrder({ id: r.id, title: r.title, total_price: r.amount_due, shipping: 0 })}
                    className="flex items-center gap-1 rounded-md border border-emerald-500/50 px-2 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500/15">
                    <Plus size={12} /> Pagamento
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="p-6 text-center text-sm text-zinc-500">Nenhum valor a receber.</p>
        )}
      </section>

      <PaymentsModal order={payOrder} onClose={() => setPayOrder(null)} onChanged={load} />
    </div>
  );
}
