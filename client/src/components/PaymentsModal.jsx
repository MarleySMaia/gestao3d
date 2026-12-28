import { useCallback, useEffect, useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { METHOD_MAP, PAYMENT_METHODS } from '../lib/constants';
import { dateBR, money, parseNum, todayISO } from '../lib/format';
import { Field, Modal, NumInput, useToast } from './ui';

const fmt2 = (n) => (n > 0 ? n.toFixed(2).replace('.', ',') : '');

/**
 * Lançamentos de pagamento de um pedido (recebimentos manuais: data, valor, forma).
 * onChanged() é chamado sempre que algo muda, para a lista/resumo recarregarem.
 */
export default function PaymentsModal({ order, onClose, onChanged }) {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ amount: '', paid_at: todayISO(), method: 'pix', notes: '' });
  const [saving, setSaving] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);

  const due = Math.round(((Number(order?.total_price) || 0) + (Number(order?.shipping) || 0)) * 100) / 100;
  const paid = Math.round(items.reduce((a, p) => a + p.amount, 0) * 100) / 100;
  const balance = Math.max(Math.round((due - paid) * 100) / 100, 0);

  const load = useCallback(async () => {
    if (!order?.id) return;
    const list = await api.get(`/api/orders/${order.id}/payments`);
    setItems(list);
    return list;
  }, [order?.id]);

  useEffect(() => {
    if (!order?.id) return;
    load().then((list) => {
      const p = list.reduce((a, x) => a + x.amount, 0);
      setForm({ amount: fmt2(Math.max(due - p, 0)), paid_at: todayISO(), method: 'pix', notes: '' });
    }).catch((e) => toast(e.message, 'error'));
    setConfirmDel(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);

  const add = async (e) => {
    e?.preventDefault();
    const amount = parseNum(form.amount);
    if (!(amount > 0)) return toast('Informe o valor recebido', 'error');
    setSaving(true);
    try {
      await api.post(`/api/orders/${order.id}/payments`, { ...form, amount });
      const list = await load();
      const p = list.reduce((a, x) => a + x.amount, 0);
      setForm((f) => ({ ...f, amount: fmt2(Math.max(due - p, 0)), notes: '' }));
      toast(`Pagamento de ${money(amount)} lançado`);
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (p) => {
    try {
      await api.del(`/api/payments/${p.id}`);
      await load();
      setConfirmDel(null);
      toast('Lançamento excluído');
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <Modal open={!!order} onClose={onClose} size="md" title={order ? `Pagamentos · #${order.id} ${order.title}` : ''}>
      {order && (
        <div className="space-y-5">
          {/* resumo */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border border-zinc-700 bg-zinc-950 p-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-zinc-400">Total a pagar</div>
              <div className="font-mono text-lg font-black text-white">{money(due)}</div>
            </div>
            <div className="rounded-lg border border-emerald-500/50 bg-emerald-500/10 p-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-300">Recebido</div>
              <div className="font-mono text-lg font-black text-emerald-300">{money(paid)}</div>
            </div>
            <div className={`rounded-lg border p-2.5 ${balance > 0 ? 'border-amber-400/60 bg-amber-400/10' : 'border-zinc-700 bg-zinc-950'}`}>
              <div className={`text-[11px] font-bold uppercase tracking-wide ${balance > 0 ? 'text-amber-300' : 'text-zinc-400'}`}>Falta</div>
              <div className={`font-mono text-lg font-black ${balance > 0 ? 'text-amber-300' : 'text-zinc-300'}`}>{money(balance)}</div>
            </div>
          </div>

          {/* lançamentos */}
          <div>
            <span className="label">Lançamentos</span>
            {items.length ? (
              <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
                {items.map((p) => (
                  <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="w-20 shrink-0 text-zinc-400">{dateBR(p.paid_at)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-zinc-100">{METHOD_MAP[p.method] || 'Não informado'}</span>
                      {p.notes && <span className="block truncate text-xs text-zinc-500">{p.notes}</span>}
                    </span>
                    <span className="font-mono font-bold text-emerald-300">{money(p.amount)}</span>
                    {confirmDel === p.id ? (
                      <span className="flex items-center gap-1">
                        <button type="button" onClick={() => remove(p)} title="Confirmar exclusão"
                          className="rounded-md bg-red-500/20 p-1.5 text-red-300 hover:bg-red-500/30"><Check size={14} /></button>
                        <button type="button" onClick={() => setConfirmDel(null)} title="Cancelar"
                          className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800"><X size={14} /></button>
                      </span>
                    ) : (
                      <button type="button" onClick={() => setConfirmDel(p.id)} title="Excluir lançamento"
                        className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-red-400"><Trash2 size={14} /></button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-zinc-800 p-3 text-center text-sm text-zinc-500">Nenhum pagamento lançado.</p>
            )}
          </div>

          {/* novo lançamento */}
          {balance > 0 ? (
            <form onSubmit={add} className="space-y-3 rounded-xl border border-zinc-700 bg-zinc-950/60 p-3">
              <span className="label mb-0">Lançar pagamento recebido</span>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Valor">
                  <NumInput value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} prefix="R$" placeholder="0,00" />
                </Field>
                <Field label="Data">
                  <input type="date" className="input" value={form.paid_at} onChange={(e) => setForm({ ...form, paid_at: e.target.value })} />
                </Field>
                <Field label="Forma">
                  <select className="input" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                    {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Observação (opcional)">
                <input className="input" placeholder="Ex.: sinal, restante na entrega…" value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </Field>
              <div className="flex justify-end">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  <Plus size={16} /> Lançar pagamento
                </button>
              </div>
            </form>
          ) : (
            <p className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500/10 p-3 text-sm font-semibold text-emerald-300">
              <Check size={16} /> Pedido quitado
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
