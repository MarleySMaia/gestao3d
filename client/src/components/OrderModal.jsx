import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Calculator as CalcIcon, Check, ChevronDown, FileText, Save, Trash2, Truck, Wand2, ChevronRight } from 'lucide-react';
import { api } from '../lib/api';
import { calculate, emptyCalc, getLines, normalizeCalc } from '../lib/calc';
import { addDaysISO, money, parseNum, todayISO } from '../lib/format';
import { PAYMENT_MAP, isInternal, statusesFor } from '../lib/constants';
import { useData } from '../lib/store';
import Calculator from './Calculator';
import ClientPicker from './ClientPicker';
import ImageField from './ImageField';
import { Field, ImageLightbox, Modal, NumInput, Segmented, useToast } from './ui';

const autoDueDate = () => addDaysISO(todayISO(), 3);
const fmt2 = (n) => (Number.isFinite(n) && n ? n.toFixed(2).replace('.', ',') : '');

/** cálculo salvo no pedido no formato atual (pedidos antigos têm 1 filamento só) */
const orderCalc = (order, base) => {
  const c = order.calc || {};
  const fallbackId = order.filament_id ?? base.filament_lines[0]?.filament_id ?? '';
  // pedido sem cálculo salvo: monta a linha a partir dos dados técnicos do pedido
  const legacy = c.filament_lines || c.weight_g !== undefined
    ? c
    : {
        ...c,
        filament_id: fallbackId,
        weight_g: order.weight_g ? String(order.weight_g).replace('.', ',') : '',
        hours: order.print_minutes ? String(Math.floor(order.print_minutes / 60)) : '',
        minutes: order.print_minutes ? String(order.print_minutes % 60) : '',
        quantity: c.quantity ?? order.quantity ?? 1,
      };
  return { ...base, ...normalizeCalc(legacy, fallbackId) };
};

const toForm = (order, settings, filaments) => {
  const base = emptyCalc(settings, filaments);
  if (!order?.id) {
    return {
      title: order?.title || '',
      client_type: 'balcao',
      client_id: null,
      calc: { ...base, ...(order?.calc || {}) },
      total_price: order?.total_price ? String(order.total_price.toFixed(2)).replace('.', ',') : '',
      shipping: '',
      quote_show_note: true,
      price_mode: 'total',
      unit_price: '',
      status: 'orcamento',
      lost_reason: '',
      order_date: todayISO(),
      due_date: autoDueDate(),
      notes: '',
      image: null,
    };
  }
  return {
    title: order.title,
    client_type: order.client_type,
    client_id: order.client_id,
    calc: orderCalc(order, base),
    total_price: String(Number(order.total_price).toFixed(2)).replace('.', ','),
    shipping: order.shipping ? String(Number(order.shipping).toFixed(2)).replace('.', ',') : '',
    quote_show_note: Number(order.quote_show_note ?? 1) !== 0,
    // como o valor foi editado da última vez: total do pedido ou por peça
    price_mode: order.calc?.price_mode === 'peca' ? 'peca' : 'total',
    unit_price: fmt2(Number(order.total_price) / Math.max(1, Number(order.quantity) || 1)),
    status: order.status,
    lost_reason: order.lost_reason || '',
    order_date: order.order_date,
    due_date: order.due_date || '',
    notes: order.notes || '',
    image: order.image,
  };
};

/**
 * live: versão atualizada do pedido (da lista) — usada só para mostrar o resumo de pagamentos,
 * sem resetar o formulário quando um pagamento é lançado.
 */
