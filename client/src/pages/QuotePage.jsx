import { useEffect, useState } from 'react';
import { ArrowLeft, ClipboardCopy, Printer } from 'lucide-react';
import { api } from '../lib/api';
import { addDaysISO, dateBR, duration, money, number, todayISO } from '../lib/format';
import { useData } from '../lib/store';
import { useToast } from '../components/ui';

/**
 * Orçamento para o cliente (layout simplificado, sempre claro, pronto para imprimir/PDF).
 * Rota: #orcamento/<id do pedido>
 */
export default function QuotePage({ id }) {
  const { settings } = useData();
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.get(`/api/orders/${id}`).then(setOrder).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (order) document.title = `Orçamento — ${order.title}`;
    return () => { document.title = 'Gestão 3D'; };
  }, [order]);

  if (error) return <Shell><p className="p-10 text-center text-[#b91c1c]">Não foi possível carregar o orçamento: {error}</p></Shell>;
  if (!order || !settings) return <Shell><p className="p-10 text-center text-[#71717a]">Carregando…</p></Shell>;

  const s = settings;
  const qty = Math.max(1, Number(order.quantity) || 1);
  const subtotal = Number(order.total_price) || 0;
  const unit = subtotal / qty;
  const shipping = Number(order.shipping) || 0;
  const total = subtotal + shipping; // à vista (Pix / dinheiro)
  // cartão: o valor cobrado embute a taxa, para você receber o mesmo que à vista
  const withFee = (fee) => Math.round((total / (1 - fee / 100)) * 100) / 100;
  const clampFee = (v) => Math.min(Math.max(Number(v) || 0, 0), 99);
  const cardFee = clampFee(s.card_fee_pct);
  const cardTotal = withFee(cardFee); // crédito 1x
  const card2Fee = clampFee(s.card_fee_2x_pct);
  const installment2 = Math.round((withFee(card2Fee) / 2) * 100) / 100; // cada parcela (2x)
  const card2Total = Math.round(installment2 * 2 * 100) / 100;
  // formas de pagamento (à vista / cartão 1x / 2x, com taxas) só aparecem se habilitado nas configurações;
  // desligado, o orçamento mostra apenas o valor total
  const showPayments = Number(s.quote_show_fee_details ?? 1) !== 0;
  // observações do campo "Observações" do pedido, se o pedido estiver marcado para exibi-las
  const showOrderNotes = Number(order.quote_show_note ?? 1) !== 0 && !!order.notes?.trim();
  const issued = todayISO();
  const validDays = Math.max(0, Math.round(Number(s.quote_validity_days) || 0));
  const validUntil = validDays ? addDaysISO(issued, validDays) : null;
  const clientName = order.client_type === 'cliente' ? order.client_name : null;
  const tech = [order.filament_label, order.weight_g ? `${number(order.weight_g)} g/peça` : '', duration(order.print_minutes) && `${duration(order.print_minutes)}/peça`]
    .filter(Boolean).join(' • ');

  const copyText = async () => {
    const lines = [
      `*Orçamento*${s.company_name ? ` — ${s.company_name}` : ''}`,
      clientName ? `Cliente: ${clientName}` : null,
      '',
      `${order.title}`,
      `${qty} un × ${money(unit)} = ${money(subtotal)}`,
      showOrderNotes ? `Obs.: ${order.notes.trim()}` : null,
      shipping > 0 ? `Frete: ${money(shipping)}` : null,
      '',
      ...(showPayments
        ? [
            `*À vista (Pix/dinheiro): ${money(total)}*`,
            `Cartão 1x: ${money(cardTotal)}`,
            `Cartão 2x: 2 × ${money(installment2)} (total ${money(card2Total)})`,
          ]
        : [`*Valor total: ${money(total)}*`]),
      validUntil ? `\nVálido até ${dateBR(validUntil)}` : null,
    ].filter((l) => l !== null);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('Texto do orçamento copiado — cole no WhatsApp');
    } catch {
      toast('Não foi possível copiar', 'error');
    }
  };

  return (
    <Shell>
      {/* barra de ações (não sai na impressão) */}
      <div className="mx-auto mb-4 flex max-w-[800px] flex-wrap items-center gap-2 px-4 print:hidden">
        <a href="#pedidos" className="mr-auto flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-[#3f3f46] hover:bg-[#d4d4d8]">
          <ArrowLeft size={16} /> Voltar aos pedidos
        </a>
        <button onClick={copyText} className="flex items-center gap-1.5 rounded-lg border border-[#d4d4d8] bg-[#ffffff] px-3 py-2 text-sm font-semibold text-[#27272a] hover:bg-[#f4f4f5]">
          <ClipboardCopy size={16} /> Copiar p/ WhatsApp
        </button>
        <button onClick={() => window.print()} className="flex items-center gap-1.5 rounded-lg bg-[#f59e0b] px-4 py-2 text-sm font-bold text-[#18181b] hover:bg-[#fbbf24]">
          <Printer size={16} /> Imprimir / Salvar PDF
        </button>
      </div>

      {/* documento */}
      <article className="mx-auto max-w-[800px] bg-[#ffffff] p-6 text-[#18181b] shadow-xl sm:p-10 print:max-w-none print:p-0 print:shadow-none">
        {/* cabeçalho */}
        <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-[#18181b] pb-5">
          <div className="flex items-center gap-4">
            {s.company_logo && (
              <img src={`/uploads/${s.company_logo}`} alt="" className="h-16 max-w-[180px] object-contain" />
            )}
            <div>
              {s.company_name && <div className="text-xl font-black">{s.company_name}</div>}
              <div className="text-sm text-[#52525b]">
                {[s.company_phone, s.company_site].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-2xl font-black tracking-tight">ORÇAMENTO</div>
            <div className="text-sm text-[#52525b]">Emitido em {dateBR(issued)}</div>
            {validUntil && <div className="text-sm font-semibold text-[#18181b]">Válido até {dateBR(validUntil)}</div>}
          </div>
        </header>

        {/* cliente */}
        {clientName && (
          <section className="mt-5 text-sm">
            <span className="font-bold uppercase tracking-wide text-[#71717a]">Cliente: </span>
            <span className="font-semibold">{clientName}</span>
            {order.client_phone && <span className="text-[#52525b]"> · {order.client_phone}</span>}
          </section>
        )}

        {/* itens */}
        <table className="mt-6 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-[#d4d4d8] text-left text-xs font-bold uppercase tracking-wide text-[#71717a]">
              <th className="py-2 pr-2">Item</th>
              <th className="w-16 py-2 text-center">Qtd</th>
              <th className="w-28 py-2 text-right">Valor unit.</th>
              <th className="w-28 py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-[#e4e4e7] align-top">
              <td className="py-3 pr-2">
                <div className="flex gap-3">
                  {order.image && (
                    <img src={`/uploads/${order.image}`} alt="" className="h-14 w-14 shrink-0 rounded border border-[#e4e4e7] object-cover" />
                  )}
                  <div>
                    <div className="font-bold">{order.title}</div>
                    {tech && <div className="text-xs text-[#71717a]">{tech}</div>}
                  </div>
                </div>
              </td>
              <td className="py-3 text-center font-semibold">{qty}</td>
              <td className="py-3 text-right font-mono">{money(unit)}</td>
              <td className="py-3 text-right font-mono font-bold">{money(subtotal)}</td>
            </tr>
          </tbody>
        </table>

        {/* observações do próprio pedido (opção "Exibir observações no orçamento" no pedido) */}
        {showOrderNotes && (
          <div className="mt-3 rounded-lg border border-[#e4e4e7] bg-[#fafafa] px-3 py-2 text-sm">
            <span className="text-xs font-bold uppercase tracking-wide text-[#71717a]">Observações</span>
            <p className="mt-0.5 whitespace-pre-line text-[#27272a]">{order.notes.trim()}</p>
          </div>
        )}

        {/* totais */}
        <div className="mt-4 ml-auto w-full max-w-xs space-y-1 text-sm">
          <div className="flex justify-between"><span className="text-[#52525b]">Subtotal</span><span className="font-mono">{money(subtotal)}</span></div>
          {shipping > 0 && (
            <div className="flex justify-between"><span className="text-[#52525b]">Frete</span><span className="font-mono">{money(shipping)}</span></div>
          )}
          <div className={`flex items-end justify-between border-t border-[#18181b] pt-1.5 font-black ${showPayments ? 'text-base' : 'text-2xl'}`}>
            <span className={showPayments ? '' : 'text-lg'}>Valor total</span><span className="font-mono">{money(total)}</span>
          </div>
        </div>

        {/* formas de pagamento (só se habilitado nas configurações) */}
        {showPayments && (
        <section className="mt-6 grid gap-3 sm:grid-cols-3 print:grid-cols-3">
          <div className="rounded-xl border-2 border-[#16a34a] bg-[#f0fdf4] p-4">
            <div className="text-xs font-bold uppercase tracking-wide text-[#15803d]">À vista · Pix ou dinheiro</div>
            <div className="mt-1 font-mono text-2xl font-black text-[#14532d]">{money(total)}</div>
          </div>
          <div className="rounded-xl border-2 border-[#d4d4d8] bg-[#fafafa] p-4">
            <div className="text-xs font-bold uppercase tracking-wide text-[#52525b]">Cartão de crédito 1x</div>
            <div className="mt-1 font-mono text-2xl font-black text-[#27272a]">{money(cardTotal)}</div>
            {cardFee > 0 && <div className="text-xs text-[#71717a]">Inclui taxa da maquininha ({number(cardFee)}%)</div>}
          </div>
          <div className="rounded-xl border-2 border-[#d4d4d8] bg-[#fafafa] p-4">
            <div className="text-xs font-bold uppercase tracking-wide text-[#52525b]">Cartão de crédito 2x</div>
            <div className="mt-1 font-mono text-2xl font-black text-[#27272a]">
              <span className="text-base font-bold text-[#52525b]">2 × </span>{money(installment2)}
            </div>
            <div className="text-xs text-[#71717a]">
              Total {money(card2Total)}{card2Fee > 0 && ` · taxa ${number(card2Fee)}% inclusa`}
            </div>
          </div>
        </section>
        )}

        {/* observações */}
        {s.quote_note && (
          <p className="mt-6 whitespace-pre-line border-t border-[#e4e4e7] pt-4 text-xs text-[#71717a]">{s.quote_note}</p>
        )}
      </article>
    </Shell>
  );
}

/** fundo neutro da página (branco puro na impressão) */
function Shell({ children }) {
  return <div className="min-h-dvh bg-[#e4e4e7] py-6 print:bg-[#ffffff] print:py-0">{children}</div>;
}
