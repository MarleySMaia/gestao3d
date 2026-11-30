import { parseNum } from './format';

/**
 * Calcula o preço sugerido de uma impressão 3D (valores por unidade e total).
 */
export function calculate(input, settings, filaments) {
  const fil = filaments.find((f) => String(f.id) === String(input.filament_id));
  const priceKg = fil ? Number(fil.price_kg) : 0;
  // modo de entrada: 'peca' (peso/tempo de 1 peça) ou 'placa' (totais da placa do fatiador)
  const inputMode = input.input_mode === 'placa' ? 'placa' : 'peca';
  const platePieces = Math.max(1, Math.round(parseNum(input.plate_pieces) || 1));
  const plateRuns = Math.max(1, Math.round(parseNum(input.plate_runs) || 1));
  const qty = inputMode === 'placa'
    ? platePieces * plateRuns
    : Math.max(1, Math.round(parseNum(input.quantity) || 1));
  const informedWeight = parseNum(input.weight_g);
  const informedHours = parseNum(input.hours) + parseNum(input.minutes) / 60;
  // daqui pra baixo tudo é por peça
  const weight = inputMode === 'placa' ? informedWeight / platePieces : informedWeight;
  const hours = inputMode === 'placa' ? informedHours / platePieces : informedHours;
  // extras e mão de obra podem ser "por peça" (padrão) ou "do pedido todo";
  // valores do pedido todo são rateados entre as peças para compor o preço unitário
  const extrasInformed = parseNum(input.extras);
  const laborInformed =
    input.labor_mode === 'tempo'
      ? (parseNum(input.labor_minutes) / 60) * parseNum(settings.labor_hour)
      : parseNum(input.labor_value);
  const extrasScope = input.extras_scope === 'pedido' ? 'pedido' : 'peca';
  const laborScope = input.labor_scope === 'pedido' ? 'pedido' : 'peca';
  const extras = extrasScope === 'pedido' ? extrasInformed / qty : extrasInformed;
  const labor = laborScope === 'pedido' ? laborInformed / qty : laborInformed;
  const failPct = parseNum(input.failure_pct) / 100;
  const profitPct = parseNum(input.profit_pct) / 100;
  const feePct = Math.min(parseNum(input.fee_pct) / 100, 0.99);

  const material = (priceKg / 1000) * weight;
  const energy = (parseNum(settings.printer_watts) / 1000) * hours * parseNum(settings.energy_kwh);
  const depreciation = hours * parseNum(settings.machine_hour);
  const base = material + energy + depreciation + extras + labor;
  const withFailure = base * (1 + failPct);
  const withProfit = withFailure * (1 + profitPct);
  const unitPrice = withProfit / (1 - feePct);

  return {
    filament: fil,
    priceKg,
    qty,
    inputMode,
    platePieces,
    plateRuns,
    informedWeight,
    informedHours,
    weight,
    hours,
    material,
    energy,
    depreciation,
    extras,
    labor,
    extrasInformed,
    laborInformed,
    extrasScope,
    laborScope,
    base,
    failureAmount: withFailure - base,
    withFailure,
    profitAmount: withProfit - withFailure,
    feeAmount: unitPrice - withProfit,
    unitPrice,
    total: unitPrice * qty,
    totalCost: withFailure * qty,
    totalProfit: (withProfit - withFailure) * qty,
  };
}

export const emptyCalc = (settings = {}, filaments = []) => ({
  filament_id: filaments[0]?.id ?? '',
  weight_g: '',
  hours: '',
  minutes: '',
  quantity: 1,
  input_mode: 'peca',
  plate_pieces: '',
  plate_runs: 1,
  extras: '',
  extras_scope: 'peca',
  labor_mode: 'valor',
  labor_scope: 'peca',
  labor_value: '',
  labor_minutes: '',
  failure_pct: settings.failure_pct ?? 10,
  profit_pct: settings.profit_pct ?? 100,
  fee_pct: settings.fee_pct ?? 0,
});

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const toStr = (n, d = 2) => String(round(n, d)).replace('.', ',');
const pick = (o) => ({ weight_g: String(o.weight_g ?? ''), hours: String(o.hours ?? ''), minutes: String(o.minutes ?? '') });
const same = (a, b) => a && b && a.weight_g === b.weight_g && a.hours === b.hours && a.minutes === b.minutes;

/** troca o modo de entrada convertendo os números (placa <-> peça) */
export function switchInputMode(input, mode) {
  const cur = input.input_mode === 'placa' ? 'placa' : 'peca';
  if (cur === mode) return input;
  const totalMin = parseNum(input.hours) * 60 + parseNum(input.minutes);
  // minutos com 2 casas (ex.: 4h30 ÷ 23 = 11,74 min) para não perder precisão
  const splitTime = (min) => {
    const m = Math.max(0, round(min, 2));
    const h = Math.floor(m / 60);
    return { hours: String(h), minutes: toStr(m - h * 60, 2) };
  };
  const snap = input.plate_snapshot;

  if (mode === 'placa') {
    // voltou sem editar nada: restaura exatamente os números originais da placa
    if (snap && same(pick(input), snap.piece)) {
      const { plate_snapshot, ...rest } = input;
      return { ...rest, input_mode: 'placa', ...snap.plate };
    }
    // senão a quantidade atual vira as peças da placa (1 impressão)
    const n = Math.max(1, Math.round(parseNum(input.quantity) || 1));
    const { plate_snapshot, ...rest } = input;
    return {
      ...rest,
      input_mode: 'placa',
      plate_pieces: String(n),
      plate_runs: 1,
      weight_g: input.weight_g === '' ? '' : toStr(parseNum(input.weight_g) * n, 2),
      ...(totalMin ? splitTime(totalMin * n) : {}),
    };
  }

  // de "placa" para "por peça": divide pelos itens da placa
  const n = Math.max(1, Math.round(parseNum(input.plate_pieces) || 1));
  const runs = Math.max(1, Math.round(parseNum(input.plate_runs) || 1));
  const piece = {
    weight_g: input.weight_g === '' ? '' : toStr(parseNum(input.weight_g) / n, 3),
    ...(totalMin ? splitTime(totalMin / n) : { hours: String(input.hours ?? ''), minutes: String(input.minutes ?? '') }),
  };
  return {
    ...input,
    input_mode: 'peca',
    quantity: String(n * runs),
    ...piece,
    plate_snapshot: { plate: pick(input), piece: pick(piece) },
  };
}