export default function OrderModal({ open, order, live, onClose, onSaved, onDelete, onPayments }) {
  const { settings, filaments } = useData();
  const toast = useToast();
  const [form, setForm] = useState(() => toForm(order, settings, filaments));
  const [showCalc, setShowCalc] = useState(true);
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState(null);
  // pedido novo sem valor: o preço acompanha o sugerido até você editar o campo
  const [priceAuto, setPriceAuto] = useState(false);
  const uploads = useRef(new Set());
  const isEdit = !!order?.id;

  useEffect(() => {
    if (open) {
      setForm(toForm(order, settings, filaments));
      setShowCalc(!order?.id || getLines(order?.calc).some((l) => l.weight_g) || !!order?.weight_g);
      setPriceAuto(!order?.id && !order?.total_price);
      uploads.current = new Set();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const internal = isInternal(form.client_type);

  // troca do tipo de cliente: "uso interno" não tem orçamento, pagamento nem prazo obrigatório
  const changeClient = (patch) => setForm((f) => {
    const next = { ...f, ...patch };
    const toInternal = isInternal(next.client_type) && !isInternal(f.client_type);
    const fromInternal = !isInternal(next.client_type) && isInternal(f.client_type);
    if (toInternal) {
      if (next.status === 'orcamento') next.status = 'fila';
      // pedido novo: tira a previsão automática (só fica se você preencher)
      if (!isEdit && f.due_date === autoDueDate()) next.due_date = '';
    }
    if (fromInternal && !isEdit && !f.due_date) next.due_date = autoDueDate();
    return next;
  });
  const result = useMemo(() => calculate(form.calc, settings || {}, filaments), [form.calc, settings, filaments]);

  const cleanupUploads = (keep) => {
    for (const f of uploads.current) if (f !== keep && f !== order?.image) api.del(`/api/upload/${f}`).catch(() => {});
    uploads.current = new Set();
  };

  const close = () => {
    cleanupUploads(null);
    onClose();
  };

  // enquanto estiver no automático, o valor do pedido segue o sugerido da calculadora
  useEffect(() => {
    if (!open || !priceAuto || !(result.total > 0)) return;
    if (form.price_mode === 'peca') {
      const v = fmt2(result.unitPrice);
      if (v !== form.unit_price) set({ unit_price: v });
    } else {
      const v = fmt2(result.total);
      if (v !== form.total_price) set({ total_price: v });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, priceAuto, result.total, result.unitPrice, form.price_mode]);

  const applyCalc = (r) => {
    if (form.price_mode === 'peca') {
      set({ unit_price: fmt2(r.unitPrice) });
      toast(`Valor ${money(r.unitPrice)} por peça aplicado ao pedido`);
    } else {
      set({ total_price: fmt2(r.total) });
      toast(`Valor ${money(r.total)} aplicado ao pedido`);
    }
  };

  // alterna entre editar o total do pedido ou o valor de cada peça (converte o valor atual)
  const switchPriceMode = (mode) => {
    if (mode === form.price_mode) return;
    if (mode === 'peca') {
      const unit = Math.round((priceNum / qty) * 100) / 100;
      set({ price_mode: 'peca', unit_price: fmt2(unit) });
      // o preço da peça tem centavos inteiros: avisa se o total mudar com o arredondamento
      const newTotal = Math.round(unit * qty * 100) / 100;
      if (!priceAuto && priceNum > 0 && Math.abs(newTotal - priceNum) >= 0.01) {
        toast(`Total ajustado de ${money(priceNum)} para ${money(newTotal)} (${qty} × ${money(unit)})`);
      }
    } else set({ price_mode: 'total', total_price: fmt2(priceNum) });
  };

  const save = async (e) => {
    e?.preventDefault();
    if (!form.title.trim()) return toast('Informe o nome do pedido/peça', 'error');
    if (form.client_type === 'cliente' && !form.client_id) return toast('Selecione ou cadastre o cliente', 'error');
    setSaving(true);
    const c = form.calc;
    const payload = {
      ...form,
      filament_id: getLines(c)[0]?.filament_id || null,
      filament_label: result.filamentLabel || '',
      // sempre por peça (no modo "placa" a calculadora já divide os totais)
      weight_g: Math.round(result.weight * 100) / 100,
      print_minutes: Math.round(result.hours * 60),
      quantity: result.qty,
      total_price: priceNum, // sempre o total (no modo por peça = valor da peça × quantidade)
      shipping: internal ? 0 : parseNum(form.shipping),
      quote_show_note: form.quote_show_note ? 1 : 0,
      calc: { ...c, price_mode: form.price_mode },
    };
    try {
      const saved = isEdit ? await api.put(`/api/orders/${order.id}`, payload) : await api.post('/api/orders', payload);
      cleanupUploads(form.image);
      toast(isEdit ? 'Pedido atualizado' : 'Pedido criado');
      onSaved(saved);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const qty = result.qty;
  const perPiece = form.price_mode === 'peca';
  // valor total do pedido (sem frete), qualquer que seja o modo de edição
  const priceNum = perPiece ? Math.round(parseNum(form.unit_price) * qty * 100) / 100 : parseNum(form.total_price);
  const unitNum = perPiece ? parseNum(form.unit_price) : priceNum / qty;
  // sugerido no modo atual: por peça o preço é arredondado em centavos e multiplicado
  // (evita "acréscimo de R$ 0,02" logo após usar o sugerido)
  const suggestedUnit = Math.round(result.unitPrice * 100) / 100;
  const suggestedTotal = perPiece ? Math.round(suggestedUnit * qty * 100) / 100 : Math.round(result.total * 100) / 100;
  const diff = Math.round((priceNum - suggestedTotal) * 100) / 100;
  const profit = priceNum - result.totalCost - priceNum * (parseNum(form.calc.fee_pct) / 100);
  const shippingNum = internal ? 0 : parseNum(form.shipping);
  const amountDue = priceNum + shippingNum; // valor final a pagar = pedido + frete

  return (
    <Modal
      open={open}
      onClose={close}
      size="xl"
      closeOnBackdrop={false}
      title={isEdit ? `Editar pedido #${order.id}` : 'Novo pedido'}
      footer={
        <>
          {isEdit && (
            <button type="button" className="btn btn-danger mr-auto" onClick={() => onDelete(order)}>
              <Trash2 size={16} /> Excluir
            </button>
          )}
          {isEdit && !internal && (
            <a href={`#orcamento/${order.id}`} target="_blank" rel="noreferrer" className="btn btn-ghost"
              title="Abre o orçamento do pedido salvo (salve antes as alterações)">
              <FileText size={16} /> Orçamento
            </a>
          )}
          <button type="button" className="btn btn-ghost" onClick={close}>Cancelar</button>
          <button type="button" className="btn btn-primary px-6" onClick={save} disabled={saving}>
            <Save size={16} /> {saving ? 'Salvando…' : 'Salvar pedido'}
          </button>
        </>
      }
    >
      <form onSubmit={save} className="space-y-6">
        <div className="grid gap-6 md:grid-cols-[280px_1fr]">
          {/* imagem */}
          <div>
            <span className="label">Foto / print do fatiador</span>
            <ImageField
              image={form.image}
              onChange={(image) => set({ image })}
              onUploaded={(f) => uploads.current.add(f)}
              onZoom={setZoom}
            />
          </div>

          {/* dados */}
          <div className="space-y-4">
            <Field label="Pedido / Peça *">
              <input className="input text-lg font-semibold" autoFocus={!isEdit} placeholder="Ex.: Suporte de headset, Chaveiro logo…"
                value={form.title} onChange={(e) => set({ title: e.target.value })} />
            </Field>
            <div>
              <span className="label">Cliente</span>
              <ClientPicker clientType={form.client_type} clientId={form.client_id} onChange={changeClient} />
              {internal && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-indigo-300">
                  <Building2 size={13} /> Produção própria (estoque, evento, revenda): sem orçamento e sem controle de pagamento.
                </p>
              )}
            </div>
            <div className={`grid grid-cols-2 gap-3 ${internal ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
              <Field label="Data do pedido">
                <input type="date" className="input" value={form.order_date} onChange={(e) => set({ order_date: e.target.value })} />
              </Field>
              <Field label={internal ? 'Previsão (opcional)' : 'Previsão de entrega'}>
                <input type="date" className="input" value={form.due_date} onChange={(e) => set({ due_date: e.target.value })} />
              </Field>
              <Field label="Status de produção">
                <select className="input" value={form.status} onChange={(e) => set({ status: e.target.value })}>
                  {statusesFor(form.client_type, order?.status).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </Field>
              {!internal && (
                <div className="col-span-2 lg:col-span-1">
                  <span className="label">Pagamento</span>
                  {isEdit ? (
                    <button type="button" onClick={() => onPayments?.(live || order)} title="Ver e lançar pagamentos"
                      className="input flex items-center gap-2 text-left hover:border-amber-400">
                      <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-bold ${PAYMENT_MAP[(live || order).payment_status]?.cls}`}>
                        {PAYMENT_MAP[(live || order).payment_status]?.label}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm text-zinc-300">
                        {money((live || order).amount_paid || 0)}
                        <span className="text-zinc-500"> de {money((live || order).amount_due ?? 0)}</span>
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-amber-300" />
                    </button>
                  ) : (
                    <p className="input border-dashed text-xs text-zinc-500">
                      Salve o pedido para lançar pagamentos.
                    </p>
                  )}
                </div>
              )}
            </div>
            {form.status === 'perdido' && (
              <Field label="Motivo da perda (opcional)">
                <input className="input" placeholder="Ex.: achou mais barato, desistiu, prazo não atendia…"
                  value={form.lost_reason} onChange={(e) => set({ lost_reason: e.target.value })} />
              </Field>
            )}
            <Field label="Observações">
              <textarea className="input min-h-[64px]" rows={2} placeholder="Cor, acabamento, detalhes combinados…"
                value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
            </Field>
            {!internal && (
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-amber-400"
                  checked={!!form.quote_show_note}
                  onChange={(e) => set({ quote_show_note: e.target.checked })}
                />
                <span>
                  <span className="font-semibold text-zinc-200">Exibir estas observações no orçamento</span>
                  <span className="block text-xs text-zinc-500">Aparecem logo abaixo dos itens. Desmarque se forem anotações internas.</span>
                </span>
              </label>
            )}
          </div>
        </div>

        {/* calculadora */}
        <div className="rounded-xl border border-zinc-800">
          <button type="button" onClick={() => setShowCalc((s) => !s)}
            className="flex w-full items-center justify-between rounded-t-xl px-4 py-3 text-left hover:bg-zinc-800/40">
            <span className="flex min-w-0 items-center gap-2 font-bold text-white">
              <CalcIcon size={18} className="shrink-0 text-amber-400" />
              <span className="truncate">Calculadora<span className="hidden sm:inline"> de preço e dados técnicos</span></span>
            </span>
            <span className="flex shrink-0 items-center gap-2 text-sm text-zinc-400 sm:gap-3">
              sugerido: <b className="font-mono text-amber-300">{money(result.total)}</b>
              <ChevronDown size={18} className={`transition ${showCalc ? 'rotate-180' : ''}`} />
            </span>
          </button>
          {showCalc && (
            <div className="border-t border-zinc-800 p-4">
              <Calculator value={form.calc} onChange={(calc) => set({ calc })} onApply={applyCalc} />
            </div>
          )}
        </div>

        {/* valor do pedido */}
        <div className="rounded-xl border-2 border-zinc-700 bg-zinc-950">
          {/* cabeçalho: título + modo de edição */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
            <span className="text-sm font-bold text-white">{internal ? 'Valor de referência p/ venda' : 'Valor do pedido'}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-zinc-500">Editar por</span>
              <Segmented
                nowrap
                size="sm"
                value={form.price_mode}
                onChange={switchPriceMode}
                options={[{ value: 'total', label: 'Valor total' }, { value: 'peca', label: 'Valor por peça' }]}
              />
            </div>
          </div>

          <div className="space-y-3 p-4">
            {/* 2 blocos: valor editável | valor calculado */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col rounded-lg border-2 border-amber-400/60 bg-zinc-900 p-3">
                <span className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-300">
                  {perPiece ? 'Valor de cada peça' : `Valor total${qty > 1 ? ` · ${qty} peças` : ''}`}
                </span>
                <NumInput
                  value={perPiece ? form.unit_price : form.total_price}
                  onChange={(v) => { setPriceAuto(false); set(perPiece ? { unit_price: v } : { total_price: v }); }}
                  prefix="R$"
                  className="[&_input]:font-mono [&_input]:text-2xl [&_input]:font-black"
                  placeholder="0,00"
                />
                {priceAuto && priceNum > 0 && (
                  <span className="mt-1.5 text-[11px] text-zinc-500">Preenchido com o sugerido · edite se quiser</span>
                )}
              </div>

              <div className="flex flex-col rounded-lg border border-zinc-700 bg-zinc-900 p-3">
                <span className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-zinc-400">
                  {perPiece ? `Total · ${qty} peça${qty > 1 ? 's' : ''}` : 'Por peça'}
                </span>
                <span className="font-mono text-2xl font-black tabular-nums text-white">{money(perPiece ? priceNum : unitNum)}</span>
                <span className="mt-auto pt-1 text-[11px] text-zinc-500">
                  {perPiece ? `${qty} × ${money(unitNum)}` : `${money(priceNum)} ÷ ${qty}`}
                </span>
              </div>
            </div>

            {/* linha discreta: sugerido (com atalho) + desconto/acréscimo + lucro */}
            {(result.total > 0 || (priceNum > 0 && result.totalCost > 0)) && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {result.total > 0 && (Math.abs(diff) < 0.01 && priceNum > 0 ? (
                  <span className="flex items-center gap-1 rounded-md bg-zinc-800 px-2 py-1 font-semibold text-zinc-300">
                    <Check size={12} /> Valor sugerido
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-2 py-0.5 text-zinc-400">
                    Sugerido {money(perPiece ? suggestedUnit : result.total)}{perPiece ? '/peça' : ''}
                    <button type="button" onClick={() => { setPriceAuto(false); applyCalc(result); }}
                      className="flex items-center gap-1 rounded px-1.5 py-0.5 font-bold text-amber-300 hover:bg-amber-400/10">
                      <Wand2 size={12} /> Usar
                    </button>
                  </span>
                ))}
                {result.total > 0 && priceNum > 0 && Math.abs(diff) >= 0.01 && (
                  <span className={`rounded-md px-2 py-1 font-semibold ${diff < 0 ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                    {diff < 0 ? 'Desconto' : 'Acréscimo'} de {money(Math.abs(diff))}
                    {qty > 1 && ` (${money(Math.abs(diff / qty))}/peça)`}
                  </span>
                )}
                {priceNum > 0 && result.totalCost > 0 && (
                  <span className={`rounded-md px-2 py-1 font-semibold ${profit >= 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
                    Lucro estimado: {money(profit)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* frete + valor final a pagar (não se aplica a uso interno) */}
          {!internal && (
            <div className="grid gap-3 border-t border-zinc-800 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
              <Field label="Frete" hint="Repassado ao cliente; não entra no lucro" className="sm:max-w-xs">
                <NumInput value={form.shipping} onChange={(v) => set({ shipping: v })} prefix="R$" placeholder="0,00"
                  className="[&_input]:font-mono" />
              </Field>
              <div className="rounded-xl border-2 border-amber-400/70 bg-amber-400/10 px-4 py-3 sm:min-w-64">
                <div className="flex justify-between gap-6 text-xs text-zinc-400">
                  <span>Pedido</span><span className="font-mono">{money(priceNum)}</span>
                </div>
                <div className="flex justify-between gap-6 text-xs text-zinc-400">
                  <span className="flex items-center gap-1"><Truck size={12} className="text-sky-400" /> Frete</span>
                  <span className="font-mono">{money(shippingNum)}</span>
                </div>
                <div className="mt-1.5 flex items-end justify-between gap-6 border-t border-amber-400/30 pt-1.5">
                  <span className="text-xs font-bold uppercase tracking-wide text-amber-300">A pagar</span>
                  <span className="font-mono text-2xl font-black tabular-nums text-amber-300">{money(amountDue)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </form>
      <ImageLightbox src={zoom} onClose={() => setZoom(null)} />
    </Modal>
  );
}
