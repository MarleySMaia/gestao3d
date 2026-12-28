export const STATUSES = [
  { value: 'orcamento', label: 'Orçamento', cls: 'bg-zinc-700/60 text-zinc-100 border-zinc-500' },
  { value: 'fila', label: 'Na Fila', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/60' },
  { value: 'imprimindo', label: 'Imprimindo', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/60' },
  { value: 'pos', label: 'Pós-processamento', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/60' },
  { value: 'entregue', label: 'Pronto / Entregue', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/60' },
  { value: 'cancelado', label: 'Cancelado', cls: 'bg-red-500/10 text-red-300/80 border-red-500/40' },
  { value: 'perdido', label: 'Perdido (não aprovado)', cls: 'bg-zinc-800 text-zinc-400 border-zinc-600' },
];
export const STATUS_MAP = Object.fromEntries(STATUSES.map((s) => [s.value, s]));

/** situação do pagamento — calculada pelo servidor a partir dos lançamentos */
export const PAYMENTS = [
  { value: 'pendente', label: 'Pendente', cls: 'bg-red-500/15 text-red-300 border-red-500/60' },
  { value: 'parcial', label: 'Parcial', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/60' },
  { value: 'pago', label: 'Pago', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/60' },
];
export const PAYMENT_MAP = Object.fromEntries(PAYMENTS.map((s) => [s.value, s]));

/** formas de pagamento dos lançamentos */
export const PAYMENT_METHODS = [
  { value: 'pix', label: 'Pix' },
  { value: 'dinheiro', label: 'Dinheiro' },
  { value: 'debito', label: 'Cartão de débito' },
  { value: 'credito_1x', label: 'Cartão de crédito 1x' },
  { value: 'credito_2x', label: 'Cartão de crédito 2x' },
  { value: 'transferencia', label: 'Transferência' },
  { value: 'outro', label: 'Outro' },
];
export const METHOD_MAP = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.value, m.label]));

export const CLIENT_TYPES = {
  balcao: { label: 'Balcão', cls: 'bg-zinc-700 text-zinc-100' },
  interno: { label: 'Interno', cls: 'bg-indigo-500/25 text-indigo-200' },
  cliente: { label: 'Cliente', cls: 'bg-teal-500/20 text-teal-200' },
};

/** uso interno = produção própria (estoque, evento, revenda): sem orçamento e sem pagamento */
export const isInternal = (clientType) => clientType === 'interno';

/** status disponíveis conforme o tipo de cliente (mantém o atual, se for legado) */
export const statusesFor = (clientType, current) =>
  STATUSES.filter((s) => !(isInternal(clientType) && ['orcamento', 'perdido'].includes(s.value) && current !== s.value));

/**
 * Pedido encerrado (vai para o Histórico): cancelado, perdido, ou entregue e quitado
 * (uso interno entregue também encerra, pois não tem cobrança).
 */
export const isFinished = (o) =>
  o.status === 'cancelado' ||
  o.status === 'perdido' ||
  (o.status === 'entregue' && (isInternal(o.client_type) || o.payment_status === 'pago' || !(o.amount_due > 0)));
